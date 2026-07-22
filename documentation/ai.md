# Semplificazione AI

I titoli dei bandi sono spesso illeggibili («AVVISO PUBBLICO, PER TITOLI E
COLLOQUIO, FINALIZZATO AL CONFERIMENTO DI N. 1…»). Il portale può riscriverli
in linguaggio semplice: titolo max 80 caratteri + sintesi max 180, con divieto
esplicito di inventare dati e toggle «vedi originale» su ogni card.

Provider supportati: **Gemini** (primario, free tier) e **DeepSeek**
(riserva). Due modalità complementari.

## Modalità server-side (consigliata)

Le chiavi stanno in `concorsi-config.php` sul server, mai esposte. Durante il
cron, `sync.php` semplifica i bandi in batch e scrive `tAI`/`sAI` dentro
`bandi.json`: **tutti i visitatori, da qualsiasi browser, ricevono le card
già semplificate senza che alcuna chiave esista lato client**.

- **Cache** (`data/ai-cache.json`): ogni bando viene semplificato una sola
  volta nella vita; le corse successive pagano solo i bandi nuovi.
  Salvataggio ogni 5 batch: un timeout non perde il lavoro pagato.
- **Catena di modelli Gemini** (configurabile): al primo 429/404/503 si passa
  al successivo; DeepSeek interviene come riserva.
- **Costi**: ordine di grandezza — l'intero dataset (~1.800 bandi) costa
  centesimi con DeepSeek flash; con il free tier Gemini, zero.
- Limiti configurabili: `ai_batch`, `ai_sleep_ms` (≥1500 col free tier),
  `ai_max_calls` per corsa.

## Modalità client-side ("bring your own key")

Dal pannello ⚙ (solo admin) si possono salvare chiavi personali: restano nel
localStorage di quel browser su quel dominio e le chiamate partono dirette
verso i provider (entrambi consentono CORS). Caratteristiche:

- semplificazione lazy delle sole card visibili + prefetch configurabile;
- batch da 8 bandi, pausa tra i batch per i limiti al minuto;
- richieste esplicite (bacchetta 🪄) prioritarie, servite in batch dedicato;
- retry automatico dei batch falliti; parser tollerante (recinti markdown,
  risposte troncate); budget di output alto per i modelli «pensanti»;
- fallback Gemini→DeepSeek se Gemini fallisce o supera la soglia di lentezza
  (configurabile, con misuratore di velocità reale integrato);
- indicatori DS/GM nell'header con stato e credito DeepSeek in tempo reale.

## Sicurezza delle chiavi — modello delle responsabilità

| Dove | Chi può leggerle | Note |
|---|---|---|
| `concorsi-config.php` (server) | solo chi accede al filesystem dell'hosting | mai nel repo (`.gitignore`), mai servito come testo |
| localStorage del browser | solo quel browser su quel dominio | mai inviate al server del portale |
| Codice pubblicato | nessuna chiave presente | qualsiasi chiave embedded in un sito statico sarebbe pubblica: il progetto non lo fa e non va fatto |

Regola pratica: per servire l'AI a tutti i visitatori si usa **solo** la via
server-side. Le chiavi nel browser sono un'opzione personale del gestore.
