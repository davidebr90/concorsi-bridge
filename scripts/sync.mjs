#!/usr/bin/env node
/**
 * Sincronizza i bandi aperti dal portale inPA e genera data/bandi.json.
 *
 * Uso:  node scripts/sync.mjs
 *
 * Scarica tutte le pagine dell'API pubblica di ricerca inPA, normalizza i
 * campi utili al portale e deriva i requisiti (titolo di studio, patente,
 * lingue, albo, esperienza...) analizzando il testo del bando.
 */

const API = 'https://portale.inpa.gov.it/concorsi-smart/api/concorso-public-area/search-better';
const PAGE_SIZE = 100;
const OUT = new URL('../data/bandi.json', import.meta.url);

// ---------------------------------------------------------------------------
// Normalizzazione testo
// ---------------------------------------------------------------------------

function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&agrave;/g, 'à').replace(/&egrave;/g, 'è').replace(/&eacute;/g, 'é')
    .replace(/&igrave;/g, 'ì').replace(/&ograve;/g, 'ò').replace(/&ugrave;/g, 'ù')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCase(s) {
  if (!s) return s;
  const minor = new Set(['di', 'a', 'da', 'in', 'con', 'su', 'per', 'tra', 'fra', 'e', 'ed', 'o', 'od', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'al', 'alla', 'allo', 'ai', 'agli', 'alle', 'il', 'lo', 'la', 'i', 'gli', 'le', 'un', 'una', 'uno', 'nel', 'nella', 'presso', 'ad']);
  return s.toLowerCase().replace(/[a-zàèéìòù]+/g, (w, i) =>
    i > 0 && minor.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)
  );
}

// ---------------------------------------------------------------------------
// Estrazione località (comuni/province) da ente, titolo e sedi
// ---------------------------------------------------------------------------

const LUOGO_EXCLUDE = new Set(['nazionale', 'estero', 'italia', 'interregionale', 'varie sedi', 'più sedi']);
const LUOGO_STOP = /\s+(?:per|in|con|su|da|presso|indetto|indizione|avviso|bando|concorso|concorsi|selezione|selezioni|procedura|graduatoria|ricerca|assunzione|copertura|mediante|finalizzat\w*|riservat\w*|scadenza|prot|nr?|num|art|ex|cat|categoria|profilo|posti|posto|unita|unità|tempo|e|ha|is|the)\b.*$/i;
const LUOGO_RX = /(?:comune|provincia|citt[aà]\s+metropolitana|libero\s+consorzio\s+comunale)\s+di\s+([a-zà-ù'’\- ]{2,45})/gi;

function luogoCase(s) {
  // titleCase + maiuscola dopo l'apostrofo (Colle di Val D'Elsa, Sant'Angelo)
  return titleCase(s).replace(/(['’])([a-zà-ù])/g, (m, a, c) => a + c.toUpperCase());
}

function cleanLuogo(raw, regioniSet) {
  let s = raw.replace(/[()[\]]/g, ' ');
  s = s.split(/[,;:./–—]|\s-\s/)[0];
  s = s.replace(LUOGO_STOP, '').replace(/\s+/g, ' ').trim().replace(/['’.\s]+$/, '');
  const w = s.split(' ');
  if (w.length > 4) s = w.slice(0, 4).join(' ');
  if (s.length < 3 || s.length > 40) return null;
  const low = s.toLowerCase();
  if (LUOGO_EXCLUDE.has(low) || regioniSet.has(low)) return null;
  return luogoCase(s);
}

function estraiLuoghi({ ente, titolo, sediExtra }, regioniSet) {
  const out = new Set();
  for (const s of sediExtra ?? []) {
    const c = cleanLuogo(s, regioniSet);
    if (c) out.add(c);
  }
  for (const src of [ente ?? '', titolo ?? '']) {
    for (const m of src.matchAll(LUOGO_RX)) {
      const c = cleanLuogo(m[1], regioniSet);
      if (c) out.add(c);
    }
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// Classificazione requisiti dal testo del bando
// ---------------------------------------------------------------------------

const RX = {
  lauream: /laurea\s+magistrale|laurea\s+specialistica|diploma\s+di\s+laurea\s+(?:vecchio|conseguito)|\bLM[-\s]?\d|\blaurea\s+in\s+medicina|laurea\s+magistrale\s+a\s+ciclo\s+unico/i,
  laureat: /laurea\s+triennale|\bL[-\s]?\d\d?\b|laurea\s+breve|diploma\s+universitario/i,
  laurea: /\blaurea\b|\blaureat[oi]\b/i,
  diploma: /diploma\s+di\s+(?:istruzione\s+secondaria|scuola\s+(?:media\s+)?superiore|maturit[aà])|istruzione\s+secondaria\s+di\s+secondo\s+grado|scuola\s+secondaria\s+(?:superiore|di\s+secondo\s+grado)|diploma\s+di\s+maturit[aà]|diploma\s+quinquennale|\bdiplomat[oi]\b|qualifica\s+professionale/i,
  media: /scuola\s+secondaria\s+di\s+primo\s+grado|licenza\s+media|scuola\s+dell'?obbligo|istruzione\s+primaria|licenza\s+di\s+scuola\s+media/i,
  specializzazione: /diploma\s+di\s+specializzazione|specializzazione\s+in|scuola\s+di\s+specializzazione|\bspecializzat[oi]\b/i,
  dottorato: /dottorato\s+di\s+ricerca|\bphd\b/i,
  albo: /iscrizione\s+(?:all')?\s*albo|iscritt[oi]\s+all'?albo|ordine\s+(?:dei|degli|delle)\s+\w+|iscrizione\s+all'?ordine/i,
  abilitazione: /abilitazione\s+(?:professionale|all'esercizio|alla\s+professione)|abilitat[oi]\s+all/i,
  patente: /patente\s+di\s+guida|patente\s+(?:di\s+)?cat(?:egoria|\.)?\s*[a-e]|in\s+possesso\s+della\s+patente/i,
  inglese: /lingua\s+inglese|conoscenza\s+dell'inglese|\binglese\b/i,
  lingue: /lingua\s+(?:francese|tedesca|spagnola|straniera)|conoscenza\s+di\s+(?:una|due)\s+lingu[ae]|bilinguismo|lingua\s+ladina/i,
  informatica: /apparecchiature\s+e\s+applicazioni\s+informatiche|conoscenz[ae]\s+informatich[ae]|uso\s+delle\s+tecnologie|competenze\s+digitali|strumenti\s+informatici|pacchetto\s+office/i,
  esperienza: /esperienza\s+(?:professionale|lavorativa|di\s+servizio|almeno|minima|pluriennale)|anzianit[aà]\s+di\s+servizio|aver\s+maturato/i,
  riservato: /riservat[oa]\s+(?:al|ai|alle|esclusivamente)|riserva\s+esclusiva|interamente\s+riservat/i,
};

// Le descrizioni inPA raramente citano il titolo di studio (sta nel PDF del
// bando): quando il testo non lo dichiara, lo stimiamo dall'inquadramento
// della figura ricercata (CCNL / ordinamenti PA). Regole in ordine di priorità.
const INFERENZE = [
  // Professioni con laurea magistrale + abilitazione/albo
  [/dirigente\s+medic|medico|odontoiatr|veterinari|farmacist|biolog[oi]|psicolog|chimic[oi]\b|fisic[oi]\s+sanitari|avvocat|ingegner|architett|geolog|agronom|commercialist|dirigente\s+sanitari|dirigente\s+delle\s+professioni/i, 'laurea-magistrale'],
  [/\boiv\b|organismo\s+indipendente\s+di\s+valutazione|dirigen[tz]|segretario\s+(?:comunale|generale)|direttore\s+(?:generale|amministrativo|sanitario|di\s+struttura)/i, 'laurea-magistrale'],
  [/ricercat|professor|docente|\btecnolog[oi]\b|assegn(?:o|ista)\s+di\s+ricerca|borsa\s+di\s+(?:ricerca|studio)|dottorand/i, 'laurea-magistrale'],
  [/scuola\s+dell'infanzia|scuola\s+primaria|insegnante|maestr[ao]\b|pedagogist/i, 'laurea-magistrale'],
  // Professioni sanitarie e sociali con laurea triennale + albo
  [/infermier|fisioterapist|ostetric|logopedist|tecnico\s+(?:sanitario|di\s+radiologia|di\s+laboratorio\s+biomedico|della\s+prevenzione|di\s+neurofisiopatologia|ortopedic|audiometrist|audioprotesist|di\s+fisiopatologia)|\btsrm\b|\bcps\b|collaboratore\s+professionale\s+sanitario|assistente\s+sanitari|dietist|igienist[ae]\s+dentale|terapist|educatore\s+professionale|assistente\social|ortottist/i, 'laurea-triennale'],
  [/assistente\s+social|educat(?:ore|rice)\s+(?:asilo|nido|socio)/i, 'laurea-triennale'],
  // Area funzionari (ex cat. D) -> laurea
  [/funzionari|istruttore\s+direttiv|specialist[ai]\b|elevata\s+qualificazione|posizione\s+organizzativa|\bcat(?:egoria|\.)?\s*D\b|area\s+dei\s+funzionari|espert[oi]\s+(?:amministrativ|tecnic|contabil|legal|informatic)/i, 'laurea'],
  // Area istruttori (ex cat. C) -> diploma
  [/istruttor|assistente\s+(?:amministrativ|tecnic|contabil|informatic|di\s+vigilanza|giudiziari)|geometr[ai]|ragionier|perit[oi]\s|agente\s+di\s+polizia|vigile|maresciall|ispettor|educatore\s+(?:di\s+comunit)|animator|\bcat(?:egoria|\.)?\s*C\b|area\s+degli\s+istruttori|segretari[oa]\s+(?:amministrativ|di\s+direzione)/i, 'diploma'],
  // OSS, autisti, operatori (ex cat. A/B) -> scuola dell'obbligo
  [/operatore\s+socio|\boss\b|autist|conducent|necrofor|cuoc[oa]\b|addett[oi]\s|operai|esecutor|ausiliari|bidell|custode|usciere|messo\s+(?:comunale|notificatore)|\bcat(?:egoria|\.)?\s*[AB]s?\b|area\s+degli\s+operatori|collaborator[ei]\s+(?:tecnic|professionale\s+(?!sanitari))/i, 'media'],
];

function inferisciTitolo(text) {
  for (const [rx, titolo] of INFERENZE) if (rx.test(text)) return titolo;
  return null;
}

// Prove d'esame dichiarate nel testo del bando (copertura parziale: molti
// bandi le specificano solo nel PDF — il tipoProcedura resta la fonte certa)
const PROVE_RX = {
  scritta: /prov[ae]\s+scritt|elaborato\s+scritt/i,
  orale: /prov[ae]\s+oral|colloquio/i,
  pratica: /prov[ae]\s+pratic|tecnico[- ]pratic/i,
  preselettiva: /preselettiv|preselezione/i,
};

function estraiProve(text) {
  const out = [];
  for (const [k, rx] of Object.entries(PROVE_RX)) if (rx.test(text)) out.push(k);
  return out;
}

function classify(text, figura) {
  const req = [];
  // Titolo di studio: prima il testo esplicito del bando, poi la stima
  // dall'inquadramento della figura ricercata.
  let titolo = 'nd';
  let stimato = false;
  if (RX.dottorato.test(text)) titolo = 'dottorato';
  else if (RX.lauream.test(text)) titolo = 'laurea-magistrale';
  else if (RX.laureat.test(text)) titolo = 'laurea-triennale';
  else if (RX.laurea.test(text)) titolo = 'laurea';
  else if (RX.diploma.test(text)) titolo = 'diploma';
  else if (RX.media.test(text)) titolo = 'media';
  else {
    const stima = inferisciTitolo(figura + ' \n ' + text);
    if (stima) { titolo = stima; stimato = true; }
  }

  if (RX.specializzazione.test(text)) req.push('specializzazione');
  if (RX.albo.test(text)) req.push('albo');
  if (RX.abilitazione.test(text)) req.push('abilitazione');
  if (RX.patente.test(text)) req.push('patente');
  if (RX.inglese.test(text)) req.push('inglese');
  if (RX.lingue.test(text)) req.push('altre-lingue');
  if (RX.informatica.test(text)) req.push('informatica');
  if (RX.esperienza.test(text)) req.push('esperienza');
  if (RX.riservato.test(text)) req.push('riserva');
  return { titolo, stimato, req };
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

async function fetchPage(page, extra = {}) {
  const res = await fetch(`${API}?page=${page}&size=${PAGE_SIZE}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '', status: ['OPEN'], ...extra }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} su pagina ${page}`);
  return res.json();
}

// Id dei bandi aperti per una provincia (il filtro nativo inPA provinciaCodice)
async function fetchProvinciaIds(sigla) {
  const ids = [];
  let page = 0;
  let pages = 1;
  do {
    const d = await fetchPage(page, { provinciaCodice: sigla });
    if (page === 0) pages = Math.ceil((d.totalElements ?? 0) / PAGE_SIZE);
    for (const c of d.content ?? []) if (c.id) ids.push(c.id);
    page++;
    await new Promise((r) => setTimeout(r, 100));
  } while (page < pages);
  return ids;
}

// Sigle ufficiali delle province italiane: l'API inPA supporta provinciaCodice
const PROVINCE_NAME = {
  AG: 'Agrigento', AL: 'Alessandria', AN: 'Ancona', AO: 'Aosta', AR: 'Arezzo', AP: 'Ascoli Piceno',
  AT: 'Asti', AV: 'Avellino', BA: 'Bari', BT: 'Barletta-Andria-Trani', BL: 'Belluno', BN: 'Benevento',
  BG: 'Bergamo', BI: 'Biella', BO: 'Bologna', BZ: 'Bolzano', BS: 'Brescia', BR: 'Brindisi',
  CA: 'Cagliari', CL: 'Caltanissetta', CB: 'Campobasso', CE: 'Caserta', CT: 'Catania', CZ: 'Catanzaro',
  CH: 'Chieti', CO: 'Como', CS: 'Cosenza', CR: 'Cremona', KR: 'Crotone', CN: 'Cuneo', EN: 'Enna',
  FM: 'Fermo', FE: 'Ferrara', FI: 'Firenze', FG: 'Foggia', FC: 'Forlì-Cesena', FR: 'Frosinone',
  GE: 'Genova', GO: 'Gorizia', GR: 'Grosseto', IM: 'Imperia', IS: 'Isernia', AQ: "L'Aquila",
  SP: 'La Spezia', LT: 'Latina', LE: 'Lecce', LC: 'Lecco', LI: 'Livorno', LO: 'Lodi', LU: 'Lucca',
  MC: 'Macerata', MN: 'Mantova', MS: 'Massa-Carrara', MT: 'Matera', ME: 'Messina', MI: 'Milano',
  MO: 'Modena', MB: 'Monza e Brianza', NA: 'Napoli', NO: 'Novara', NU: 'Nuoro', OR: 'Oristano',
  PD: 'Padova', PA: 'Palermo', PR: 'Parma', PV: 'Pavia', PG: 'Perugia', PU: 'Pesaro e Urbino',
  PE: 'Pescara', PC: 'Piacenza', PI: 'Pisa', PT: 'Pistoia', PN: 'Pordenone', PZ: 'Potenza',
  PO: 'Prato', RG: 'Ragusa', RA: 'Ravenna', RC: 'Reggio Calabria', RE: 'Reggio Emilia', RI: 'Rieti',
  RN: 'Rimini', RM: 'Roma', RO: 'Rovigo', SA: 'Salerno', SS: 'Sassari', SV: 'Savona', SI: 'Siena',
  SR: 'Siracusa', SO: 'Sondrio', SU: 'Sud Sardegna', TA: 'Taranto', TE: 'Teramo', TR: 'Terni',
  TO: 'Torino', TP: 'Trapani', TN: 'Trento', TV: 'Treviso', TS: 'Trieste', UD: 'Udine',
  VA: 'Varese', VE: 'Venezia', VB: 'Verbano-Cusio-Ossola', VC: 'Vercelli', VR: 'Verona',
  VV: 'Vibo Valentia', VI: 'Vicenza', VT: 'Viterbo',
};

const REGIONI = [
  'Abruzzo', 'Basilicata', 'Calabria', 'Campania', 'Emilia-Romagna',
  'Friuli-Venezia Giulia', 'Lazio', 'Liguria', 'Lombardia', 'Marche',
  'Molise', 'Piemonte', 'Puglia', 'Sardegna', 'Sicilia', 'Toscana',
  'Trentino-Alto Adige', 'Umbria', "Valle d'Aosta", 'Veneto',
];
const REGION_ALIASES = new Map([
  ['emilia romagna', 'Emilia-Romagna'],
  ['friuli venezia giulia', 'Friuli-Venezia Giulia'],
  ['trentino alto adige', 'Trentino-Alto Adige'],
  ['trentino-alto adige/sudtirol', 'Trentino-Alto Adige'],
  ["valle d'aosta/vallee d'aoste", "Valle d'Aosta"],
  ["valle d'aosta", "Valle d'Aosta"],
]);

function normalizeRegion(name) {
  if (!name) return null;
  const clean = name.trim();
  if (REGIONI.includes(clean)) return clean;
  const alias = REGION_ALIASES.get(clean.toLowerCase().replace(/\s+/g, ' '));
  if (alias) return alias;
  const found = REGIONI.find((r) => r.toLowerCase() === clean.toLowerCase());
  return found ?? null;
}

async function main() {
  console.log('Scarico i bandi aperti da inPA...');
  const first = await fetchPage(0);
  const total = first.totalElements;
  const pages = Math.ceil(total / PAGE_SIZE);
  console.log(`${total} bandi aperti, ${pages} pagine`);

  const raw = [...first.content];
  for (let p = 1; p < pages; p++) {
    const d = await fetchPage(p);
    raw.push(...d.content);
    process.stdout.write(`\r  pagina ${p + 1}/${pages} (${raw.length} bandi)`);
    await new Promise((r) => setTimeout(r, 150)); // non martellare l'API
  }
  console.log('');

  const seen = new Set();
  const bandi = [];
  for (const c of raw) {
    if (!c.id || seen.has(c.id)) continue;
    seen.add(c.id);

    const testo = [c.titolo, c.figuraRicercata, stripHtml(c.descrizione)].join(' \n ');
    const { titolo, stimato, req } = classify(testo, c.figuraRicercata || '');

    const regioni = (c.sedi || []).map(normalizeRegion).filter(Boolean);
    const sediExtra = (c.sedi || []).filter((s) => !normalizeRegion(s));
    const regioniSet = new Set(REGIONI.map((r) => r.toLowerCase()));
    const luoghi = estraiLuoghi(
      { ente: c.entiRiferimento?.[0], titolo: stripHtml(c.titolo), sediExtra },
      regioniSet,
    );

    bandi.push({
      id: c.id,
      codice: c.codice ?? null,
      titolo: stripHtml(c.titolo),
      figura: c.figuraRicercata ? titleCase(stripHtml(c.figuraRicercata)) : null,
      ente: c.entiRiferimento?.[0] ?? null,
      regioni,
      sediExtra,
      luoghi,
      province: [],
      categoria: c.categorie?.[0] ?? null,
      settori: c.settori ?? [],
      tipoProcedura: c.tipoProcedura ?? null,
      prove: estraiProve(testo),
      posti: c.numPosti ?? null,
      pubblicato: c.dataPubblicazione ?? null,
      scadenza: c.dataScadenza ?? null,
      titoloStudio: titolo,
      titoloStimato: stimato,
      requisiti: req,
      link: c.linkReindirizzamento
        || `https://www.inpa.gov.it/bandi-e-avvisi/dettaglio-bando-avviso/?concorso_id=${c.id}`,
    });
  }

  // Province ufficiali dal filtro nativo inPA: una query per sigla.
  // I bandi "Nazionale" (senza regione) vengono esclusi: inPA li restituisce
  // per qualsiasi provincia e taggarli tutti sarebbe fuorviante.
  console.log('Mappo le province ufficiali (107 sigle)...');
  const byId = new Map(bandi.map((b) => [b.id, b]));
  for (const [sigla, nome] of Object.entries(PROVINCE_NAME)) {
    const ids = await fetchProvinciaIds(sigla);
    for (const id of ids) {
      const b = byId.get(id);
      if (!b || !b.regioni.length) continue;
      if (!b.province.includes(sigla)) b.province.push(sigla);
      if (!b.luoghi.some((l) => l.toLowerCase() === nome.toLowerCase())) b.luoghi.push(nome);
    }
  }
  const conProvincia = bandi.filter((b) => b.province.length).length;
  console.log(`Province assegnate a ${conProvincia} bandi`);

  bandi.sort((a, b) => (a.scadenza ?? '9999').localeCompare(b.scadenza ?? '9999'));

  const perRegione = {};
  for (const r of REGIONI) perRegione[r] = 0;
  let senzaRegione = 0;
  for (const b of bandi) {
    if (!b.regioni.length) senzaRegione++;
    for (const r of b.regioni) perRegione[r]++;
  }

  const out = {
    aggiornato: new Date().toISOString(),
    fonte: 'inPA - Portale del reclutamento (portale.inpa.gov.it)',
    totale: bandi.length,
    perRegione,
    senzaRegione,
    bandi,
  };

  const { writeFile } = await import('node:fs/promises');
  await writeFile(OUT, JSON.stringify(out), 'utf8');
  console.log(`Salvato ${OUT.pathname} — ${bandi.length} bandi`);
  console.log('Bandi per regione:', JSON.stringify(perRegione));
  console.log('Senza regione:', senzaRegione);

  const stats = {};
  for (const b of bandi) stats[b.titoloStudio] = (stats[b.titoloStudio] ?? 0) + 1;
  console.log('Titoli di studio rilevati:', JSON.stringify(stats));
}

main().catch((e) => { console.error(e); process.exit(1); });
