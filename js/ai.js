/* Semplificazione AI delle card (DeepSeek / Gemini) con cache locale.
 *
 * - Le chiavi API restano nel localStorage del browser e le chiamate partono
 *   direttamente dal client verso il provider (nessun server intermedio).
 * - Ogni bando semplificato viene salvato in cache per id: alle visite
 *   successive non si spende più alcun token.
 * - La semplificazione è lazy: parte solo per le card visibili a schermo,
 *   in batch da 8 bandi per richiesta.
 */

const SETTINGS_KEY = 'ci_settings_v1';
const CACHE_KEY = 'ci_ai_cache_v1';
const BATCH_SIZE = 8;
const BATCH_DELAY = 400;          // ms di attesa per accumulare card visibili
const BATCH_GAP = 1200;           // pausa tra un batch e il successivo (limiti/minuto free tier)
const RETRY_MS_DEFAULT = 45_000;  // riprova automatica dei batch falliti
const CACHE_MAX_BYTES = 4_500_000; // margine sotto il limite localStorage

export const DEFAULTS = {
  provider: 'deepseek',
  auto: true,
  prefetch: 15, // card pre-semplificate oltre il viewport (anticipo scroll)
  slowMs: 8000, // attesa massima Gemini prima di passare alla riserva DeepSeek
  dsKey: '',
  dsModel: 'deepseek-v4-flash',
  gmKey: '',
  gmModel: 'gemini-3.1-flash-lite',
};

export const DEEPSEEK_MODELS = ['deepseek-v4-flash', 'deepseek-v4-pro'];

// Lista statica di riserva, usata finché non arriva quella vera da Google
const GEMINI_STATIC = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-pro'];
const GM_MODELS_KEY = 'ci_gm_models_v1';
const GM_MODELS_TTL = 24 * 3600 * 1000; // riaggiorna dai server Google ogni 24h

// ---------------------------------------------------------------------------
// Impostazioni
// ---------------------------------------------------------------------------

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch { return { ...DEFAULTS }; }
}

export function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export function activeKey(s = loadSettings()) {
  return s.provider === 'gemini' ? s.gmKey : s.dsKey;
}

export function isConfigured(s = loadSettings()) {
  return Boolean(activeKey(s));
}

// Fallback di sessione Gemini → DeepSeek: si attiva se Gemini fallisce su
// tutti i modelli o non risponde entro GEMINI_SLOW_MS. Si azzera al reload,
// così alla sessione successiva si riprova col provider gratuito.
let providerFallback = false;

export function activeProviderInfo(s = loadSettings()) {
  if (s.provider === 'gemini' && providerFallback && s.dsKey) {
    return { provider: 'deepseek', model: s.dsModel || DEFAULTS.dsModel, fallback: true };
  }
  return s.provider === 'gemini'
    ? { provider: 'gemini', model: s.gmModel || DEFAULTS.gmModel, fallback: false }
    : { provider: 'deepseek', model: s.dsModel || DEFAULTS.dsModel, fallback: false };
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

let cache = {};
try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch { cache = {}; }

let saveTimer = null;
function persistCache() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    let json = JSON.stringify(cache);
    // Se sfora il limite, elimina le voci più vecchie
    while (json.length > CACHE_MAX_BYTES) {
      const oldest = Object.entries(cache).sort((a, b) => (a[1].ts ?? 0) - (b[1].ts ?? 0)).slice(0, 200);
      for (const [id] of oldest) delete cache[id];
      json = JSON.stringify(cache);
    }
    try { localStorage.setItem(CACHE_KEY, json); } catch { /* quota piena: pazienza */ }
  }, 800);
}

export function getCached(id) { return cache[id] ?? null; }
export function cacheSize() { return Object.keys(cache).length; }
export function clearCache() { cache = {}; localStorage.removeItem(CACHE_KEY); }

// ---------------------------------------------------------------------------
// Chiamate ai provider
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Elenco modelli Gemini: autopopolato dai server Google (ListModels)
// ---------------------------------------------------------------------------

function sortGeminiModels(models) {
  // Prima i più economici (lite, poi flash, poi il resto); a parità di fascia
  // le versioni più recenti in cima.
  const tier = (m) => (m.includes('lite') ? 0 : m.includes('flash') ? 1 : 2);
  const ver = (m) => parseFloat((m.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]) || 0;
  return [...models].sort((a, b) => tier(a) - tier(b) || ver(b) - ver(a) || a.localeCompare(b));
}

export function geminiModelList() {
  try {
    const c = JSON.parse(localStorage.getItem(GM_MODELS_KEY) || 'null');
    if (c?.models?.length) return c.models;
  } catch { /* lista corrotta: si usa quella statica */ }
  return GEMINI_STATIC;
}

export async function refreshGeminiModels(key, force = false) {
  try {
    const c = JSON.parse(localStorage.getItem(GM_MODELS_KEY) || 'null');
    if (!force && c?.models?.length && Date.now() - c.ts < GM_MODELS_TTL) return c.models;
  } catch { /* riscarica */ }
  const models = [];
  let pageToken = '';
  for (let i = 0; i < 3; i++) { // max 3 pagine di elenco
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, {
      headers: { 'x-goog-api-key': key },
    });
    if (!res.ok) throw new Error(`ListModels HTTP ${res.status}`);
    const data = await res.json();
    for (const m of data.models ?? []) {
      const slug = (m.name ?? '').replace(/^models\//, '');
      if (slug.startsWith('gemini') && (m.supportedGenerationMethods ?? []).includes('generateContent')) {
        models.push(slug);
      }
    }
    pageToken = data.nextPageToken ?? '';
    if (!pageToken) break;
  }
  if (!models.length) throw new Error('Nessun modello generateContent trovato');
  const sorted = sortGeminiModels([...new Set(models)]);
  localStorage.setItem(GM_MODELS_KEY, JSON.stringify({ ts: Date.now(), models: sorted }));
  return sorted;
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `Semplifichi bandi di concorso pubblici italiani per renderli comprensibili a chiunque. Rispondi SOLO con JSON valido, nessun testo extra.`;

function buildUserPrompt(items) {
  return `Per ogni bando dell'elenco restituisci un oggetto JSON. Formato di risposta: {"bandi":[{"id":"...","titolo":"...","sintesi":"..."}]}

Regole:
- "titolo": massimo 80 caratteri, linguaggio semplice e diretto. Indica ruolo e numero di posti. Niente sigle burocratiche, niente maiuscolo urlato.
- "sintesi": massimo 180 caratteri. Solo informazioni presenti nei dati: tipo di selezione, contratto/durata, requisiti chiave, ente. Non inventare MAI nulla.
- Mantieni l'id identico.

Bandi:
${JSON.stringify(items)}`;
}

// Parser tollerante: i modelli a volte avvolgono il JSON in ```json ... ```
// o lo troncano se finiscono i token di output.
function parseAiJson(text) {
  if (!text || !text.trim()) throw new Error('risposta vuota dal modello');
  let t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch { /* tenta il recupero */ }
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { return JSON.parse(t.slice(a, b + 1)); } catch { /* irrecuperabile */ }
  }
  throw new Error('risposta del modello troncata o non valida');
}

async function callDeepSeek(s, items) {
  const res = await fetchT('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${s.dsKey}` },
    body: JSON.stringify({
      model: s.dsModel || DEFAULTS.dsModel,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt(items) },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
      // I modelli v4 ragionano SEMPRE (non disattivabile, minimo 'low') e i
      // token di ragionamento erodono max_tokens: un batch da 8 consuma ~5k
      // totali, quindi con un tetto basso il content esce vuoto.
      reasoning_effort: 'low',
      max_tokens: 8000,
    }),
  });
  if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
  const data = await res.json();
  return parseAiJson(data.choices?.[0]?.message?.content ?? '');
}

// fetch con timeout: se il provider non risponde entro TIMEOUT_MS la
// richiesta viene abortita e la card torna al testo naturale.
const TIMEOUT_MS = 30_000;
async function fetchT(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), TIMEOUT_MS);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Errori che giustificano il passaggio automatico a un altro modello:
// 429 = quota/free tier esaurita, 404 = modello ritirato, 503 = sovraccarico
const SWITCHABLE = new Set([429, 404, 503]);

async function callGemini(s, items) {
  const preferred = s.gmModel || DEFAULTS.gmModel;
  const candidates = [preferred, ...geminiModelList().filter((m) => m !== preferred)].slice(0, 5);
  let lastErr = null;
  for (const model of candidates) {
    const res = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.gmKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: buildUserPrompt(items) }] }],
        // budget alto: nei modelli "pensanti" (2.5/3.x) i token di ragionamento
        // si sommano all'output — con un tetto basso il JSON esce troncato
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 8192 },
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const cand = data.candidates?.[0];
      const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('');
      if (!text.trim()) {
        // niente testo: risposta bloccata o budget esaurito — prova un altro modello
        lastErr = new Error(`Gemini ${model}: risposta senza testo (finishReason: ${cand?.finishReason ?? 'sconosciuto'})`);
        console.warn('[AI]', lastErr.message);
        continue;
      }
      if (model !== preferred) {
        // il fallback ha funzionato: diventa il modello attivo
        const cur = loadSettings();
        cur.gmModel = model;
        saveSettings(cur);
        listeners.onModelSwitch?.(preferred, model);
      }
      return parseAiJson(text);
    }
    lastErr = new Error(`Gemini ${model} HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
    if (!SWITCHABLE.has(res.status)) throw lastErr;
    console.warn(`[AI] ${model} non disponibile (HTTP ${res.status}), provo il prossimo modello…`);
  }
  throw lastErr;
}

function withDeadline(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      const e = new Error(`nessuna risposta entro ${ms / 1000}s`);
      e.isSlow = true;
      reject(e);
    }, ms);
    // la promise orfana non deve generare unhandled rejection
    promise.then((v) => { clearTimeout(t); resolve(v); },
                 (e) => { clearTimeout(t); reject(e); });
  });
}

async function simplifyBatch(bandi) {
  const s = loadSettings();
  const items = bandi.map((b) => ({
    id: b.id,
    titolo: (b.titolo ?? '').slice(0, 420),
    figura: b.figura ?? undefined,
    ente: b.ente ?? undefined,
    posti: b.posti ?? undefined,
    tipo: b.tipoProcedura ?? undefined,
  }));

  let out;
  const eff = activeProviderInfo(s);
  if (eff.provider === 'gemini') {
    // soglia di lentezza configurabile dal pannello admin (minimo 2s)
    const slowMs = Math.max(2000, Number(s.slowMs ?? DEFAULTS.slowMs) || DEFAULTS.slowMs);
    try {
      const attempt = callGemini(s, items);
      attempt.catch(() => {}); // se scatta la deadline, l'esito tardivo va ignorato
      out = await withDeadline(attempt, slowMs);
    } catch (err) {
      if (!s.dsKey) throw err; // nessuna riserva disponibile
      providerFallback = true;
      listeners.onProviderFallback?.(err.isSlow ? 'lento' : 'errore', err);
      out = await callDeepSeek(s, items);
    }
  } else {
    // provider DeepSeek scelto, oppure fallback di sessione già attivo
    out = await callDeepSeek(s, items);
  }
  const list = Array.isArray(out) ? out : (out.bandi ?? []);
  const results = [];
  for (const r of list) {
    if (!r?.id || !r?.titolo) continue;
    const entry = { t: String(r.titolo).trim(), s: String(r.sintesi ?? '').trim(), ts: Date.now() };
    cache[r.id] = entry;
    results.push({ id: r.id, ...entry });
  }
  persistCache();
  return results;
}

// ---------------------------------------------------------------------------
// Coda lazy: semplifica solo ciò che entra nel viewport
// ---------------------------------------------------------------------------

const queue = new Map();      // id -> bando
const inFlight = new Set();
const priority = new Set();   // richieste esplicite (bacchetta): scavalcano la coda
const retried = new Map();    // id -> tentativi di retry automatico
let flushTimer = null;
let busy = false;
let errorNotified = false;

// Card in lavorazione o in attesa: usato per subordinare il lazy load
export function pendingCount() { return queue.size + inFlight.size; }

// Dopo un fallimento i bandi vengono ritentati una volta in automatico,
// così l'utente non deve premere la bacchetta a mano
function scheduleRetry(bandi) {
  const eligible = bandi.filter((b) => (retried.get(b.id) ?? 0) < 1 && !cache[b.id]);
  if (!eligible.length) return;
  for (const b of eligible) retried.set(b.id, (retried.get(b.id) ?? 0) + 1);
  const ms = Math.max(2000, Number(loadSettings().retryMs ?? RETRY_MS_DEFAULT));
  setTimeout(() => { for (const b of eligible) requestSimplify(b); }, ms);
}
let listeners = { onResult: null, onError: null, onModelSwitch: null, onBusy: null, onQueued: null, onSettled: null, onProviderFallback: null };

export function onSimplified(fn) { listeners.onResult = fn; }
export function onAiError(fn) { listeners.onError = fn; }
export function onModelSwitch(fn) { listeners.onModelSwitch = fn; }
export function onBusy(fn) { listeners.onBusy = fn; }
export function onProviderFallback(fn) { listeners.onProviderFallback = fn; }
export function onQueued(fn) { listeners.onQueued = fn; }     // card in attesa: mostra spinner
export function onSettled(fn) { listeners.onSettled = fn; }   // card conclusa (ok o no): togli spinner

export function requestSimplify(bando, force = false) {
  // force = richiesta esplicita dell'utente (bacchetta): ignora l'automatismo
  if (!isConfigured() || (!force && !loadSettings().auto)) return false;
  if (cache[bando.id]) return false;
  if (force) priority.add(bando.id); // anche se già in coda: verrà servita per prima
  if (inFlight.has(bando.id) || queue.has(bando.id)) {
    if (force) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 0); }
    return false;
  }
  queue.set(bando.id, bando);
  listeners.onQueued?.(bando.id);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, force ? 0 : BATCH_DELAY);
  return true;
}

async function flush() {
  if (busy || queue.size === 0) return;
  busy = true;
  listeners.onBusy?.(true);
  // Le richieste esplicite (bacchetta) passano davanti: se presenti, il batch
  // contiene SOLO quelle, così la risposta arriva il prima possibile
  const prio = [...queue.values()].filter((b) => priority.has(b.id));
  const batch = (prio.length ? prio : [...queue.values()]).slice(0, BATCH_SIZE);
  for (const b of batch) { queue.delete(b.id); inFlight.add(b.id); priority.delete(b.id); }
  try {
    const results = await simplifyBatch(batch);
    errorNotified = false;
    for (const r of results) listeners.onResult?.(r);
  } catch (err) {
    console.warn('[AI] semplificazione fallita:', err);
    const failed = [...batch, ...queue.values()];
    // spegne gli spinner anche sulle card ancora in coda
    listeners.onSettled?.([...queue.keys()]);
    queue.clear(); // evita loop di richieste fallite
    scheduleRetry(failed);
    if (!errorNotified) { errorNotified = true; listeners.onError?.(err); }
  } finally {
    for (const b of batch) inFlight.delete(b.id);
    // conclusa (con o senza risultato): via lo spinner dalle card del batch
    listeners.onSettled?.(batch.map((b) => b.id));
    busy = false;
    listeners.onBusy?.(false);
    // pausa tra i batch per i limiti al minuto; le richieste prioritarie
    // in attesa ripartono quasi subito
    if (queue.size) {
      clearTimeout(flushTimer);
      const hasPrio = [...queue.keys()].some((id) => priority.has(id));
      flushTimer = setTimeout(flush, hasPrio ? 100 : BATCH_GAP);
    }
  }
}

// Lazy loading: quando una card entra nel viewport, accoda il suo bando.
// Niente IntersectionObserver: un rect-check esplicito su caricamento e
// scroll funziona in ogni ambiente ed è economico (poche decine di card).
const pending = new Set();
let getBando = null;
let scrollBound = false;
let scanTimer = null;

function scanVisible() {
  if (!pending.size || !isConfigured() || !loadSettings().auto) return;
  const limit = (window.innerHeight || 800) + 300;
  const enqueue = (card) => {
    pending.delete(card);
    const b = getBando?.(card.dataset.id);
    // i bandi già semplificati dal server (tAI) non consumano token client
    if (b && !b.tAI) requestSimplify(b);
  };
  const below = [];
  for (const card of [...pending]) {
    if (!card.isConnected) { pending.delete(card); continue; }
    const r = card.getBoundingClientRect();
    if (r.bottom > -300 && r.top < limit) enqueue(card);
    else if (r.top >= limit) below.push(card); // in ordine DOM = di scroll
  }
  // Prefetch: anticipa le prossime card sotto il viewport, così scorrendo
  // le si trova già semplificate (numero impostabile dall'admin)
  const n = Math.max(0, Math.min(60, Number(loadSettings().prefetch ?? DEFAULTS.prefetch) || 0));
  below.slice(0, n).forEach(enqueue);
}

function scheduleScan() {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(scanVisible, 250);
}

export function observeCards(container, bandoById) {
  getBando = bandoById;
  pending.clear();
  for (const card of container.querySelectorAll('.card[data-id]')) {
    const b = bandoById(card.dataset.id);
    // esclude card già semplificate (cache locale o server-side tAI)
    if (!cache[card.dataset.id] && !(b && b.tAI)) pending.add(card);
  }
  if (!scrollBound) {
    scrollBound = true;
    window.addEventListener('scroll', scheduleScan, { passive: true });
    window.addEventListener('resize', scheduleScan, { passive: true });
  }
  scanVisible();
}

// ---------------------------------------------------------------------------
// Test di collegamento (usato dal pannello impostazioni)
// ---------------------------------------------------------------------------

// Misura la velocità reale di Gemini con N chiamate tipo-batch (3 bandi finti,
// contenuto variato per evitare cache). Ritorna i tempi in millisecondi.
export async function measureGemini(s, runs = 3) {
  const times = [];
  for (let i = 0; i < runs; i++) {
    const items = Array.from({ length: 3 }, (_, j) => ({
      id: `speedtest-${i}-${j}`,
      titolo: `CONCORSO PUBBLICO N. ${i * 3 + j} PER ESAMI PER LA COPERTURA DI ${j + 1} POSTI DI ISTRUTTORE AMMINISTRATIVO PRESSO IL COMUNE DI PROVA ${i}-${j}`,
      figura: 'Istruttore Amministrativo',
      ente: `Comune di Prova ${i}-${j}`,
      posti: j + 1,
    }));
    const t0 = performance.now();
    await callGemini(s, items);
    times.push(Math.round(performance.now() - t0));
  }
  return times;
}

// Saldo DeepSeek (endpoint di sola lettura /user/balance), cache 10 minuti
let _dsBalance = { at: 0, value: null };
export async function deepseekBalance(key) {
  if (!key) return null;
  if (Date.now() - _dsBalance.at < 600_000) return _dsBalance.value;
  const res = await fetchT('https://api.deepseek.com/user/balance', {
    headers: { 'Authorization': `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json();
  const info = (d.balance_infos ?? [])[0];
  _dsBalance = {
    at: Date.now(),
    value: info ? { totale: info.total_balance, valuta: info.currency, disponibile: d.is_available } : null,
  };
  return _dsBalance.value;
}

export async function testConnection(s) {
  const fake = [{ id: 'test', titolo: 'CONCORSO PUBBLICO, PER ESAMI, PER LA COPERTURA DI N. 2 POSTI DI ISTRUTTORE AMMINISTRATIVO', ente: 'Comune di Prova', posti: 2 }];
  const out = s.provider === 'gemini' ? await callGemini(s, fake) : await callDeepSeek(s, fake);
  const list = Array.isArray(out) ? out : (out.bandi ?? []);
  if (!list[0]?.titolo) throw new Error('Risposta senza titolo');
  delete cache.test;
  return list[0].titolo;
}
