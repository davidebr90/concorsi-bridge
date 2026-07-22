# Installazione self-hosted (hosting condiviso)

Requisiti: un hosting qualsiasi con **PHP ≥ 7.4 + cURL** (per il cron) e la
possibilità di servire file statici. Nessun database.

## 1. Caricare i file

Via FTP/file manager, carica il contenuto del repository in una cartella
pubblica, ad esempio `public_html/concorsi-bridge/`:

```
concorsi-bridge/
├── index.html  css/  js/  assets/  data/
└── scripts/   (sync.php, demo-toggle.php, config.sample.php, …)
```

## 2. Creare la configurazione

Copia `scripts/config.sample.php` come **`concorsi-config.php` dentro la
cartella del portale** (accanto a `index.html`) e compila:

```php
<?php
return [
    'gemini_key'   => 'AIza…',        // opzionale: AI gratuita (consigliata)
    'deepseek_key' => 'sk-…',         // opzionale: riserva a pagamento
    'cron_token'   => 'stringa-lunga-casuale',  // obbligatorio per web/cron
];
```

Il file non stampa nulla se aperto via web (pagina bianca = corretto) e non
va mai committato: è già in `.gitignore`.

## 3. Prima sincronizzazione

Apri `https://tuosito.it/concorsi-bridge/scripts/sync.php`, inserisci il
token nella pagina di accesso e avvia: una barra mostra l'avanzamento reale
(download ~1.800 bandi, mappatura delle 107 province, eventuale fase AI).
Al termine `data/bandi.json` è popolato e il portale è operativo.

Note:
- la prima corsa con AI può superare i limiti di tempo del gateway: rilancia
  e riprende da dove era (cache salvata ogni 5 batch);
- protezioni incluse: lock anti-corse-parallele e guardia di freschezza (se i
  dati hanno meno di `sync_min_interval` minuti — default 30 — la corsa viene
  saltata, `?force=1` per scavalcare).

## 4. Cron automatico

Dal pannello dell'hosting, una volta al giorno:

- **CLI** (preferibile): `php /percorso/public_html/concorsi-bridge/scripts/sync.php`
- **Web-cron**: `https://tuosito.it/concorsi-bridge/scripts/sync.php?token=IL_TOKEN&raw=1`

## 5. Utenti e accesso

Gli utenti sono definiti in `js/auth.js` (lista `USERS`): hash SHA-256 di
`utente|password|concorsi-bridge-v1`, ruolo `user` o `admin` (l'admin vede il
pannello ⚙). Per aggiungere un utente:

```bash
node -e "console.log(require('crypto').createHash('sha256').update('utente|password|concorsi-bridge-v1').digest('hex'))"
```

⚠ Il login è un cancello di cortesia client-side: per protezione reale
aggiungi Basic Auth `.htaccess` a livello server.

## 6. Aggiornamenti

A ogni aggiornamento dei file, cambia la versione `?v=…` in `index.html` e in
testa a `js/app.js` (cache-busting): i browser dei visitatori scaricheranno
subito i file nuovi. Non sovrascrivere mai `data/` né `concorsi-config.php`.

## Checklist finale

- [ ] `bandi.json` raggiungibile e recente (`/data/bandi.json`)
- [ ] `concorsi-config.php` → pagina bianca via web
- [ ] sync via web chiede il token; col token mostra la barra
- [ ] la riga «Config in uso: …» del sync conferma le chiavi AI presenti
- [ ] card semplificate per i visitatori (chip «DS/GM ● server»)
- [ ] cron pianificato
