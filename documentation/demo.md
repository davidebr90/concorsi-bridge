# Modalità demo

La modalità demo mostra il portale completo **senza login** e con le funzioni
AI disattivate: all'ingresso una modale spiega che la semplificazione AI
richiede chiavi API proprie in una installazione self-hosted e rimanda al
repository. Bacchetta 🪄, chip DS/GM e chip di stato AI riaprono la stessa
modale. I dati sono lo snapshot di `data/bandi.json` presente nel deploy.

## Attivazione

| Contesto | Come si attiva |
|---|---|
| **GitHub Pages** (`*.github.io`) | automatica: il deploy Pages È la demo |
| **Installazione self-hosted** | `?demo=1` nell'URL, **solo se** l'admin ha acceso l'interruttore |

## Interruttore amministratore (self-hosted)

Nel pannello ⚙ la voce «Consenti l'accesso demo pubblico (?demo=1)» è un
interruttore **globale salvato sul server** (`data/portal.json`), scritto
tramite `scripts/demo-toggle.php` e protetto dal `cron_token` (richiesto alla
prima modifica). Con l'interruttore spento, `?demo=1` non ha alcun effetto e
resta il normale login.

Endpoint (per automazioni):

```
scripts/demo-toggle.php?token=IL_TOKEN&state=get   → {"demo":true|false}
scripts/demo-toggle.php?token=IL_TOKEN&state=on
scripts/demo-toggle.php?token=IL_TOKEN&state=off
```

## Pubblicare la demo su GitHub Pages

1. Repo pubblico con `data/bandi.json` committato (è lo snapshot demo).
2. Settings → Pages → Deploy from branch → `main` / root.
3. L'URL `https://<utente>.github.io/<repo>/` entra in demo automaticamente.

Per aggiornare lo snapshot demo: rigenera `bandi.json` in locale
(`node scripts/sync.mjs`) e committa il file aggiornato.
