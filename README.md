# Concorsi Italia — portale bridge dei concorsi pubblici

**🔗 Demo pubblica: <https://davidebr90.github.io/concorsi-bridge/>**

I concorsi pubblici italiani vivono su inPA, ma consultarli è faticoso: titoli
burocratici chilometrici, requisiti sepolti nei PDF, nessuna vista geografica.
**Concorsi Italia** è un livello di lettura sopra i dati pubblici di inPA:
una mappa d'Italia cliccabile (regioni → province), ~1.800 bandi aperti in
ordine di scadenza, filtri per titolo di studio, località, prove e requisiti,
card riscritte in linguaggio semplice dall'AI. Ogni card termina con
«Vai al bando ›» verso il bando ufficiale: il portale accompagna, la domanda
si fa sempre sul canale ufficiale.

Portale statico + un solo script PHP per il cron: gira su qualsiasi hosting
condiviso, senza database. Finalità e principi in
[documentation/manifesto.md](documentation/manifesto.md); documentazione
completa in [documentation/](documentation/README.md).

## Esempi d'uso (URL reali)

Ogni ricerca vive nell'URL: si salva, si condivide, si riapre identica.

| Cosa cerchi | URL |
|---|---|
| Tutti i bandi della Puglia | [`#/regione/puglia`](https://davidebr90.github.io/concorsi-bridge/#/regione/puglia) |
| Solo provincia di Brindisi | [`#/regione/puglia/BR`](https://davidebr90.github.io/concorsi-bridge/#/regione/puglia/BR) |
| Diplomati, Lombardia, scadenza 30 giorni | [`#/regione/lombardia?titoli=diploma&scad=30`](https://davidebr90.github.io/concorsi-bridge/#/regione/lombardia?titoli=diploma&scad=30) |
| «Infermiere» in tutta Italia, più posti prima | [`#/italia?q=infermiere&ord=posti`](https://davidebr90.github.io/concorsi-bridge/#/italia?q=infermiere&ord=posti) |
| Senza prova scritta, zona Parma | [`#/regione/emilia-romagna?prova=S%3Ano-scritta&luogo=parma`](https://davidebr90.github.io/concorsi-bridge/#/regione/emilia-romagna?prova=S%3Ano-scritta&luogo=parma) |

Tutti i parametri e altri scenari: [documentation/casi-duso.md](documentation/casi-duso.md).

## Struttura

```
concorsi-bridge/
├── index.html                # SPA: login, mappa, zoom province, lista bandi
├── css/style.css             # stile inPA-like, 5 temi colore, mobile first
├── js/app.js                 # routing, mappe, filtri⇄URL, rendering
├── js/ai.js                  # semplificazione AI client (batch, cache, fallback)
├── js/auth.js                # accesso, ruoli, temi, modalità demo
├── assets/italy-map.js       # geometrie regioni (svg-maps, CC-BY-4.0)
├── assets/italy-province.js  # geometrie province (openpolis, CC-BY-4.0)
├── data/bandi.json           # dataset generato dal sync
├── documentation/            # manifesto, architettura, guide, casi d'uso
└── scripts/
    ├── sync.php              # sincronizzazione per cron (hosting condiviso)
    ├── sync.mjs              # stessa sincronizzazione in Node (sviluppo)
    ├── build-province-map.mjs# genera le geometrie province dal GeoJSON
    ├── demo-toggle.php       # interruttore server della modalità demo
    └── config.sample.php     # modello di configurazione (chiavi, token)
```

## Aggiornare i dati

```bash
node scripts/sync.mjs
```

Scarica tutte le pagine di `portale.inpa.gov.it/concorsi-smart/api/concorso-public-area/search-better`
(status OPEN), normalizza i campi e rigenera `data/bandi.json`. Da schedulare
(cron sul VPS o GitHub Actions) per tenere il portale aggiornato.

## Come vengono ricavati i requisiti

Le descrizioni inPA raramente dichiarano il titolo di studio (sta nel PDF del
bando), quindi la classificazione è a due livelli:

1. **Esplicita** — regex sul testo del bando (laurea magistrale/triennale,
   diploma, scuola dell'obbligo, dottorato, patente, lingue, albo,
   abilitazione, esperienza, informatica, riserve).
2. **Stimata** — se il testo non dice nulla, si deduce dall'inquadramento
   della figura ricercata (es. Dirigente/Funzionario → laurea, Istruttore →
   diploma, Operatore/OSS → scuola dell'obbligo, professioni sanitarie →
   laurea triennale). Le stime sono marcate `titoloStimato: true` e mostrate
   con «(stima)» nella card.

## Filtri disponibili

Ricerca testuale (titolo/ente/figura), titolo di studio (multi), altri
requisiti (patente, inglese, altre lingue, informatica, esperienza, albo,
abilitazione, specializzazione), tipo di procedura (Concorso, Mobilità,
Professionisti…), modalità di selezione (esami, titoli, colloquio…), scadenza
entro N giorni, numero minimo di posti, ordinamento (scadenza / recenti /
posti).

## Semplificazione AI server-side (consigliata: chiavi al sicuro)

`sync.php` può semplificare i bandi **direttamente sul server** durante il
cron: copia `scripts/config.sample.php` con le tue chiavi (e il `cron_token`)
come `concorsi-config.php` **dentro la cartella del portale**
(`.../public_html/concorsi-bridge/concorsi-config.php` — vedi le istruzioni
nel file). Al sync successivo ogni bando riceve i campi `tAI`/`sAI`
in `bandi.json` e i visitatori vedono le card già semplificate **senza che
nessuna chiave esista nel browser**. La cache `data/ai-cache.json` fa pagare
ogni bando una volta sola nella vita; provider: Gemini (gratis, con catena di
modelli) e DeepSeek come riserva. Limiti configurabili: `ai_batch`,
`ai_sleep_ms` (tenerlo ≥1500 col free tier), `ai_max_calls` per corsa.

## Semplificazione AI lato client (opzionale)

Dal pulsante ⚙ nell'header si aprono le impostazioni: inserendo una chiave API
**DeepSeek** (default `deepseek-v4-flash`) o **Gemini** (default
`gemini-3.1-flash-lite`), titoli e descrizioni delle card vengono riscritti in
linguaggio semplice, con sintesi di massimo 180 caratteri e toggle per rivedere
il testo originale. Lo stato è sempre visibile nel chip accanto ai risultati
("AI attiva · modello" / "AI spenta"), cliccabile per aprire le impostazioni.

I modelli Gemini si scelgono da un menu a tendina **autopopolato dai server
Google** (endpoint ListModels, cache locale 24h, ordinati lite → flash → pro,
versioni recenti prima). Se un modello risponde 429/404/503 (quota free tier
esaurita, modello ritirato, sovraccarico) il sistema **passa da solo al
successivo in lista**, salva la scelta e lo segnala con un banner informativo.

- **Lazy**: si semplificano solo le card visibili a schermo (rect-check su
  scroll), in batch da 8 bandi per richiesta.
- **Cache**: ogni risultato è salvato in `localStorage` per id bando — le card
  già semplificate non consumano mai più token, anche dopo un reload. Contatore
  e svuotamento cache dal pannello impostazioni.
- Le chiavi restano solo nel browser; le chiamate partono dal client
  direttamente verso `api.deepseek.com` / `generativelanguage.googleapis.com`
  (entrambi consentono CORS). In caso di errore (chiave sbagliata, credito
  esaurito) compare un banner e la coda si ferma senza martellare l'API.

## Deploy su hosting condiviso (niente VPS)

Il sito è statico: **basta caricare via FTP il contenuto della cartella**
(index.html, css/, js/, assets/, data/) dentro `public_html` (o una
sottocartella). Nessuna dipendenza server, nessun Node in produzione.

Per l'aggiornamento automatico dei dati ci sono due strade:

1. **Cron dell'hosting (consigliata)** — carica anche `scripts/sync.php` e
   crea un cron job giornaliero dal pannello dell'hosting:
   `php /home/tuoutente/public_html/scripts/sync.php`
   Lo script riscrive `data/bandi.json` (servono solo PHP ≥ 7.4 e cURL,
   presenti ovunque). Se il PHP locale non ha il bundle CA (capita su
   Windows), mettere `cacert.pem` (da https://curl.se/ca/cacert.pem) nella
   cartella scripts.
2. **Manuale dal PC** — `node scripts/sync.mjs` e ricarichi via FTP il solo
   `data/bandi.json`.

## Login

`js/auth.js` mostra una schermata di accesso (utente/password) prima del
contenuto; la sessione si salva nel browser ("Ricordami") e il pulsante ⏻
nell'header esce. Le credenziali sono verificate come hash SHA-256 salato,
quindi non compaiono in chiaro nel sorgente. **Attenzione**: su un sito
statico questo è un cancello di cortesia — il codice gira nel browser e va
considerato aggirabile. Per una protezione vera su hosting condiviso usare
Basic Auth: creare `.htpasswd` (es. con https://hostingcanada.org/htpasswd-generator/)
e in `.htaccess`:

```apacheconf
AuthType Basic
AuthName "Area riservata"
AuthUserFile /home/tuoutente/.htpasswd
Require valid-user
```

Gli utenti sono definiti nella lista `USERS` di `js/auth.js` con un ruolo:
`user` (solo consultazione) o `admin` (vede anche il pulsante ⚙ e può
impostare le chiavi API client-side; per gli altri il pannello impostazioni è
nascosto e non apribile). Per aggiungere/cambiare un utente: calcolare l'hash
con `node -e "console.log(require('crypto').createHash('sha256').update('utente|password|concorsi-bridge-v1').digest('hex'))"`
(utente in minuscolo) e aggiungere `{ hash: '...', role: 'user'|'admin' }`.

## Modalità demo (GitHub Pages)

Il portale ha una modalità dimostrativa: nessun login, una modale spiega che
le funzioni AI non sono attive nella demo (richiedono chiavi API proprie in
una installazione self-hosted) e i dati sono lo snapshot di `data/bandi.json`.
Bacchetta, chip API e stato AI rimandano alla stessa modale.

Attivazione:
- **su `*.github.io` è automatica** (repo pubblico → Settings → Pages; il
  `.gitignore` tiene fuori config/chiavi/cache, il `bandi.json` di esempio va
  committato);
- **su installazioni self-hosted `?demo=1` è una richiesta** che vale solo se
  l'amministratore ha attivato l'interruttore "Consenti l'accesso demo
  pubblico" nel pannello ⚙ (stato globale salvato sul server in
  `data/portal.json` tramite `scripts/demo-toggle.php`, protetto dal
  `cron_token`; alla prima modifica il pannello chiede il token).

## Cache-busting a ogni deploy

Gli asset sono referenziati con `?v=...` (in `index.html` per CSS/JS e in
`js/app.js` per gli import dei moduli). **A ogni upload in produzione cambia
la versione in entrambi i file** (es. `20260722a` → `20260723a`): i browser
dei visitatori scaricano subito i file nuovi invece di mescolare vecchio e
nuovo dalla cache — era la causa di "regressioni" fantasma tipo badge o
filtri spariti. `bandi.json` è già richiesto con `cache: 'no-cache'`.

## Sviluppo locale

Qualsiasi static server, es.: `python -m http.server 8137 --directory concorsi-bridge`

## Crediti e note

- Dati: [inPA — Portale del reclutamento](https://www.inpa.gov.it). Portale
  indipendente, non affiliato alla PA: verificare sempre il bando ufficiale.
- Mappa: [svg-maps](https://github.com/VictorCazanave/svg-maps) di Victor
  Cazanave, licenza CC-BY-4.0.
