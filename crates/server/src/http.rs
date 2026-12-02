use crate::{jobs, Result};
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{Read, Write},
    net::TcpStream,
    path::{Component, Path, PathBuf},
};
use tiny_http::{Header, Method, Request, Response, Server};

pub fn health() -> Result<()> {
    let port = env::var("WERKNULL_PORT").unwrap_or_else(|_| "8137".into());
    let mut stream = TcpStream::connect(format!("127.0.0.1:{port}"))?;
    stream.set_read_timeout(Some(std::time::Duration::from_secs(2)))?;
    write!(stream, "GET /health HTTP/1.0\r\nHost: localhost\r\n\r\n")?;
    let mut data = String::new();
    stream.read_to_string(&mut data)?;
    if data.contains("200 OK") {
        Ok(())
    } else {
        Err("Healthcheck fehlgeschlagen".into())
    }
}
fn header(req: &Request, key: &str) -> String {
    req.headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(key))
        .map(|h| h.value.to_string())
        .unwrap_or_default()
}
struct Reply {
    code: u16,
    mime: &'static str,
    bytes: Vec<u8>,
}
fn json_reply(code: u16, value: Value) -> Reply {
    Reply {
        code,
        mime: "application/json",
        bytes: serde_json::to_vec(&value).unwrap_or_default(),
    }
}
fn err(code: u16, msg: &str) -> Reply {
    json_reply(code, json!({"error":msg}))
}
fn file(path: &Path) -> Result<Reply> {
    if !path.is_file() {
        return Ok(err(404, "Datei fehlt."));
    }
    let mime = match path.extension().and_then(|s| s.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript",
        "wasm" => "application/wasm",
        "json" => "application/json",
        "csv" => "text/csv; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "mp4" => "video/mp4",
        "ttf" => "font/ttf",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "md" | "txt" => "text/plain; charset=utf-8",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    };
    Ok(Reply {
        code: 200,
        mime,
        bytes: fs::read(path)?,
    })
}
fn route(req: &mut Request, root: &Path, web: &Path) -> Result<Reply> {
    let path = req.url().split('?').next().unwrap_or("/").to_owned();
    if path == "/health" {
        return Ok(json_reply(200, json!({"service":"werknull","protocol":1})));
    }
    if !path.starts_with("/api/") {
        if req.method() != &Method::Get && req.method() != &Method::Head {
            return Ok(err(405, "GET erwartet."));
        }
        let relative = Path::new(path.trim_start_matches('/'));
        if relative
            .components()
            .any(|p| !matches!(p, Component::Normal(_)))
            || path.contains('%')
        {
            return Ok(err(400, "Ungültiger Dateipfad."));
        }
        return file(&web.join(if path == "/" {
            Path::new("index.html")
        } else {
            relative
        }));
    }
    // The private service is reached by loopback (directly or via an SSH port forward).
    // Validate the Host as well as Origin so another site cannot start work via a rebound name.
    let host = header(req, "Host");
    let hostname = host.split(':').next().unwrap_or("");
    if !matches!(hostname, "localhost" | "127.0.0.1") {
        return Ok(err(403, "Das private Labor benötigt einen lokalen Zugang."));
    }
    let origin = header(req, "Origin");
    if !origin.is_empty()
        && origin != format!("http://{host}")
        && origin != format!("https://{host}")
    {
        return Ok(err(403, "Fremder Ursprung."));
    }
    if req.method() == &Method::Post
        && header(req, "Content-Type").split(';').next() != Some("application/json")
    {
        return Ok(err(415, "JSON erwartet."));
    }
    let parts: Vec<_> = path.trim_matches('/').split('/').collect();
    if parts == ["api", "lab"] && req.method() == &Method::Get {
        let worker = jobs::read::<Value>(&root.join("worker.json")).ok();
        let online = worker
            .as_ref()
            .and_then(|v| v["updated"].as_u64())
            .is_some_and(|ms| jobs::now().saturating_sub(ms) < 15000);
        return Ok(json_reply(
            200,
            json!({"private":true,"worker_online":online,"max_updates":jobs::MAX_UPDATES,"max_jobs":jobs::MAX_JOBS}),
        ));
    }
    if parts == ["api", "jobs"] {
        if req.method() == &Method::Get {
            let states = jobs::summaries(root)?
                .into_iter()
                .rev()
                .map(|(_, state)| state)
                .collect::<Vec<_>>();
            return Ok(json_reply(200, json!(states)));
        }
        if req.method() == &Method::Post {
            let mut data = Vec::new();
            req.as_reader().take(4097).read_to_end(&mut data)?;
            if data.len() > 4096 {
                return Ok(err(413, "Konfiguration zu gross."));
            }
            let Ok(cfg) = serde_json::from_slice::<jobs::Config>(&data) else {
                return Ok(err(422, "Ungültige Konfiguration."));
            };
            let (code, state) = jobs::start(root, &cfg, web)?;
            return Ok(json_reply(code, state));
        }
    }
    if parts.len() >= 3 && parts[1] == "jobs" && jobs::valid_id(parts[2]) {
        let dir = root.join(parts[2]);
        if !dir.join("config.json").is_file() {
            return Ok(err(404, "Unbekannter Lauf."));
        }
        if parts.len() == 3 && req.method() == &Method::Get {
            return Ok(json_reply(200, jobs::summary(&dir)?));
        }
        if parts.len() == 4 {
            if parts[3] == "stop" && req.method() == &Method::Post {
                fs::write(dir.join("stop"), b"stop")?;
                return Ok(json_reply(200, jobs::summary(&dir)?));
            }
            if req.method() == &Method::Get && parts[3] == "live" {
                if !dir.join("live.json").is_file() {
                    return Ok(err(404, "Noch kein Snapshot."));
                }
                let mut snap: Value = jobs::read(&dir.join("live.json"))?;
                let arrival = snap["received_ms"]
                    .as_u64()
                    .or_else(|| snap["updated"].as_u64())
                    .unwrap_or(0);
                snap["age_ms"] = json!(jobs::now().saturating_sub(arrival));
                return Ok(json_reply(200, snap));
            }
            if req.method() == &Method::Get
                && matches!(parts[3], "rollout" | "model" | "history" | "config")
            {
                return file(&dir.join(format!("{}.json", parts[3])));
            }
        }
    }
    Ok(err(404, "Unbekannter Laborpfad."))
}
// AVFoundation requests a two-byte probe before loading or seeking an MP4.
fn byte_range(value: &str, length: usize) -> Option<(usize, usize)> {
    let (first, last) = value.strip_prefix("bytes=")?.split_once('-')?;
    if length == 0 {
        return None;
    }
    if first.is_empty() {
        let count = last.parse::<usize>().ok()?;
        return (count > 0).then_some((length.saturating_sub(count), length - 1));
    }
    let start = first.parse::<usize>().ok()?;
    let end = if last.is_empty() {
        length - 1
    } else {
        last.parse::<usize>().ok()?.min(length - 1)
    };
    (start <= end).then_some((start, end))
}

pub fn serve(store: &Path) -> Result<()> {
    let _lease = jobs::server_lease(store)?;
    crate::rpc::start_if_configured(store)?;
    let port: u16 = env::var("WERKNULL_PORT")
        .unwrap_or_else(|_| "8137".into())
        .parse()?;
    let addr = if env::var("WERKNULL_CONTAINER").as_deref() == Ok("1") {
        "0.0.0.0"
    } else {
        "127.0.0.1"
    };
    let server = Server::http(format!("{addr}:{port}"))?;
    let web = PathBuf::from(env::var_os("WERKNULL_WEB").unwrap_or_else(|| "web".into()));
    eprintln!("WERKNULL · http://127.0.0.1:{port}");
    for mut req in server.incoming_requests() {
        let mut reply = route(&mut req, store, &web).unwrap_or_else(|e| err(500, &e.to_string()));
        let mut media_headers = Vec::new();
        if reply.code == 200 && reply.mime.starts_with("video/") {
            media_headers.push(Header::from_bytes("Accept-Ranges", "bytes").unwrap());
            let range = header(&req, "Range");
            if !range.is_empty() && req.method() == &Method::Get {
                let length = reply.bytes.len();
                let description = if let Some((start, end)) = byte_range(&range, length) {
                    reply.code = 206;
                    reply.bytes = reply.bytes[start..=end].to_vec();
                    format!("bytes {start}-{end}/{length}")
                } else {
                    reply.code = 416;
                    reply.bytes.clear();
                    format!("bytes */{length}")
                };
                media_headers.push(Header::from_bytes("Content-Range", description).unwrap());
            }
        }
        let mut response = Response::from_data(reply.bytes)
            .with_status_code(reply.code)
            .with_header(Header::from_bytes("Content-Type", reply.mime).unwrap())
            .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap())
            .with_header(Header::from_bytes("X-Content-Type-Options", "nosniff").unwrap());
        for h in media_headers {
            response.add_header(h);
        }
        let _ = req.respond(response);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::byte_range;

    #[test]
    fn media_probe_seek_and_suffix() {
        assert_eq!(byte_range("bytes=0-1", 9), Some((0, 1)));
        assert_eq!(byte_range("bytes=7-", 9), Some((7, 8)));
        assert_eq!(byte_range("bytes=-3", 9), Some((6, 8)));
        assert_eq!(byte_range("bytes=3-999", 9), Some((3, 8)));
        for (range, length) in [
            ("bytes=9-", 9),
            ("bytes=-0", 9),
            ("bytes=2-1", 9),
            ("bytes=0-1", 0),
        ] {
            assert_eq!(byte_range(range, length), None);
        }
    }
}
