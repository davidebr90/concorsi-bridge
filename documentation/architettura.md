# Architettura

## Panorama

```
┌─────────────────────────────┐        ┌──────────────────────────────┐
│  inPA (portale.inpa.gov.it) │        │  Hosting condiviso           │
│  API pubblica search-better │◄───────│  scripts/sync.php (cron)     │
└─────────────────────────────┘        │   ├─ scarica ~1.800 bandi    │
                                       │   ├─ classifica requisiti    │
┌─────────────────────────────┐        │   ├─ estrae località         │
│  Provider AI (opzionali)    │◄───────│   ├─ mappa province ufficiali│
│  Gemini / DeepSeek          │        │   ├─ semplifica con AI       │
└─────────────────────────────┘        │   └─ scrive data/bandi.json  │
                                       └──────────────┬───────────────┘
                                                      │  file statico
                                       ┌──────────────▼───────────────┐
                                       │  Frontend statico (browser)  │
                                       │  index.html + js/ + css/     │
                                       │  mappa SVG → province →      │
                                       │  lista filtrata → bando ↗    │
                                       └──────────────────────────────┘
```

Nessun database, nessun backend a runtime: il frontend legge un unico
`data/bandi.json` rigenerato dal cron. Tutta l'interattività (mappa, filtri,
ordinamenti, URL) è client-side.

## Componenti

| File | Ruolo |
|---|---|
| `index.html` | struttura SPA: login, mappa, zoom province, lista, pannelli |
| `js/auth.js` | cancello di accesso client-side, ruoli, temi, modalità demo |
| `js/app.js` | routing hash, mappe SVG, filtri⇄URL, rendering card, layout |
| `js/ai.js` | semplificazione AI client (coda, batch, cache, fallback) |
| `css/style.css` | stile completo, 5 temi via CSS custom properties |
| `scripts/sync.php` | sincronizzazione per cron (hosting condiviso) |
| `scripts/sync.mjs` | stessa sincronizzazione in Node (sviluppo locale) |
| `scripts/build-province-map.mjs` | genera le geometrie province da GeoJSON |
| `scripts/demo-toggle.php` | interruttore server della modalità demo |
| `assets/italy-map.js` | geometrie delle 20 regioni (svg-maps, CC-BY) |
| `assets/italy-province.js` | geometrie delle 107 province (openpolis, CC-BY) |
| `data/bandi.json` | dataset generato: bandi normalizzati e arricchiti |

## Flussi chiave

**Navigazione geografica.** Mappa Italia (choropleth con badge conteggi) →
click regione → zoom animato sulla regione suddivisa in province (badge sigla
+ conteggio, sincronizzato con le card nel pannello laterale, hover biunivoco)
→ click provincia → lista filtrata con deep-link `#/regione/<slug>/<SIGLA>`.

**Filtri ⇄ URL.** Ogni modifica ai filtri riscrive l'hash con
`history.replaceState`; l'apertura di un deep-link ricostruisce stato e
controlli. Formato: `#/regione/puglia?titoli=laurea&scad=30&ord=posti`.

**Sincronizzazione.** `sync.php` (protetto da token per l'esecuzione via web,
con UI di avanzamento, lock anti-doppioni e guardia di freschezza) scarica i
bandi aperti, li normalizza, li arricchisce (requisiti, località, province,
prove, eventuale AI) e scrive `bandi.json` due volte: prima della fase AI (i
dati freschi sono subito disponibili) e dopo.

**Semplificazione AI.** Due modalità complementari, dettagliate in
[ai.md](ai.md): server-side nel cron (consigliata: chiavi mai esposte, ogni
bando pagato una volta grazie alla cache) e client-side "bring your own key".

## Scelte tecniche degne di nota

- **Zero dipendenze runtime**: niente framework, niente build step; moduli ES
  nativi con cache-busting manuale via query `?v=`.
- **Geometrie pre-cotte**: le province sono proiettate e semplificate
  (Douglas-Peucker) in fase di build, con i centroidi dei badge precalcolati —
  a runtime nessun calcolo geometrico.
- **Resilienza**: import della geometria province in `try/catch` (se il file
  manca il portale degrada a click-diretto), retry sui batch AI falliti,
  fallback automatico tra modelli e provider.
- **Accessibilità**: mappe navigabili da tastiera con `aria-label`
  informativi, stati disabilitati espliciti, `aria-live` sui contatori.
