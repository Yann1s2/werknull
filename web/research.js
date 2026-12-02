// Editorial figures, illustrative procurement metadata and simulator inputs have separate ownership.
// The simulator receives only the experiment key. Catalogue examples never enter a dynamics step.
export const sources = {
  bldc: {
    publisher: 'maxon', title: 'Aufbau eines bürstenlosen Motors',
    location: 'EC motor / BLDC motor, S. 9',
    url: 'https://support.maxongroup.com/hc/en-us/article_attachments/4415181729042#page=9'
  },
  gear: {
    publisher: 'Harmonic Drive', title: 'Funktionsprinzip eines Wellengetriebes',
    location: 'Strain Wave Gear Principle',
    url: 'https://global.harmonicdrive.net/technology'
  },
  sensing: {
    publisher: 'Renishaw', title: 'Aufbau und Funktion eines Encoders',
    location: 'Introduction to encoder systems',
    url: 'https://www.renishaw.com/en/introduction-to-encoder-systems--47256'
  },
  installations: {
    publisher: 'International Federation of Robotics',
    title: 'World Robotics 2026 · Industrial Robots',
    location: 'Executive Summary, S. 16 (PDF-Seite 5), Absatz zu Amerika',
    url: 'https://ifr.org/img/worldrobotics/Executive_Summary_WR_2026_-_Industrial_Robots.pdf#page=5'
  },
  imports: {
    publisher: 'International Federation of Robotics',
    title: 'World Robotics 2025 · Americas',
    location: 'Mitteilung vom 25. September 2025, S. 1, «National Robotics strategy»',
    url: 'https://ifr.org/downloads/press_docs/2025-09-25-IFR_press_release_Americas_in_English.pdf#page=1'
  },
  magnets: {
    publisher: 'International Energy Agency',
    title: 'Rare Earth Elements · Executive Summary',
    location: 'Bericht 2026, Abschnitte zur Konzentration der Produktion und zu Exportkontrollen',
    url: 'https://www.iea.org/reports/rare-earth-elements/executive-summary'
  },
  fcc: {
    publisher: 'Federal Communications Commission',
    title: 'Public Notice DA 26-786',
    location: '28. Juli 2026, Anhang C, Definitionen auf PDF-Seiten 14–15',
    url: 'https://docs.fcc.gov/public/attachments/DA-26-786A1.pdf#page=14'
  },
  approval: {
    publisher: 'Federal Communications Commission',
    title: 'Public Notice DA 26-996',
    location: '18. September 2026, S. 2 und Anhang B',
    url: 'https://docs.fcc.gov/public/attachments/DA-26-996A1.pdf#page=2'
  },
  update: {
    publisher: 'Federal Communications Commission',
    title: 'Public Notice DA 26-1243',
    location: '18. November 2026, Geräteausnahmen und fortgeschriebene Anhänge',
    url: 'https://docs.fcc.gov/public/attachments/DA-26-1243A1.pdf'
  },
  far: {
    publisher: 'Federal Acquisition Regulation',
    title: '48 CFR § 25.101',
    location: 'Abs. (a) und (d), Fassung FAC 2026-01',
    url: 'https://www.acquisition.gov/far/25.101'
  },
  rtx: {
    publisher: 'Open X-Embodiment Collaboration',
    title: 'Open X-Embodiment',
    location: '2023, überarbeitete Fassung 2025 · arXiv:2310.08864',
    url: 'https://arxiv.org/abs/2310.08864'
  },
  octo: {
    publisher: 'Octo Model Team',
    title: 'Octo',
    location: '2024 · arXiv:2405.12213',
    url: 'https://arxiv.org/abs/2405.12213'
  },
  ppo: {
    publisher: 'Schulman et al.',
    title: 'Proximal Policy Optimization Algorithms',
    location: '2017 · arXiv:1707.06347',
    url: 'https://arxiv.org/abs/1707.06347'
  }
};

export const facts = [
  {
    source: 'installations', meta: 'USA · Installationen 2025', value: '38’428',
    unit: 'neu installierte Industrieroboter',
    detail: 'Die endgültige Jahresstatistik der IFR zählt 2025 in den USA 38’428 neu installierte Industrieroboter. Gegenüber 2024 stieg die jährliche Stückzahl um 12 %. Der Bestand bereits eingesetzter Maschinen ist eine eigene Messgrösse.'
  },
  {
    source: 'imports', meta: 'USA · IFR-Bericht 2025', value: 'Japan & Europa',
    unit: 'wichtige Herkunftsregionen',
    detail: 'Die IFR nennt Japan und Europa 2025 als wichtigste Bezugsregionen für US-Roboterhardware. Die Mitteilung beschreibt diese Lieferbeziehung qualitativ. Für die Herkunft eines einzelnen Motors braucht es Angaben zu seiner eigenen Lieferkette.'
  },
  {
    source: 'magnets', meta: 'China · Produktion 2024', value: '94 %',
    unit: 'der gesinterten Seltenerd-Permanentmagnete',
    detail: 'Die IEA beziffert Chinas Anteil an der weltweiten Herstellung der hier betrachteten gesinterten Permanentmagnete 2024 auf 94 %. Nach den chinesischen Exportkontrollen vom April 2025 drosselten einzelne Automobilhersteller die Produktion oder stellten sie zeitweise ein.'
  }
];

const catalogue = [
  {
    name: 'Motor mit Magnet', source: 'bldc', location: 'Schulter und Ellenbogen',
    function: 'Im Rotor sitzen Permanentmagnete. Das Magnetfeld der bestromten Statorwicklungen setzt den Rotor in Drehung. Die Welle gibt das Drehmoment an das Getriebe weiter.',
    model: 'Das einstellbare Drehmomentlimit begrenzt den Stellbefehl am Gelenk. Die Diagnose zeigt Sollmoment und geliefertes Moment am selben Zeitpunkt.',
    process: 'Bleche stapeln, Stator wickeln, Magnetsegmente am Rotor befestigen, Rotor auswuchten.',
    origin: 'Deutschland', price: 68, days: 12, experiment: 'motor', action: 'Motorlimit prüfen'
  },
  {
    name: 'Wellengetriebe', source: 'gear', location: 'Zwischen Motor und Abtriebsflansch',
    function: 'Ein elliptischer Wellgenerator verformt ein dünnes Zahnrad. Der kleine Unterschied in der Zähnezahl zum starren Aussenrad erzeugt eine starke Untersetzung.',
    model: 'Die Simulation verwendet ein effektives Drehmoment am Abtrieb. Übersetzung, Zahnkontakt und Getriebespiel werden zusammengefasst.',
    process: 'Zahnprofile fertigen, Laufbahnen schleifen, Getriebe fetten und montieren.',
    origin: 'Japan', price: 115, days: 24
  },
  {
    name: 'Encoder', source: 'sensing', location: 'An der Gelenkachse',
    function: 'Ein Abtaster liest die Winkelstellung. Bei einer Umdrehung unterscheidet ein idealer 9-Bit-Encoder 512 Positionen, ein 12-Bit-Encoder 4’096.',
    model: 'Der Regler erhält einen gerundeten Winkel. Bei Verzögerung stammt er von einem früheren Tick. Der wahre Winkel bleibt für die Diagnose verfügbar.',
    process: 'Massverkörperung und Abtaster montieren, Nullpunkt kalibrieren, Signal prüfen.',
    origin: 'Schweiz', price: 34, days: 8, experiment: 'encoder', action: '9 gegen 12 Bit prüfen'
  },
  {
    name: 'Kraftsensor', location: 'Am Werkzeugflansch',
    function: 'Ein elastischer Messkörper verformt sich unter Last. Dehnungsmessstreifen machen die Verformung messbar. Eine Kalibrierung ordnet ihr eine Kraft zu.',
    model: 'Wissenseintrag. Die Policy verwendet kein Kraftsignal. Die Gelenkmomente im Prüfstand stammen aus dem Aktormodell.',
    process: 'Messkörper fräsen, Messstreifen applizieren und mit Referenzlasten kalibrieren.',
    origin: 'Deutschland', price: 82, days: 14
  },
  {
    name: 'Greifer und Werkzeug', location: 'Am Ende des Unterarms',
    function: 'Ein realer Greifer schliesst seine Backen um ein Werkstück. Im Labor markiert die Werkzeugspitze den Punkt, dessen Abstand zum Ziel gemessen wird.',
    model: 'Eine zusätzliche Werkzeuglast verändert Schwerkraftmoment und Trägheit. Greifkontakt, Reibschluss und Loslassen sind ausserhalb des Modells.',
    process: 'Backen fräsen, Führungen montieren, Spiel und Parallelität prüfen.',
    origin: 'Italien', price: 46, days: 9, experiment: 'payload', action: 'Werkzeuglast prüfen'
  },
  {
    name: 'Rechenchip', location: 'In der Steuerung',
    function: 'Der Rechner nimmt Sensorwerte entgegen, berechnet den nächsten Stellbefehl und reicht ihn an den Antrieb weiter.',
    model: 'Wissenseintrag. Die Laufzeitmessung im Labor gehört zum tatsächlich verwendeten Rechner. Die fiktive Stückliste simuliert keinen Halbleiter.',
    process: 'Wafer prozessieren, Chips vereinzeln und verpacken, Funktion testen.',
    origin: 'Taiwan', price: 29, days: 18
  },
  {
    name: 'Akku', location: 'In der Versorgung',
    function: 'Zellen speichern elektrische Energie. Spannung, Strom, Temperatur und Innenwiderstand bestimmen mit, welche Leistung ein Antrieb abrufen kann.',
    model: 'Wissenseintrag. Die mechanische Arbeit an den Gelenken erfasst einen anderen Energiefluss als der elektrische Verbrauch eines Akkus.',
    process: 'Zellen verschalten, Schutzschaltung integrieren, Lade- und Lastprüfung durchführen.',
    origin: 'Südkorea', price: 61, days: 16
  }
];

function link(key, label) {
  const source = sources[key];
  return `<a class="wn-source-link" href="${source.url}" target="_blank" rel="noopener noreferrer">${label || source.title}</a>`;
}

function factsMarkup() {
  return `<div class="wn-facts">${facts.map(fact => {
    const s = sources[fact.source];
    return `<details class="wn-fact">
      <summary><span class="wn-fact-meta">${fact.meta} · ${fact.source === 'magnets' ? 'IEA' : 'IFR'}</span>
      <strong>${fact.value}</strong><span>${fact.unit}</span><span class="wn-fact-source"><span class="wn-open-label">Quelle ansehen</span><span class="wn-close-label">Quelle schliessen</span></span></summary>
      <div class="wn-fact-detail"><p>${fact.detail}</p><p>${s.publisher} · ${s.location}.</p>${link(fact.source)}</div>
    </details>`;
  }).join('')}</div>`;
}

// Kept independent so the entry scene and the longer catalogue use exactly the same sourced figures.
export function renderFacts(root) {
  root.innerHTML = factsMarkup();
}

function catalogueEntry(part) {
  return `<details class="wn-part"><summary><strong>${part.name}</strong><span>${part.location}</span></summary>
    <div class="wn-part-copy"><p>${part.function}${part.source ? ' ' + link(part.source) : ''}</p><p>${part.model}</p>
      <dl><dt>Fertigungsbeispiel</dt><dd>${part.process}</dd>
        <dt>Beispielkalkulation pro Stück</dt><dd>${part.origin} · CHF ${part.price} · ${part.days} Kalendertage Lieferzeit</dd></dl>
      ${part.experiment ? `<button type="button" class="btn" data-wn-experiment="${part.experiment}">${part.action}</button>` : ''}
    </div></details>`;
}

export function renderResearch(root, {experiment, explode} = {}) {
  root.innerHTML = `<article class="wn-research">
    <header class="wn-research-intro"><span class="eyebrow">Wissen</span><h1>Was steckt im Arm?</h1>
    <p>Vom Magneten im Motor bis zum Winkelsignal im Regler. Öffne ein Bauteil und prüfe seinen Einfluss auf dieselbe gelernte Bewegung.</p>
    ${explode ? '<button type="button" class="btn" data-wn-explode>Explosionsansicht öffnen</button>' : ''}</header>
    <section aria-label="Lieferketten und Quellen">${factsMarkup()}</section>
    <section class="panel wn-catalogue"><h2>Stückliste</h2>
    <p>Die Länder, Einzelpreise in CHF und Lieferzeiten sind frei gewählte Beispieldaten. In die Bewegung gehen ausschliesslich die technischen Parameter ein.</p>
    <div>${catalogue.map(catalogueEntry).join('')}</div></section>
    <section class="panel wn-notes"><h2>Welche Geräte erfasst die FCC?</h2>
    <p>Die FCC nahm am 28. Juli 2026 bestimmte im Ausland produzierte mobile Roboter in ihre Covered List auf. Anhang C nennt feste, stationäre Industrie- und Medizinroboter ausdrücklich unter den Ausnahmen. WERKNULL untersucht einen simulierten, fest montierten Tischarm.</p>
    <details><summary>Geräteklasse, Herkunft und Einzelfall</summary><div>
      <h3>Die technischen Kriterien</h3>
      <p>Erfasst werden mobile mechanische Geräte mit Bodenbewegung, Navigation oder Hindernisvermeidung und Betrieb auf Distanz über Befehle oder Sensordaten. Gerät und gegebenenfalls Boden- oder Dockingstation müssen zusammen über 4,4 lb wiegen. Hinzu kommen ein Umgebungssensor, eine Netzwerkverbindung mit mindestens 200 kbit/s in wenigstens einer Richtung sowie Software für Navigation, Bewegungswahrnehmung, Datenerfassung oder Fernsteuerung.</p>
      <p>Weitere Ausnahmen betreffen definierte vernetzte Fahrzeuge, reine Schienenfahrzeuge, unbemannte Luftfahrzeuge und -systeme, bestimmte unbemannte Unterwasserfahrzeuge und Medizinprodukte nach Section 513 des US-Arznei- und Medizinproduktegesetzes. ${link('fcc','Anhang C lesen')}</p>
      <h3>Wie die Herkunft bestimmt wird</h3>
      <p>Für «foreign-produced» verweist Anhang C auf das «domestic end product» in 48 CFR § 25.101(a). Im regulären Fall eines hergestellten Endprodukts sind Herstellung in den USA und der Anteil inländischer Komponenten an den Komponentenkosten relevant. Für Lieferungen 2024–2028 muss dieser Anteil über 65 % liegen, ab 2029 über 75 %. Für handelsübliche Standardprodukte, Eisen- und Stahlerzeugnisse und bestimmte mehrjährige Verträge gelten besondere Regeln. Eine Montageadresse gibt den Kostenanteil nicht an. ${link('far','Regeltext lesen')}</p>
      <h3>Bedingte Ausnahmen</h3>
      <p>Am 18. September 2026 veröffentlichte die FCC die bedingte Ausnahme für ANSCER AR250, AR650 und AR1250. Sie setzt unter anderem die fortlaufende Einhaltung des vorgelegten US-Fertigungsplans voraus. Eine weitere Verfügung vom 18. November nennt zusätzliche Geräte. ${link('approval','Entscheidung vom September')} · ${link('update','Entscheidung vom November')}</p>
      <p class="wn-note-date">Quellenprüfung vom 2. Dezember 2026. Massgeblich für Einzelfälle ist der jeweilige Veröffentlichungsstand der FCC. <a class="wn-source-link" href="https://www.fcc.gov/supplychain/coveredlist" target="_blank" rel="noopener noreferrer">Laufende Covered List</a></p>
    </div></details></section>
    <section class="panel wn-notes"><h2>Warum Transfer testen?</h2><p>Open X-Embodiment vereinheitlicht Erfahrungen aus unterschiedlichen Robotern und untersucht, wann gemeinsames Training einer neuen Maschine hilft. Octo untersucht, wie sich eine vortrainierte Policy an andere Sensoren und Aktionen anpassen lässt. ${link('rtx')} · ${link('octo')}</p>
    <p>WERKNULL stellt eine kleinere Frage. Erreicht derselbe Gewichtsstand auf zwei simulierten Armen mit unterschiedlichen Längen und Trägheiten ein Ziel? Ein gepaarter Test verwendet auf beiden Seiten denselben Auftrag und Weltseed. Das Modell, die zulässige Zielabweichung und die Haltedauer gehören zum Ergebnis.</p>
    <details><summary>Methodische Quelle zum Lernen</summary><div><p>PPO begrenzt die Änderung der Policy über ein abgeschnittenes Wahrscheinlichkeitsverhältnis. Ob ein errechnetes Lernupdate dem Arm beim Halten hilft, prüft erst eine getrennte Evaluation. ${link('ppo')}</p></div></details>
    </section></article>`;
  const button = root.querySelector('[data-wn-explode]');
  if (button) button.addEventListener('click', () => explode());
  for (const control of root.querySelectorAll('[data-wn-experiment]')) {
    control.disabled = typeof experiment !== 'function';
    control.addEventListener('click', () => experiment(control.dataset.wnExperiment));
  }
}
