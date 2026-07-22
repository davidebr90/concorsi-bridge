# Manifesto del progetto

## Il problema

I concorsi pubblici italiani sono pubblicati su inPA, il portale ufficiale del
reclutamento. La fonte è autorevole e completa, ma per chi cerca lavoro la
consultazione quotidiana è faticosa:

- i titoli dei bandi sono lunghi paragrafi burocratici in maiuscolo
  ("AVVISO PUBBLICO, PER TITOLI E COLLOQUIO, FINALIZZATO AL CONFERIMENTO…");
- requisiti chiave come il titolo di studio sono sepolti nei PDF allegati;
- non esiste una vista geografica immediata ("cosa c'è aperto vicino a me?");
- i filtri disponibili non coprono le domande più comuni di chi cerca
  ("solo bandi per diplomati", "senza prova scritta", "nella mia provincia").

## La risposta

**Concorsi Italia** è un portale *bridge*: un livello di lettura sopra i dati
pubblici di inPA che li rende navigabili come una mappa e filtrabili come un
motore di ricerca, senza mai sostituirsi alla fonte. Ogni card termina con
«Vai al bando ›», che porta al bando ufficiale: il portale accompagna, la
domanda si fa sempre sul canale ufficiale.

## Principi

1. **La fonte resta la fonte.** Nessun dato inventato: quello che non è
   dichiarato nel bando viene o omesso o marcato esplicitamente come stima
   («Laurea (stima)», «prova scritta *dichiarata*»).
2. **Trasparenza sulle inferenze.** Il titolo di studio dedotto
   dall'inquadramento (Funzionario → laurea, Istruttore → diploma…) è una
   euristica utile ma dichiarata: il badge dice "(stima)" e il disclaimer
   invita a verificare sul bando.
3. **Le chiavi API non viaggiano mai.** La semplificazione AI gira sul server
   del gestore (chiavi in un file di configurazione mai esposto) oppure nel
   browser dell'utente con chiavi proprie. In nessun caso una chiave viene
   distribuita ai visitatori.
4. **Ogni ricerca è un link.** Regione, provincia e tutti i filtri vivono
   nell'URL: una ricerca si condivide, si salva nei preferiti, si riapre.
5. **Leggero e ospitabile ovunque.** Frontend statico + uno script PHP per il
   cron: gira su qualsiasi hosting condiviso, senza database né dipendenze.

## Cosa non è

- Non è un servizio ufficiale né affiliato alla Pubblica Amministrazione.
- Non è un sostituto del bando: scadenze e requisiti vanno sempre verificati
  sul documento ufficiale.
- Non è un aggregatore che ripubblica contenuti: mostra metadati e rimanda.
