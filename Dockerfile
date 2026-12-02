FROM rust:1.97.1-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
COPY vendor vendor
RUN cargo build --locked --release -p werknull-server && strip target/release/werknull-server
FROM debian:bookworm-slim
RUN useradd --system --uid 10001 --create-home lab && mkdir -p /lab/jobs /lab/link /lab/scratch && chown lab:lab /lab/jobs /lab/link /lab/scratch
WORKDIR /lab
COPY --from=build /src/target/release/werknull-server /usr/local/bin/werknull
COPY web /lab/web
ENV WERKNULL_STORE=/lab/jobs WERKNULL_WEB=/lab/web WERKNULL_CONTAINER=1
USER lab
EXPOSE 8137
ENTRYPOINT ["werknull"]
CMD ["serve"]
