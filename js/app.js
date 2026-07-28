/* Concorsi Italia — SPA: mappa → lista bandi con filtri, dati da inPA. */

// Le query ?v=... invalidano la cache del browser a ogni release:
// tenere la versione allineata a quella di index.html
import ITALY from '../assets/italy-map.js?v=20260722r';
import * as AI from './ai.js?v=20260722r';

// La geometria delle province è opzionale: se il file manca sull'hosting il
// portale funziona lo stesso (click regione → lista diretta) invece di morire
// sull'import fallito. Import dinamico con riserva.
let PROVMAP = {};
try {
  PROVMAP = (await import('../assets/italy-province.js?v=20260722r')).default;
} catch {
  console.warn('[mappa] assets/italy-province.js non disponibile: zoom province disattivato');
}

const SVGNS = 'http://www.w3.org/2000/svg';

// Mappa id SVG (inglese) → nome regione usato nei dati inPA
const SVG_TO_REGIONE = {
  'abruzzo': 'Abruzzo',
  'aosta-valley': "Valle d'Aosta",
  'apulia': 'Puglia',
  'basilicata': 'Basilicata',
  'calabria': 'Calabria',
  'campania': 'Campania',
  'emilia-romagna': 'Emilia-Romagna',
  'friuli-venezia-giulia': 'Friuli-Venezia Giulia',
  'lazio': 'Lazio',
  'liguria': 'Liguria',
  'lombardy': 'Lombardia',
  'marche': 'Marche',
  'molise': 'Molise',
  'piedmont': 'Piemonte',
  'sardinia': 'Sardegna',
  'sicily': 'Sicilia',
  'trentino-south-tyrol': 'Trentino-Alto Adige',
  'tuscany': 'Toscana',
  'umbria': 'Umbria',
  'veneto': 'Veneto',
};

const TITOLI_STUDIO = [
  ['media', "Scuola dell'obbligo"],
  ['diploma', 'Diploma'],
  ['laurea-triennale', 'Laurea triennale'],
  ['laurea', 'Laurea'],
  ['laurea-magistrale', 'Laurea magistrale'],
  ['dottorato', 'Dottorato'],
  ['nd', 'Non specificato'],
];
const TITOLI_LABEL = Object.fromEntries(TITOLI_STUDIO);

const REQUISITI = [
  ['patente', 'Patente'],
  ['inglese', 'Inglese'],
  ['altre-lingue', 'Altre lingue'],
  ['informatica', 'Informatica'],
  ['esperienza', 'Esperienza'],
  ['albo', 'Iscrizione albo'],
  ['abilitazione', 'Abilitazione'],
  ['specializzazione', 'Specializzazione'],
];
const REQ_LABEL = Object.fromEntries(REQUISITI);

const PROVA_LABEL = {
  'ESAMI': 'Esami',
  'TITOLI': 'Titoli',
  'TITOLI_ESAMI': 'Titoli ed esami',
  'COLLOQUIO': 'Colloquio',
  'TITOLI_COLLOQUIO': 'Titoli e colloquio',
  'CORSO_CONCORSO': 'Corso-concorso',
  'PROVE_ACCERTAMENTO_PROFES': 'Prove di accertamento',
};

const PAGE = 30;

const state = {
  data: null,
  regione: null,          // nome regione, '__all__' o '__nd__'
  shown: PAGE,
  filtri: {
    testo: '',
    luogo: '',
    titoli: new Set(),
    requisiti: new Set(),
    categoria: '',
    prova: '',
    scadenza: '',
    posti: '',
    ordine: 'scadenza',
  },
};

const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

const slugify = (s) => s.toLowerCase().replace(/'/g, '').replace(/\s+/g, '-');
const REGIONE_BY_SLUG = {};
for (const r of Object.values(SVG_TO_REGIONE)) REGIONE_BY_SLUG[slugify(r)] = r;

function giorniAllaScadenza(iso) {
  if (!iso) return null;
  return Math.ceil((new Date(iso) - Date.now()) / 86400000);
}

function fmtData(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}

function esc(s) {
  return (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// ---------------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------------

const BANDO_BY_ID = {};

async function init() {
  // stato del portale (interruttore demo dell'admin): letto in parallelo ai dati
  const portalReq = fetch('data/portal.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);

  // no-cache: i dati si rivalidano a ogni visita (il cron li aggiorna spesso)
  const res = await fetch('data/bandi.json', { cache: 'no-cache' });
  state.data = await res.json();
  for (const b of state.data.bandi) BANDO_BY_ID[b.id] = b;

  // ?demo=1 vale solo se l'admin ha attivato la demo sul server
  const portal = await portalReq;
  if (window.CI_DEMO_REQUEST && portal?.demo) window.CI_UNLOCK_DEMO?.();

  buildMap();
  buildRegionPills();
  buildFilters();
  bindUi();
  bindSettings();
  bindAi();
  bindCols();
  bindHoverSync();
  bindRegionZoom();
  bindTheme();
  bindApiIndicators();
  bindDemo();

  const upd = fmtData(state.data.aggiornato);
  $('#header-meta').innerHTML = `Aggiornato al <strong>${upd}</strong><br>${state.data.totale} bandi aperti`;
  $('#footer-updated').textContent = `Dati sincronizzati da inPA il ${upd}. ${state.data.totale} bandi aperti in tutta Italia.`;
  $('#hero-stats').innerHTML = `
    <span class="hero-stat"><b>${state.data.totale}</b> bandi aperti</span>
    <span class="hero-stat"><b>20</b> regioni</span>
    <span class="hero-stat">aggiornato al <b>${upd}</b></span>`;

  window.addEventListener('hashchange', route);
  route();
}

// ---------------------------------------------------------------------------
// Mappa SVG
// ---------------------------------------------------------------------------

function buildMap() {
  const svg = $('#italy-map');
  svg.setAttribute('viewBox', ITALY.viewBox);
  const counts = state.data.perRegione;
  const max = Math.max(...Object.values(counts), 1);

  for (const loc of ITALY.locations) {
    const nome = SVG_TO_REGIONE[loc.id];
    const n = counts[nome] ?? 0;
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', loc.path);
    p.dataset.regione = nome;
    if (n > 0) {
      p.setAttribute('tabindex', '0');
      p.setAttribute('role', 'button');
      p.setAttribute('aria-label', `${nome}: ${n} bandi aperti`);
    } else {
      // regione senza bandi: visibile ma disattivata
      p.classList.add('is-disabled');
      p.setAttribute('aria-disabled', 'true');
      p.setAttribute('aria-label', `${nome}: nessun bando aperto`);
    }
    // Classe "heat" in 5 fasce sulla radice quadrata (distribuzione più leggibile)
    const level = n === 0 ? 0 : Math.min(5, 1 + Math.floor((Math.sqrt(n) / Math.sqrt(max)) * 4.999));
    p.classList.add(`heat-${level}`);
    svg.appendChild(p);
  }

  // Pulsante "Destinazione non definita" dentro la mappa (mare a sud-ovest)
  if (state.data.senzaRegione > 0) {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'map-nd');
    g.setAttribute('tabindex', '0');
    g.setAttribute('role', 'button');
    g.dataset.regione = '__nd__';
    g.setAttribute('aria-label', `Tutta Italia, destinazione non definita: ${state.data.senzaRegione} bandi`);
    g.innerHTML = `
      <rect x="8" y="702" width="196" height="82" rx="10"></rect>
      <circle cx="40" cy="743" r="19"></circle>
      <text class="map-nd-q" x="40" y="752">?</text>
      <text class="map-nd-t1" x="70" y="734">Destinazione</text>
      <text class="map-nd-t1" x="70" y="752">non definita</text>
      <text class="map-nd-t2" x="70" y="772">${state.data.senzaRegione} bandi ›</text>`;
    svg.appendChild(g);
    const goNd = () => goToRegione('__nd__');
    g.addEventListener('click', goNd);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goNd(); }
    });
  }

  // Badge con il numero di bandi al centro di ogni regione.
  // Piccoli aggiustamenti manuali dove il centro geometrico cade male.
  const BADGE_OFFSET = {
    'liguria': [-10, 10], 'calabria': [6, -6], 'puglia': [10, -8],
    'lombardy': [0, 8], 'trentino-south-tyrol': [0, -6], 'campania': [-4, -4],
  };
  const buildBadges = (tries) => {
    if (svg.querySelector('.map-badges')) return;
    const probe = svg.querySelector('path');
    if (!probe || probe.getBBox().width === 0) {
      // mappa non ancora visibile (es. dietro il login): riprova tra poco
      if (tries > 0) setTimeout(() => buildBadges(tries - 1), 400);
      return;
    }
    const badges = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    badges.setAttribute('class', 'map-badges');
    badges.setAttribute('aria-hidden', 'true');
    for (const p of svg.querySelectorAll('path')) {
      const nome = p.dataset.regione;
      const n = counts[nome] ?? 0;
      const bb = p.getBBox();
      const [dx, dy] = BADGE_OFFSET[ITALY.locations.find((l) => SVG_TO_REGIONE[l.id] === nome)?.id] ?? [0, 0];
      const cx = bb.x + bb.width / 2 + dx;
      const cy = bb.y + bb.height / 2 + dy;
      const r = n >= 100 ? 15 : 12;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', `map-badge${n === 0 ? ' map-badge--zero' : ''}`);
      g.innerHTML = `<circle cx="${cx}" cy="${cy}" r="${r}"></circle>
        <text x="${cx}" y="${cy + 4}">${n}</text>`;
      badges.appendChild(g);
    }
    svg.appendChild(badges);
  };
  buildBadges(60);

  const tooltip = $('#map-tooltip');
  svg.addEventListener('pointermove', (e) => {
    const path = e.target.closest('path');
    if (!path) { tooltip.classList.remove('is-visible'); return; }
    const nome = path.dataset.regione;
    const n = counts[nome] ?? 0;
    tooltip.innerHTML = `<b>${esc(nome)}</b>${n} band${n === 1 ? 'o' : 'i'} apert${n === 1 ? 'o' : 'i'}`;
    const rect = svg.parentElement.getBoundingClientRect();
    tooltip.style.left = `${e.clientX - rect.left}px`;
    tooltip.style.top = `${e.clientY - rect.top}px`;
    tooltip.classList.add('is-visible');
  });
  svg.addEventListener('pointerleave', () => tooltip.classList.remove('is-visible'));

  // Click sulla regione: zoom sulla suddivisione in province (come su inPA);
  // le scelte speciali (__nd__) e le card regione vanno invece dirette alla lista
  svg.addEventListener('click', (e) => {
    const path = e.target.closest('path');
    if (path && !path.classList.contains('is-disabled')) openRegionZoom(path.dataset.regione);
  });
  svg.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.regione
        && !e.target.classList.contains('is-disabled')) {
      e.preventDefault();
      openRegionZoom(e.target.dataset.regione);
    }
  });
}

const regionSort = { key: 'nome', dir: 1 };

function renderRegionPills() {
  const counts = state.data.perRegione;
  const regioni = Object.keys(counts).sort((a, b) =>
    regionSort.key === 'nome'
      ? regionSort.dir * a.localeCompare(b, 'it')
      : regionSort.dir * (counts[a] - counts[b]) || a.localeCompare(b, 'it'));
  $('#region-pills').innerHTML = regioni.map((r) => {
    const n = counts[r];
    return `
    <button class="region-pill${n === 0 ? ' region-pill--off' : ''}" data-region="${esc(r)}"${n === 0 ? ' disabled title="Nessun bando aperto"' : ''}>
      <span>${esc(r)}</span><span class="pill-count">${n}</span>
    </button>`;
  }).join('');

  for (const btn of document.querySelectorAll('.sort-btn')) {
    const active = btn.dataset.sort === regionSort.key;
    btn.setAttribute('aria-pressed', String(active));
    btn.querySelector('.sort-arrow').textContent = active ? (regionSort.dir === 1 ? '↑' : '↓') : '↕';
  }
}

function buildRegionPills() {
  renderRegionPills();
  $('#count-all').textContent = state.data.totale;
  $('#count-nd').textContent = state.data.senzaRegione;
  $('#qa-nd').hidden = state.data.senzaRegione === 0;
  document.querySelector('.region-list').addEventListener('click', (e) => {
    const btn = e.target.closest('.region-pill');
    // stesso flusso del click sulla mappa: zoom sulla regione con le province
    if (btn) openRegionZoom(btn.dataset.region);
  });
  document.querySelector('.quick-actions').addEventListener('click', (e) => {
    const btn = e.target.closest('.qa-card');
    if (btn) goToRegione(btn.dataset.region);
  });
  document.querySelector('.region-sort').addEventListener('click', (e) => {
    const btn = e.target.closest('.sort-btn');
    if (!btn) return;
    if (regionSort.key === btn.dataset.sort) {
      regionSort.dir *= -1;             // secondo click: inverte la direzione
    } else {
      regionSort.key = btn.dataset.sort; // primo click: A→Z oppure bandi decrescenti
      regionSort.dir = btn.dataset.sort === 'nome' ? 1 : -1;
    }
    renderRegionPills();
  });
}

// ---------------------------------------------------------------------------
// Zoom regione: suddivisione in province (stile inPA)
// ---------------------------------------------------------------------------

let zoomRegion = null;

// bandi per provincia (solo quelli della regione con provincia ufficiale)
function provCounts(reg, data) {
  const counts = {};
  let max = 1;
  for (const p of data.provinces) {
    counts[p.sigla] = state.data.bandi.filter((b) =>
      b.regioni.includes(reg) && (b.province ?? []).includes(p.sigla)).length;
    if (counts[p.sigla] > max) max = counts[p.sigla];
  }
  return { counts, max };
}

function buildProvincePills(reg, data, counts) {
  $('#province-panel-title').textContent = `Province — ${reg}`;
  $('#province-pills').innerHTML = [...data.provinces]
    .sort((a, b) => a.nome.localeCompare(b.nome, 'it'))
    .map((p) => {
      const n = counts[p.sigla];
      return `
      <button class="region-pill prov-pill${n === 0 ? ' region-pill--off' : ''}" data-sigla="${esc(p.sigla)}"${n === 0 ? ' disabled title="Nessun bando"' : ''}>
        <span>${esc(p.nome)}</span><span class="pill-count">${n}</span>
      </button>`;
    }).join('');
}

function buildProvinceMap(reg, data, counts, max) {
  const svg = $('#province-map');
  svg.setAttribute('viewBox', data.viewBox);
  svg.innerHTML = '';
  $('#region-zoom-title').textContent = reg;

  for (const p of data.provinces) {
    const n = counts[p.sigla];
    const el = document.createElementNS(SVGNS, 'path');
    el.setAttribute('d', p.path);
    el.dataset.sigla = p.sigla;
    el.dataset.nome = p.nome;
    const level = n === 0 ? 0 : Math.min(5, 1 + Math.floor((Math.sqrt(n) / Math.sqrt(max)) * 4.999));
    el.classList.add(`heat-${level}`);
    if (n === 0) {
      el.classList.add('is-disabled');
      el.setAttribute('aria-disabled', 'true');
      el.setAttribute('aria-label', `${p.nome}: nessun bando`);
    } else {
      el.setAttribute('tabindex', '0');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `${p.nome}: ${n} bandi`);
    }
    svg.appendChild(el);
  }

  // badge sigla + conteggio (centroidi precalcolati nel build: niente getBBox)
  const badges = document.createElementNS(SVGNS, 'g');
  badges.setAttribute('class', 'map-badges');
  badges.setAttribute('aria-hidden', 'true');
  for (const p of data.provinces) {
    const n = counts[p.sigla];
    const g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', `map-badge prov-badge${n === 0 ? ' map-badge--zero' : ''}`);
    g.innerHTML = `<circle cx="${p.cx}" cy="${p.cy}" r="17"></circle>
      <text class="prov-sigla" x="${p.cx}" y="${p.cy - 2}">${p.sigla}</text>
      <text class="prov-n" x="${p.cx}" y="${p.cy + 11}">${n}</text>`;
    badges.appendChild(g);
  }
  svg.appendChild(badges);
}

function openRegionZoom(reg) {
  const data = PROVMAP[reg];
  if (!data) { goToRegione(reg); return; } // riserva: senza geometria si va diretti
  zoomRegion = reg;
  const { counts, max } = provCounts(reg, data);
  buildProvinceMap(reg, data, counts, max);
  buildProvincePills(reg, data, counts);

  // Diagnostica: tutte le province a 0 ma la regione ha bandi = il dataset in
  // uso non contiene ancora il campo "province" (sync.php da rilanciare)
  const tuttiZero = Object.values(counts).every((n) => n === 0);
  const hint = document.querySelector('#region-zoom .map-hint');
  hint.textContent = tuttiZero && (state.data.perRegione[reg] ?? 0) > 0
    ? '⚠ Dati per provincia non presenti nel dataset: rilancia la sincronizzazione (php scripts/sync.php) sul server.'
    : 'Clicca una provincia per vedere i suoi bandi';

  // pannello card: le regioni sfumano, entrano le province (sincronizzato)
  const main = $('#region-panel-main');
  main.classList.add('panel-out');
  setTimeout(() => {
    main.hidden = true;
    main.classList.remove('panel-out');
    const pp = $('#province-panel');
    pp.hidden = false;
    pp.classList.remove('panel-in');
    void pp.offsetWidth;
    pp.classList.add('panel-in');
  }, 320);

  // origine dello zoom = centro della regione cliccata sulla mappa Italia
  const italy = $('#italy-view');
  const svg = $('#italy-map');
  const path = document.querySelector(`#italy-map path[data-regione="${CSS.escape(reg)}"]`);
  try {
    const bb = path.getBBox();
    const vb = svg.viewBox.baseVal;
    svg.style.transformOrigin = `${((bb.x + bb.width / 2) / vb.width) * 100}% ${((bb.y + bb.height / 2) / vb.height) * 100}%`;
  } catch { svg.style.transformOrigin = '50% 50%'; }

  italy.classList.add('is-zooming');
  setTimeout(() => {
    italy.hidden = true;
    italy.classList.remove('is-zooming');
    const zoom = $('#region-zoom');
    zoom.hidden = false;
    zoom.classList.remove('is-entering');
    void zoom.offsetWidth;
    zoom.classList.add('is-entering');
  }, 320);
}

function closeRegionZoom() {
  zoomRegion = null;
  $('#region-zoom').hidden = true;
  const italy = $('#italy-view');
  italy.hidden = false;
  italy.classList.remove('is-entering');
  void italy.offsetWidth;
  italy.classList.add('is-entering');
  setTimeout(() => italy.classList.remove('is-entering'), 400);

  // pannello card: tornano le regioni
  $('#province-panel').hidden = true;
  const main = $('#region-panel-main');
  main.hidden = false;
  main.classList.remove('panel-in');
  void main.offsetWidth;
  main.classList.add('panel-in');
  setTimeout(() => main.classList.remove('panel-in'), 400);
}

function bindRegionZoom() {
  const svg = $('#province-map');
  svg.addEventListener('click', (e) => {
    const p = e.target.closest('path');
    if (p && !p.classList.contains('is-disabled') && zoomRegion) {
      location.hash = `#/regione/${slugify(zoomRegion)}/${p.dataset.sigla}`;
    }
  });
  svg.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.sigla
        && !e.target.classList.contains('is-disabled') && zoomRegion) {
      e.preventDefault();
      location.hash = `#/regione/${slugify(zoomRegion)}/${e.target.dataset.sigla}`;
    }
  });
  $('#btn-zoom-back').addEventListener('click', closeRegionZoom);
  $('#btn-zoom-all').addEventListener('click', () => { if (zoomRegion) goToRegione(zoomRegion); });

  // Card province: click = stesso effetto del click sulla mappa
  const pills = $('#province-pills');
  pills.addEventListener('click', (e) => {
    const b = e.target.closest('.prov-pill');
    if (b && !b.disabled && zoomRegion) {
      location.hash = `#/regione/${slugify(zoomRegion)}/${b.dataset.sigla}`;
    }
  });

  // Hover biunivoco provincia (mappa) ⇄ card provincia
  const provPillOf = (sigla) => document.querySelector(`.prov-pill[data-sigla="${CSS.escape(sigla)}"]`);
  const provPathOf = (sigla) => document.querySelector(`#province-map path[data-sigla="${CSS.escape(sigla)}"]`);
  svg.addEventListener('pointerover', (e) => {
    const p = e.target.closest('path');
    if (p && !p.classList.contains('is-disabled')) provPillOf(p.dataset.sigla)?.classList.add('is-hi');
  });
  svg.addEventListener('pointerout', (e) => {
    const p = e.target.closest('path');
    if (p) provPillOf(p.dataset.sigla)?.classList.remove('is-hi');
  });
  pills.addEventListener('pointerover', (e) => {
    const b = e.target.closest('.prov-pill');
    if (b && !b.classList.contains('region-pill--off')) provPathOf(b.dataset.sigla)?.classList.add('is-hi');
  });
  pills.addEventListener('pointerout', (e) => {
    const b = e.target.closest('.prov-pill');
    if (b) provPathOf(b.dataset.sigla)?.classList.remove('is-hi');
  });
}

// ---------------------------------------------------------------------------
// Hover sincronizzato mappa ⇄ card regione
// ---------------------------------------------------------------------------

function bindHoverSync() {
  const svg = $('#italy-map');
  const list = document.querySelector('.region-list');
  const pillOf = (r) => document.querySelector(`.region-pill[data-region="${CSS.escape(r)}"]`);
  const pathOf = (r) => document.querySelector(`#italy-map path[data-regione="${CSS.escape(r)}"]`);

  svg.addEventListener('pointerover', (e) => {
    const p = e.target.closest('path');
    if (p && !p.classList.contains('is-disabled')) pillOf(p.dataset.regione)?.classList.add('is-hi');
  });
  svg.addEventListener('pointerout', (e) => {
    const p = e.target.closest('path');
    if (p) pillOf(p.dataset.regione)?.classList.remove('is-hi');
  });
  list.addEventListener('pointerover', (e) => {
    const b = e.target.closest('.region-pill');
    if (b && !b.classList.contains('region-pill--off')) pathOf(b.dataset.region)?.classList.add('is-hi');
  });
  list.addEventListener('pointerout', (e) => {
    const b = e.target.closest('.region-pill');
    if (b) pathOf(b.dataset.region)?.classList.remove('is-hi');
  });
}

// ---------------------------------------------------------------------------
// Routing e transizioni
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Filtri ⇄ URL: ogni ricerca è condivisibile (#/regione/puglia/BR?titoli=...)
// ---------------------------------------------------------------------------

function serializeFiltri() {
  const f = state.filtri;
  const p = new URLSearchParams();
  if (f.testo) p.set('q', f.testo);
  if (f.luogo) p.set('luogo', f.luogo);
  if (f.titoli.size) p.set('titoli', [...f.titoli].join(','));
  if (f.requisiti.size) p.set('req', [...f.requisiti].join(','));
  if (f.categoria) p.set('cat', f.categoria);
  if (f.prova) p.set('prova', f.prova);
  if (f.scadenza) p.set('scad', f.scadenza);
  if (f.posti) p.set('posti', f.posti);
  if (f.ordine !== 'scadenza') p.set('ord', f.ordine);
  return p.toString();
}

function currentPath() {
  if (state.regione === '__all__') return '#/italia';
  if (state.regione === '__nd__') return '#/regione/altre-sedi';
  return `#/regione/${slugify(state.regione)}`;
}

// Aggiorna l'URL senza scatenare hashchange (replaceState)
function updateUrl() {
  if (!state.regione) return;
  const qs = serializeFiltri();
  history.replaceState(null, '', location.pathname + location.search + currentPath() + (qs ? `?${qs}` : ''));
}

function applyQueryFiltri(qs) {
  const p = new URLSearchParams(qs);
  const f = state.filtri;
  f.testo = (p.get('q') ?? '').toLowerCase();
  f.luogo = (p.get('luogo') ?? '').toLowerCase();
  f.titoli = new Set((p.get('titoli') ?? '').split(',').filter(Boolean));
  f.requisiti = new Set((p.get('req') ?? '').split(',').filter(Boolean));
  f.categoria = p.get('cat') ?? '';
  f.prova = p.get('prova') ?? '';
  f.scadenza = p.get('scad') ?? '';
  f.posti = p.get('posti') ?? '';
  f.ordine = p.get('ord') ?? 'scadenza';
}

// Allinea i controlli del pannello allo stato (dopo un deep-link)
function syncFilterControls() {
  const f = state.filtri;
  $('#f-testo').value = f.testo;
  $('#f-luogo').value = $('#f-luogo').value.toLowerCase() === f.luogo ? $('#f-luogo').value : f.luogo;
  $('#f-categoria').value = f.categoria;
  $('#f-prova').value = f.prova;
  $('#f-scadenza').value = f.scadenza;
  $('#f-posti').value = f.posti;
  $('#f-ordine').value = f.ordine;
  for (const chip of document.querySelectorAll('#f-titoli .chip')) {
    chip.setAttribute('aria-pressed', String(f.titoli.has(chip.dataset.k)));
  }
  for (const chip of document.querySelectorAll('#f-requisiti .chip')) {
    chip.setAttribute('aria-pressed', String(f.requisiti.has(chip.dataset.k)));
  }
  updateFiltersBadge();
}

function goToRegione(regione) {
  if (regione === '__all__') location.hash = '#/italia';
  else if (regione === '__nd__') location.hash = '#/regione/altre-sedi';
  else location.hash = `#/regione/${slugify(regione)}`;
}

function route() {
  const [path, query] = location.hash.split('?');
  let target = null;
  let provSigla = null;
  if (path === '#/italia') target = '__all__';
  else if (path === '#/regione/altre-sedi') target = '__nd__';
  else {
    const m = path.match(/^#\/regione\/([^/]+)(?:\/([A-Za-z]{2}))?$/);
    if (m) {
      target = REGIONE_BY_SLUG[m[1]] ?? null;
      provSigla = m[2] ? m[2].toUpperCase() : null;
    }
  }

  if (target) {
    state.regione = target;
    state.shown = PAGE;
    // filtri dal deep-link (?titoli=...&scad=...): l'URL è la fonte di verità
    if (query != null) applyQueryFiltri(query);
    // deep-link provincia (#/regione/puglia/BR): applica il filtro località
    if (provSigla && !state.filtri.luogo) {
      const prov = PROVMAP[target]?.provinces.find((p) => p.sigla === provSigla);
      state.filtri.luogo = (prov?.nome ?? provSigla).toLowerCase();
      $('#f-luogo').value = prov?.nome ?? provSigla;
    }
    syncFilterControls();
    showScreen('list', 'right');
    renderList();
    updateUrl();
  } else {
    state.regione = null;
    showScreen('map', 'left');
  }
}

function showScreen(name, dir) {
  const map = $('#screen-map');
  const list = $('#screen-list');
  const show = name === 'map' ? map : list;
  const hide = name === 'map' ? list : map;
  if (!show.hidden && hide.hidden) return;
  hide.hidden = true;
  hide.classList.remove('is-entering-right', 'is-entering-left');
  show.hidden = false;
  show.classList.remove('is-entering-right', 'is-entering-left');
  void show.offsetWidth; // riavvia l'animazione
  show.classList.add(dir === 'right' ? 'is-entering-right' : 'is-entering-left');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ---------------------------------------------------------------------------
// Filtri
// ---------------------------------------------------------------------------

function buildFilters() {
  $('#f-titoli').innerHTML = TITOLI_STUDIO.map(([k, label]) =>
    `<button class="chip" data-k="${k}" aria-pressed="false">${label}</button>`).join('');
  $('#f-requisiti').innerHTML = REQUISITI.map(([k, label]) =>
    `<button class="chip" data-k="${k}" aria-pressed="false">${label}</button>`).join('');

  const cats = [...new Set(state.data.bandi.map((b) => b.categoria).filter(Boolean))].sort();
  $('#f-categoria').innerHTML = '<option value="">Tutte le procedure</option>'
    + cats.map((c) => `<option value="${esc(c)}">${esc(c.trim())}</option>`).join('');

  const prove = [...new Set(state.data.bandi.map((b) => b.tipoProcedura).filter(Boolean))];
  $('#f-prova').innerHTML = '<option value="">Tutte le modalità</option>'
    + '<optgroup label="Filtri sulle prove">'
    + '<option value="S:no-scritta">Senza prova scritta (colloquio o soli titoli)</option>'
    + '<option value="S:scritta">Con prova scritta dichiarata nel bando</option>'
    + '<option value="S:preselettiva">Con preselezione dichiarata</option>'
    + '</optgroup>'
    + '<optgroup label="Modalità esatta">'
    + prove.map((p) => `<option value="${esc(p)}">${PROVA_LABEL[p] ?? p}</option>`).join('')
    + '</optgroup>';
}

function bindUi() {
  $('#btn-back').addEventListener('click', () => { location.hash = '#/'; });

  // Chips (toggle multiplo)
  for (const [wrapId, set] of [['#f-titoli', state.filtri.titoli], ['#f-requisiti', state.filtri.requisiti]]) {
    $(wrapId).addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      const k = chip.dataset.k;
      const on = !set.has(k);
      set[on ? 'add' : 'delete'](k);
      chip.setAttribute('aria-pressed', String(on));
      onFiltersChanged();
    });
  }

  let debounce;
  $('#f-testo').addEventListener('input', (e) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { state.filtri.testo = e.target.value.trim().toLowerCase(); onFiltersChanged(); }, 200);
  });

  let debounceLuogo;
  $('#f-luogo').addEventListener('input', (e) => {
    clearTimeout(debounceLuogo);
    debounceLuogo = setTimeout(() => { state.filtri.luogo = e.target.value.trim().toLowerCase(); onFiltersChanged(); }, 200);
  });

  for (const [id, key] of [['#f-categoria', 'categoria'], ['#f-prova', 'prova'], ['#f-scadenza', 'scadenza'], ['#f-posti', 'posti'], ['#f-ordine', 'ordine']]) {
    $(id).addEventListener('change', (e) => { state.filtri[key] = e.target.value; onFiltersChanged(); });
  }

  $('#btn-reset').addEventListener('click', resetFilters);

  // Drawer mobile
  const drawer = $('#filters');
  const overlay = $('#filters-overlay');
  const openDrawer = (open) => {
    drawer.classList.toggle('is-open', open);
    overlay.hidden = !open;
    $('#btn-filtri').setAttribute('aria-expanded', String(open));
    document.body.style.overflow = open ? 'hidden' : '';
  };
  $('#btn-filtri').addEventListener('click', () => openDrawer(true));
  $('#btn-close-filters').addEventListener('click', () => openDrawer(false));
  $('#btn-apply').addEventListener('click', () => openDrawer(false));
  overlay.addEventListener('click', () => openDrawer(false));

  $('#btn-more').addEventListener('click', () => {
    state.shown += PAGE;
    renderList(true);
  });
}

function resetFilters() {
  state.filtri.testo = '';
  state.filtri.luogo = '';
  state.filtri.titoli.clear();
  state.filtri.requisiti.clear();
  state.filtri.categoria = state.filtri.prova = state.filtri.scadenza = state.filtri.posti = '';
  state.filtri.ordine = 'scadenza';
  $('#f-testo').value = '';
  $('#f-luogo').value = '';
  $('#f-categoria').value = $('#f-prova').value = $('#f-scadenza').value = $('#f-posti').value = '';
  $('#f-ordine').value = 'scadenza';
  document.querySelectorAll('.chip[aria-pressed="true"]').forEach((c) => c.setAttribute('aria-pressed', 'false'));
  onFiltersChanged();
}

function onFiltersChanged() {
  state.shown = PAGE;
  updateFiltersBadge();
  renderList();
  updateUrl(); // l'URL riflette sempre la ricerca corrente (condivisibile)
}

function activeFilterCount() {
  const f = state.filtri;
  return (f.testo ? 1 : 0) + (f.luogo ? 1 : 0) + f.titoli.size + f.requisiti.size
    + (f.categoria ? 1 : 0) + (f.prova ? 1 : 0) + (f.scadenza ? 1 : 0) + (f.posti ? 1 : 0);
}

function updateFiltersBadge() {
  const n = activeFilterCount();
  const badge = $('#filters-badge');
  badge.hidden = n === 0;
  badge.textContent = n;
}

// ---------------------------------------------------------------------------
// Lista bandi
// ---------------------------------------------------------------------------

function bandiFiltrati() {
  const f = state.filtri;
  let list = state.data.bandi;

  if (state.regione === '__nd__') list = list.filter((b) => !b.regioni.length);
  else if (state.regione !== '__all__') list = list.filter((b) => b.regioni.includes(state.regione));

  if (f.testo) {
    list = list.filter((b) =>
      (b.titolo ?? '').toLowerCase().includes(f.testo)
      || (b.ente ?? '').toLowerCase().includes(f.testo)
      || (b.figura ?? '').toLowerCase().includes(f.testo));
  }
  if (f.luogo) {
    // oltre alle località estratte, cerca anche in ente e sedi: il filtro
    // resta utile pure se bandi.json non è ancora stato rigenerato col cron
    list = list.filter((b) =>
      (b.luoghi ?? []).some((l) => l.toLowerCase().includes(f.luogo))
      || (b.province ?? []).includes(f.luogo.toUpperCase()) // sigla esatta: "br" → Brindisi
      || (b.ente ?? '').toLowerCase().includes(f.luogo)
      || (b.sediExtra ?? []).some((s) => s.toLowerCase().includes(f.luogo)));
  }
  if (f.titoli.size) list = list.filter((b) => f.titoli.has(b.titoloStudio));
  if (f.requisiti.size) list = list.filter((b) => [...f.requisiti].every((r) => b.requisiti.includes(r)));
  if (f.categoria) list = list.filter((b) => b.categoria === f.categoria);
  if (f.prova === 'S:no-scritta') {
    // certo per definizione: queste modalità non prevedono prova scritta
    list = list.filter((b) =>
      ['COLLOQUIO', 'TITOLI_COLLOQUIO', 'TITOLI'].includes(b.tipoProcedura)
      && !(b.prove ?? []).includes('scritta'));
  } else if (f.prova === 'S:scritta') {
    list = list.filter((b) => (b.prove ?? []).includes('scritta'));
  } else if (f.prova === 'S:preselettiva') {
    list = list.filter((b) => (b.prove ?? []).includes('preselettiva'));
  } else if (f.prova) {
    list = list.filter((b) => b.tipoProcedura === f.prova);
  }
  if (f.scadenza) {
    const g = Number(f.scadenza);
    list = list.filter((b) => {
      const d = giorniAllaScadenza(b.scadenza);
      return d !== null && d >= 0 && d <= g;
    });
  }
  if (f.posti) list = list.filter((b) => (b.posti ?? 0) >= Number(f.posti));

  // I dati arrivano già ordinati per scadenza crescente
  if (f.ordine === 'recenti') list = [...list].sort((a, b) => (b.pubblicato ?? '').localeCompare(a.pubblicato ?? ''));
  else if (f.ordine === 'posti') list = [...list].sort((a, b) => (b.posti ?? 0) - (a.posti ?? 0));

  return list;
}

function deadlineBadge(iso) {
  const d = giorniAllaScadenza(iso);
  if (d === null) return '<span class="deadline">senza scadenza</span>';
  if (d <= 0) return '<span class="deadline d-urgent">scade oggi</span>';
  if (d <= 7) return `<span class="deadline d-urgent">scade tra ${d} g</span>`;
  if (d <= 15) return `<span class="deadline d-soon">scade tra ${d} g</span>`;
  if (d <= 30) return `<span class="deadline d-mid">scade tra ${d} g</span>`;
  return `<span class="deadline d-ok">scade tra ${d} g</span>`;
}

// Classe di urgenza della card: rosso ≤7g, arancione ≤15g, giallo ≤30g, verde oltre
function urgencyClass(iso) {
  const d = giorniAllaScadenza(iso);
  if (d === null) return '';
  if (d <= 7) return ' card--u1';
  if (d <= 15) return ' card--u2';
  if (d <= 30) return ' card--u3';
  return ' card--u4';
}

function cardHtml(b) {
  const tags = [];
  if (state.regione === '__all__' || state.regione === '__nd__') {
    for (const r of b.regioni.slice(0, 2)) tags.push(`<span class="tag">📍 ${esc(r)}</span>`);
  }
  for (const l of (b.luoghi ?? []).slice(0, 2)) tags.push(`<span class="tag">📍 ${esc(l)}</span>`);
  if (b.titoloStudio !== 'nd') {
    tags.push(`<span class="tag t-titolo">🎓 ${TITOLI_LABEL[b.titoloStudio] ?? b.titoloStudio}${b.titoloStimato ? ' (stima)' : ''}</span>`);
  }
  if (b.posti && b.posti > 1) tags.push(`<span class="tag t-posti">${b.posti} posti</span>`);
  if (b.categoria) tags.push(`<span class="tag">${esc(b.categoria.trim())}</span>`);
  if (b.tipoProcedura) tags.push(`<span class="tag">${PROVA_LABEL[b.tipoProcedura] ?? ''}</span>`);
  const PROVE_TAG = { scritta: '✍ Prova scritta', orale: '🗣 Prova orale', pratica: '🛠 Prova pratica', preselettiva: '⏳ Preselezione' };
  for (const pv of (b.prove ?? [])) {
    // "orale" è già implicito nelle modalità a colloquio: niente doppione
    if (pv === 'orale' && ['COLLOQUIO', 'TITOLI_COLLOQUIO'].includes(b.tipoProcedura)) continue;
    if (PROVE_TAG[pv]) tags.push(`<span class="tag">${PROVE_TAG[pv]}</span>`);
  }
  for (const r of b.requisiti.slice(0, 4)) tags.push(`<span class="tag">${REQ_LABEL[r] ?? r}</span>`);

  const ai = aiDataFor(b);
  const titleHtml = ai
    ? `<h3 class="card-title is-ai" data-view="ai">${esc(ai.t)}</h3>
       ${ai.s ? `<p class="ai-sintesi">${esc(ai.s)}</p>` : ''}
       <button class="ai-toggle" type="button">✨ semplificato con AI · vedi originale</button>`
    : `<h3 class="card-title${(b.titolo ?? '').length > 160 ? ' clamp' : ''}" data-view="orig">${esc(b.titolo)}</h3>`;

  return `
  <article class="card${urgencyClass(b.scadenza)}" data-id="${esc(b.id)}">
    <div class="card-top">
      <span class="card-ente">${esc(b.ente ?? 'Ente non indicato')}</span>
      ${deadlineBadge(b.scadenza)}
    </div>
    ${titleHtml}
    ${b.figura ? `<p class="card-figura">${esc(b.figura)}</p>` : ''}
    <div class="card-tags">${tags.join('')}</div>
    <div class="card-foot">
      <span class="card-date">Scadenza: <strong>${fmtData(b.scadenza)}</strong></span>
      <span class="card-actions">
        ${ai ? '' : '<button class="btn-ai" type="button" title="Semplifica questa card con l\'AI" aria-label="Semplifica con AI">🪄</button>'}
        <a class="btn-bando" href="${esc(b.link)}" target="_blank" rel="noopener">Vai al bando ›</a>
      </span>
    </div>
  </article>`;
}

// Versione semplificata di un bando: prima quella arrivata dal server
// (campi tAI/sAI generati dal cron di sync.php), poi la cache locale del client
function aiDataFor(b) {
  if (!b) return null;
  if (b.tAI) return { t: b.tAI, s: b.sAI ?? '' };
  return AI.getCached(b.id);
}

// Applica il risultato AI a una card già renderizzata
function applyAiToCard(r) {
  const card = document.querySelector(`.card[data-id="${CSS.escape(r.id)}"]`);
  if (!card) return;
  card.querySelector('.card-veil')?.remove();
  card.querySelector('.btn-ai')?.remove();
  if (card.querySelector('.is-ai')) return;
  const h3 = card.querySelector('.card-title');
  if (!h3) return;
  h3.textContent = r.t;
  h3.classList.add('is-ai');
  h3.classList.remove('clamp');
  h3.dataset.view = 'ai';
  const frag = document.createElement('template');
  frag.innerHTML = `${r.s ? `<p class="ai-sintesi">${esc(r.s)}</p>` : ''}<button class="ai-toggle" type="button">✨ semplificato con AI · vedi originale</button>`;
  h3.after(frag.content);
}

// Indicatore visibile dello stato del percorso di semplificazione
function updateAiStatus(busyText) {
  const chip = $('#ai-status');
  const s = AI.loadSettings();
  chip.classList.remove('is-on', 'is-off', 'is-busy');
  if (window.CI_DEMO) {
    chip.classList.add('is-off');
    chip.textContent = '✨ AI non disponibile nella demo';
    return;
  }
  if (busyText) {
    chip.classList.add('is-busy');
    chip.textContent = busyText;
  } else if (!AI.isConfigured(s)) {
    if (state.data?.bandi.some((b) => b.tAI)) {
      // card già semplificate dal server: nessuna chiave necessaria
      chip.classList.add('is-on');
      chip.textContent = '✨ Card semplificate dal server';
    } else {
      chip.classList.add('is-off');
      chip.textContent = isAdmin() ? '✨ AI spenta — attivala qui' : '✨ AI non attiva';
    }
  } else if (!s.auto) {
    chip.classList.add('is-off');
    chip.textContent = '✨ AI in pausa (auto disattivato)';
  } else {
    const eff = AI.activeProviderInfo(s);
    chip.classList.add('is-on');
    chip.textContent = `✨ AI attiva · ${eff.model}${eff.fallback ? ' (riserva)' : ''}`;
  }
}

// Overlay di caricamento sulle card in semplificazione
function veilOn(id) {
  const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  if (!card || card.querySelector('.card-veil')) return;
  const veil = document.createElement('div');
  veil.className = 'card-veil';
  veil.innerHTML = '<span class="spinner" role="status" aria-label="Semplificazione in corso"></span>';
  // Dopo 3s il velo si riduce a mini-spinner in cima alla card,
  // così la lettura non resta bloccata dalle attese lunghe
  veil._mini = setTimeout(() => veil.classList.add('card-veil--mini'), 3000);
  card.appendChild(veil);
  // feedback sul pulsante bacchetta: in coda -> disabilitato e "al lavoro"
  const wand = card.querySelector('.btn-ai');
  if (wand) { wand.disabled = true; wand.classList.add('is-working'); }
}

function veilOff(id) {
  const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  const veil = card?.querySelector('.card-veil');
  if (veil) { clearTimeout(veil._mini); veil.remove(); }
  const wand = card?.querySelector('.btn-ai');
  if (wand) { wand.disabled = false; wand.classList.remove('is-working'); }
}

function bindAi() {
  AI.onQueued(veilOn);
  AI.onSettled((ids) => {
    ids.forEach(veilOff);
    // batch concluso: se siamo in fondo, il lazy load può proseguire
    if (AI.pendingCount() === 0) setTimeout(maybeLoadMore, 150);
  });
  AI.onSimplified(applyAiToCard);
  AI.onAiError((err) => {
    const n = $('#ai-notice');
    const msg = String(err.message ?? err);
    n.hidden = false;
    n.classList.remove('ai-notice--info');
    // troncamenti e risposte vuote sono transitori: il retry automatico li risolve
    n.textContent = /troncat|risposta vuota|senza testo/i.test(msg)
      ? `⚠ Risposta AI incompleta (${msg}). Riprovo automaticamente tra poco.`
      : `⚠ Semplificazione AI sospesa: ${msg}. Riprovo tra poco; se persiste controlla chiave e modello in ⚙.`;
    updateAiStatus();
  });
  AI.onBusy((busy) => updateAiStatus(busy ? '✨ Semplifico le card…' : null));
  AI.onModelSwitch((from, to) => {
    const n = $('#ai-notice');
    n.hidden = false;
    n.classList.add('ai-notice--info');
    n.textContent = `ℹ Quota esaurita per «${from}»: sono passato automaticamente a «${to}».`;
    updateAiStatus();
  });
  AI.onProviderFallback((motivo) => {
    const n = $('#ai-notice');
    n.hidden = false;
    n.classList.remove('ai-notice--info');
    const soglia = Math.round((AI.loadSettings().slowMs ?? AI.DEFAULTS.slowMs) / 1000);
    n.textContent = motivo === 'lento'
      ? `⚠ Gemini è troppo lento (oltre ${soglia} secondi): per questa sessione uso DeepSeek (a pagamento). Al prossimo accesso riprovo con Gemini. Puoi calibrare la soglia in ⚙ con "Misura velocità".`
      : '⚠ Gemini non disponibile: per questa sessione uso DeepSeek (a pagamento). Al prossimo accesso riprovo con Gemini.';
    updateAiStatus();
  });
  $('#ai-status').addEventListener('click', () => {
    if (window.CI_DEMO) { openDemoModal(); return; }
    openSettingsPanel?.(true);
  });

  // Delega: bacchetta AI, toggle originale/semplificato, espansione titoli
  $('#results-list').addEventListener('click', (e) => {
    const wand = e.target.closest('.btn-ai');
    if (wand) {
      if (window.CI_DEMO) { openDemoModal(); return; } // in demo l'AI non c'è
      const card = wand.closest('.card');
      const b = BANDO_BY_ID[card.dataset.id];
      if (!b) return;
      if (!AI.isConfigured()) {
        if (isAdmin()) openSettingsPanel?.(true); // serve prima una chiave API
        return;
      }
      AI.requestSimplify(b, true);
      return;
    }
    const toggle = e.target.closest('.ai-toggle');
    if (toggle) {
      const card = toggle.closest('.card');
      const h3 = card.querySelector('.card-title');
      const b = BANDO_BY_ID[card.dataset.id];
      const ai = aiDataFor(b);
      if (!b || !ai) return;
      const showOrig = h3.dataset.view === 'ai';
      h3.dataset.view = showOrig ? 'orig' : 'ai';
      h3.textContent = showOrig ? b.titolo : ai.t;
      h3.classList.toggle('is-ai', !showOrig);
      toggle.textContent = showOrig ? '✨ vedi versione semplificata' : '✨ semplificato con AI · vedi originale';
      card.querySelector('.ai-sintesi')?.toggleAttribute('hidden', showOrig);
      return;
    }
    const h3 = e.target.closest('.card-title.clamp, .card-title.expanded');
    if (h3) h3.classList.toggle('expanded');
  });
}

// Autocompletamento località: le opzioni seguono la regione corrente
let lastLuoghiRegion = null;
function updateLuoghiDatalist() {
  if (state.regione === lastLuoghiRegion) return;
  lastLuoghiRegion = state.regione;
  let scope = state.data.bandi;
  if (state.regione === '__nd__') scope = scope.filter((b) => !b.regioni.length);
  else if (state.regione !== '__all__') scope = scope.filter((b) => b.regioni.includes(state.regione));
  const counts = new Map();
  for (const b of scope) for (const l of b.luoghi ?? []) counts.set(l, (counts.get(l) ?? 0) + 1);
  const luoghi = [...counts.keys()].sort((a, b) => a.localeCompare(b, 'it'));
  $('#dl-luoghi').innerHTML = luoghi.map((l) =>
    `<option value="${esc(l)}">${counts.get(l)} band${counts.get(l) === 1 ? 'o' : 'i'}</option>`).join('');
}

function renderList(append = false) {
  if (!state.regione) return; // nessuna vista lista attiva
  updateLuoghiDatalist();
  const list = bandiFiltrati();
  const title = state.regione === '__all__' ? 'Tutta Italia'
    : state.regione === '__nd__' ? 'Tutta Italia — Destinazione non definita'
    : state.regione;
  $('#list-title').textContent = `${title}`;
  document.title = `${title} · Concorsi Italia`;

  const nf = activeFilterCount();
  $('#results-count').innerHTML = `<strong>${list.length}</strong> band${list.length === 1 ? 'o' : 'i'} ${nf ? `con ${nf} filtr${nf === 1 ? 'o' : 'i'} attiv${nf === 1 ? 'o' : 'i'}` : 'in ordine di scadenza'}`;

  const slice = list.slice(0, state.shown);
  const html = slice.length
    ? slice.map(cardHtml).join('')
    : '<div class="empty"><b>Nessun bando trovato</b>Prova ad allentare i filtri o a scegliere un\'altra regione.</div>';

  const wrap = $('#results-list');
  if (append) {
    // aggiunge solo le card nuove per non far saltare lo scroll
    const start = wrap.children.length;
    const tmp = document.createElement('div');
    tmp.innerHTML = slice.slice(start).map ? slice.slice(start).map(cardHtml).join('') : '';
    while (tmp.firstChild) wrap.appendChild(tmp.firstChild);
  } else {
    wrap.innerHTML = html;
  }

  $('#btn-more').hidden = list.length <= state.shown;

  updateAiStatus();
  AI.observeCards(wrap, (id) => BANDO_BY_ID[id]);
}

// ---------------------------------------------------------------------------
// Impostazioni AI
// ---------------------------------------------------------------------------

let openSettingsPanel = null;

// Solo l'account amministratore può vedere e modificare le impostazioni API
const isAdmin = () => document.documentElement.classList.contains('is-admin');

// ---------------------------------------------------------------------------
// Modalità demo (GitHub Pages o ?demo=1): niente login, AI disattivata
// ---------------------------------------------------------------------------

function openDemoModal() {
  $('#demo-modal').hidden = false;
  $('#demo-overlay').hidden = false;
}

function bindDemo() {
  if (!window.CI_DEMO) return;
  const close = () => {
    $('#demo-modal').hidden = true;
    $('#demo-overlay').hidden = true;
    sessionStorage.setItem('ci_demo_seen', '1');
  };
  $('#btn-demo-close').addEventListener('click', close);
  $('#demo-overlay').addEventListener('click', close);
  // mostrata una volta per sessione, all'ingresso
  if (!sessionStorage.getItem('ci_demo_seen')) openDemoModal();
}

function bindSettings() {
  const panel = $('#settings');
  const overlay = $('#settings-overlay');
  const status = $('#s-status');

  const refreshCacheInfo = () => {
    $('#s-cache-info').textContent = `Card semplificate in cache: ${AI.cacheSize()}`;
  };

  // Popola la tendina dei modelli Gemini (dalla cache locale o lista statica)
  const fillGmModels = (selected) => {
    const models = AI.geminiModelList();
    const value = selected || AI.loadSettings().gmModel;
    const all = models.includes(value) ? models : [value, ...models];
    $('#s-gm-model').innerHTML = all.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
    $('#s-gm-model').value = value;
  };

  // Aggiorna la lista dai server Google (in background, serve la chiave)
  const refreshGmModels = async (force) => {
    const key = $('#s-gm-key').value.trim() || AI.loadSettings().gmKey;
    if (!key) return;
    const info = $('#s-gm-models-info');
    try {
      const models = await AI.refreshGeminiModels(key, force);
      fillGmModels($('#s-gm-model').value);
      info.textContent = `Elenco aggiornato da Google: ${models.length} modelli disponibili. Se la quota si esaurisce, passo da solo al successivo.`;
    } catch (err) {
      info.textContent = `Elenco modelli non aggiornabile (${err.message ?? err}); uso la lista locale.`;
    }
  };

  // Stato dell'interruttore demo dal server (lettura: file statico portal.json)
  const refreshDemoToggle = async () => {
    try {
      const r = await fetch('data/portal.json', { cache: 'no-cache' });
      const j = r.ok ? await r.json() : null;
      $('#s-demo-enable').checked = !!j?.demo;
    } catch { $('#s-demo-enable').checked = false; }
  };

  const fillForm = () => {
    const s = AI.loadSettings();
    refreshDemoToggle();
    $('#s-ds-key').value = s.dsKey;
    $('#s-ds-model').value = s.dsModel;
    $('#s-gm-key').value = s.gmKey;
    fillGmModels(s.gmModel);
    $('#s-auto').checked = s.auto;
    $('#s-prefetch').value = s.prefetch ?? AI.DEFAULTS.prefetch;
    $('#s-slow').value = Math.round((s.slowMs ?? AI.DEFAULTS.slowMs) / 1000);
    setProvider(s.provider);
    refreshCacheInfo();
    status.textContent = '';
    refreshGmModels(false);
  };

  const setProvider = (p) => {
    for (const chip of document.querySelectorAll('#s-provider .chip')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.p === p));
    }
    $('#s-deepseek').hidden = p !== 'deepseek';
    $('#s-gemini').hidden = p !== 'gemini';
  };

  const currentProvider = () =>
    document.querySelector('#s-provider .chip[aria-pressed="true"]')?.dataset.p ?? 'deepseek';

  const formSettings = () => ({
    provider: currentProvider(),
    auto: $('#s-auto').checked,
    prefetch: Math.max(0, Math.min(60, parseInt($('#s-prefetch').value, 10) || 0)),
    slowMs: Math.max(2, Math.min(30, parseInt($('#s-slow').value, 10) || 8)) * 1000,
    dsKey: $('#s-ds-key').value.trim(),
    dsModel: $('#s-ds-model').value.trim() || AI.DEFAULTS.dsModel,
    gmKey: $('#s-gm-key').value.trim(),
    gmModel: $('#s-gm-model').value.trim() || AI.DEFAULTS.gmModel,
  });

  const open = (show) => {
    if (show && !isAdmin()) return; // impostazioni riservate all'amministratore
    panel.hidden = !show;
    overlay.hidden = !show;
    document.body.style.overflow = show ? 'hidden' : '';
    if (show) fillForm();
  };
  openSettingsPanel = open;

  $('#btn-settings').addEventListener('click', () => open(true));
  $('#btn-close-settings').addEventListener('click', () => open(false));
  overlay.addEventListener('click', () => open(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) open(false); });

  $('#s-provider').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) setProvider(chip.dataset.p);
  });

  $('#btn-save-settings').addEventListener('click', () => {
    const s = formSettings();
    // Preferenza automatica al provider gratuito: se c'è una chiave Gemini
    // il provider principale diventa Gemini; DeepSeek resta la riserva.
    if (s.gmKey) s.provider = 'gemini';
    else if (s.dsKey) s.provider = 'deepseek';
    AI.saveSettings(s);
    setProvider(s.provider);
    updateApiIndicators();
    status.textContent = s.gmKey && s.provider === 'gemini'
      ? '✓ Salvato. Gemini (gratuito) è il provider principale' + (s.dsKey ? ', DeepSeek farà da riserva.' : '.')
      : '✓ Impostazioni salvate.';
    $('#ai-notice').hidden = true;
    updateAiStatus();
    // riparte l'osservazione delle card visibili con le nuove impostazioni
    if (state.regione) renderList();
    setTimeout(() => open(false), 600);
  });

  $('#s-gm-refresh').addEventListener('click', () => {
    $('#s-gm-models-info').textContent = '⏳ Scarico l\'elenco modelli da Google…';
    refreshGmModels(true);
  });

  // Misura la velocità reale di Gemini e propone la soglia di lentezza
  $('#btn-gm-speed').addEventListener('click', async () => {
    const s = formSettings();
    const info = $('#s-speed-info');
    if (!s.gmKey) { info.textContent = '⚠ Inserisci prima la chiave Gemini.'; return; }
    info.textContent = '⏱ Eseguo 3 chiamate di prova…';
    try {
      const times = await AI.measureGemini(s, 3);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const max = Math.max(...times);
      // soglia consigliata: il massimo osservato + 50% di margine
      const suggested = Math.max(3, Math.min(30, Math.ceil((max * 1.5) / 1000)));
      $('#s-slow').value = suggested;
      info.textContent = `Tempi: ${times.map((t) => (t / 1000).toFixed(1) + 's').join(', ')} — media ${(avg / 1000).toFixed(1)}s, max ${(max / 1000).toFixed(1)}s. Soglia proposta: ${suggested}s (premi Salva per confermare).`;
    } catch (err) {
      info.textContent = `✗ Misura fallita: ${err.message ?? err}`;
    }
  });
  $('#s-gm-key').addEventListener('change', () => refreshGmModels(false));

  // Interruttore demo: scrive sul server via demo-toggle.php (serve il token)
  $('#s-demo-enable').addEventListener('change', async (e) => {
    const on = e.target.checked;
    const info = $('#s-demo-info');
    let tok = localStorage.getItem('ci_admin_token') || '';
    if (!tok) tok = window.prompt('Token di sincronizzazione (cron_token del server):') || '';
    if (!tok) { e.target.checked = !on; return; }
    info.textContent = '⏳ Salvo sul server…';
    try {
      const r = await fetch(`scripts/demo-toggle.php?token=${encodeURIComponent(tok)}&state=${on ? 'on' : 'off'}`, { cache: 'no-store' });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      localStorage.setItem('ci_admin_token', tok);
      e.target.checked = !!j.demo;
      info.textContent = j.demo
        ? '✓ Demo pubblica ATTIVA: aggiungendo ?demo=1 all\'URL si entra senza login.'
        : '✓ Demo pubblica disattivata: ?demo=1 non ha più effetto.';
    } catch (err) {
      e.target.checked = !on;
      localStorage.removeItem('ci_admin_token');
      info.textContent = `✗ Errore: ${err.message ?? err} — controlla il token e che scripts/demo-toggle.php sia sul server.`;
    }
  });

  $('#btn-test-ai').addEventListener('click', async () => {
    const s = formSettings();
    if (!AI.activeKey(s)) { status.textContent = '⚠ Inserisci prima la chiave API.'; return; }
    status.textContent = '⏳ Chiamata di prova in corso…';
    try {
      const titolo = await AI.testConnection(s);
      status.textContent = `✓ Funziona! Esempio: «${titolo}»`;
    } catch (err) {
      status.textContent = `✗ Errore: ${err.message ?? err}`;
    }
  });

  $('#btn-clear-cache').addEventListener('click', () => {
    AI.clearCache();
    refreshCacheInfo();
    status.textContent = '✓ Cache svuotata.';
  });
}

// ---------------------------------------------------------------------------
// Colonne dei risultati (1/2/3) + sidebar filtri collassabile
// ---------------------------------------------------------------------------

const viewState = {
  cols: Math.min(3, Math.max(1, parseInt(localStorage.getItem('ci_cols'), 10) || 1)),
  sideCollapsed: false,
};
viewState.sideCollapsed = viewState.cols === 3;

function applyCols() {
  // con 3 colonne la sidebar si riduce a barra; se la si espande si scende a 2
  const eff = viewState.cols === 3 && !viewState.sideCollapsed ? 2 : viewState.cols;
  const rl = $('#results-list');
  rl.classList.remove('cols-1', 'cols-2', 'cols-3');
  rl.classList.add(`cols-${eff}`);
  const rail = viewState.cols === 3 && viewState.sideCollapsed;
  document.querySelector('.list-layout').classList.toggle('is-rail', rail);
  $('#filters').classList.toggle('is-rail', rail);
  $('#btn-side-toggle').hidden = viewState.cols !== 3 || rail;
  for (const btn of document.querySelectorAll('#cols-switch button')) {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.cols) === viewState.cols));
  }
  localStorage.setItem('ci_cols', viewState.cols);
}

function bindCols() {
  $('#cols-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cols]');
    if (!btn) return;
    viewState.cols = Number(btn.dataset.cols);
    viewState.sideCollapsed = viewState.cols === 3;
    applyCols();
  });
  // « comprime (3 colonne), la barra compressa espande (2 colonne)
  $('#btn-side-toggle').addEventListener('click', () => { viewState.sideCollapsed = true; applyCols(); });
  $('#btn-side-expand').addEventListener('click', () => { viewState.sideCollapsed = false; applyCols(); });
  applyCols();
}

// ---------------------------------------------------------------------------
// Temi colore (5 schemi, scelta per browser) — disponibile a tutti gli utenti
// ---------------------------------------------------------------------------

function bindTheme() {
  const menu = $('#theme-menu');
  const current = () => localStorage.getItem('ci_theme') || 'rosso';
  const mark = () => {
    for (const b of menu.querySelectorAll('button')) {
      b.classList.toggle('is-active', b.dataset.theme === current());
    }
  };
  $('#btn-theme').addEventListener('click', (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    if (!menu.hidden) mark();
  });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-theme]');
    if (!b) return;
    const t = b.dataset.theme;
    if (t === 'rosso') {
      delete document.documentElement.dataset.theme;
      localStorage.removeItem('ci_theme');
    } else {
      document.documentElement.dataset.theme = t;
      localStorage.setItem('ci_theme', t);
    }
    mark();
    menu.hidden = true;
  });
  document.addEventListener('click', () => { menu.hidden = true; });
}

// ---------------------------------------------------------------------------
// Indicatori stato API nell'header (con saldo DeepSeek quando disponibile)
// ---------------------------------------------------------------------------

async function updateApiIndicators() {
  const s = AI.loadSettings();
  const ds = $('#api-ds');
  const gm = $('#api-gm');
  if (window.CI_DEMO) {
    for (const chip of [ds, gm]) {
      chip.classList.remove('is-ok', 'is-err', 'is-checking');
      chip.title = 'Demo: AI non attiva — servono chiavi API proprie (installazione self-hosted)';
    }
    $('#api-ds-extra').textContent = 'demo';
    $('#api-gm-extra').textContent = 'demo';
    return;
  }
  // semplificazione server-side attiva = le chiavi locali non servono
  const serverAi = state.data?.bandi.some((b) => b.tAI) ?? false;

  // Gemini: verde se la chiave è salvata in questo browser
  gm.classList.remove('is-ok', 'is-err', 'is-checking');
  if (s.gmKey) {
    gm.classList.add('is-ok');
    $('#api-gm-extra').textContent = '';
    gm.title = `Gemini collegato · modello ${s.gmModel}`;
  } else if (serverAi) {
    gm.classList.add('is-ok');
    $('#api-gm-extra').textContent = 'server';
    gm.title = 'Semplificazione AI attiva sul server: nessuna chiave necessaria in questo browser';
  } else {
    gm.title = 'Gemini: nessuna chiave in questo browser';
  }

  // DeepSeek: verde + saldo reale via /user/balance
  ds.classList.remove('is-ok', 'is-err', 'is-checking');
  $('#api-ds-extra').textContent = '';
  if (!s.dsKey) {
    if (serverAi) {
      ds.classList.add('is-ok');
      $('#api-ds-extra').textContent = 'server';
      ds.title = 'Semplificazione AI attiva sul server: nessuna chiave necessaria in questo browser';
    } else {
      ds.title = 'DeepSeek: nessuna chiave in questo browser';
    }
    return;
  }
  ds.classList.add('is-checking');
  try {
    const bal = await AI.deepseekBalance(s.dsKey);
    ds.classList.remove('is-checking');
    ds.classList.add('is-ok');
    if (bal?.totale != null) {
      $('#api-ds-extra').textContent = `${bal.valuta === 'USD' ? '$' : ''}${bal.totale}`;
      ds.title = `DeepSeek collegato · credito ${bal.totale} ${bal.valuta}`;
    }
  } catch (err) {
    ds.classList.remove('is-checking');
    ds.classList.add('is-err');
    ds.title = `DeepSeek: chiave non valida o non raggiungibile (${err.message ?? err})`;
  }
}

function bindApiIndicators() {
  const openIfAdmin = () => {
    if (window.CI_DEMO) { openDemoModal(); return; }
    if (isAdmin()) openSettingsPanel?.(true);
  };
  $('#api-ds').addEventListener('click', openIfAdmin);
  $('#api-gm').addEventListener('click', openIfAdmin);
  updateApiIndicators();
}

// ---------------------------------------------------------------------------
// Infinite scroll + torna in cima
// ---------------------------------------------------------------------------

// Lazy load subordinato all'AI: la pagina successiva si carica da sola solo
// quando le card correnti sono state analizzate (coda AI vuota). Il pulsante
// "Carica altri bandi" resta sempre utilizzabile a mano.
function maybeLoadMore() {
  const more = $('#btn-more');
  if (more.hidden) return;
  if (AI.pendingCount() > 0) return; // aspetta la fine dell'analisi in corso
  const r = document.querySelector('#scroll-sentinel').getBoundingClientRect();
  if (r.top < window.innerHeight + 400) more.click();
}

window.addEventListener('scroll', () => {
  $('#btn-top').hidden = window.scrollY < 700;
  maybeLoadMore();
}, { passive: true });
document.querySelector('#btn-top').addEventListener('click', () =>
  window.scrollTo({ top: 0, behavior: 'smooth' }));

init();
