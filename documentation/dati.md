# Dati: fonte, arricchimenti e limiti dichiarati

## Fonte

Tutti i bandi provengono dall'API pubblica di ricerca di **inPA — Portale del
reclutamento** (`portale.inpa.gov.it`, endpoint `search-better`, stato OPEN).
Il sync scarica l'elenco completo (~1.800 bandi in ~19 pagine) a ogni corsa:
il dataset è una fotografia, non un archivio storico.

Ogni card rimanda al bando ufficiale: `linkReindirizzamento` dell'ente quando
presente, altrimenti la scheda inPA del bando.

## Campi derivati (e come vengono derivati)

| Campo | Metodo | Affidabilità |
|---|---|---|
| `titoloStudio` | regex sul testo del bando; se assente, **stima** dall'inquadramento della figura (Dirigente/Funzionario → laurea, Istruttore → diploma, Operatore → obbligo, professioni sanitarie → triennale) | esplicito ≈ certo; stimato marcato «(stima)» in card (`titoloStimato`) |
| `requisiti` | regex: patente, inglese, altre lingue, informatica, esperienza, albo, abilitazione, specializzazione, riserve | presenza dichiarata nel testo |
| `luoghi` | sedi extra di inPA + «Comune/Provincia/Città metropolitana di X» da ente e titolo, con pulizia e title-case | alta precisione, copertura ~77% |
| `province` | **filtro nativo inPA** `provinciaCodice`: una query per ciascuna delle 107 sigle; i bandi «Nazionale» sono esclusi (inPA li restituirebbe per ogni provincia) | ufficiale |
| `prove` | regex su scritta/orale/pratica/preselettiva | solo ciò che il bando **dichiara** nel testo (≈16%): le prove complete stanno nei PDF |
| `tAI` / `sAI` | titolo e sintesi semplificati dall'AI server-side | riscrittura vincolata ai soli dati presenti |

## Onestà delle stime

Due limiti sono strutturali e il portale li dichiara invece di nasconderli:

1. **Titolo di studio**: le descrizioni inPA raramente lo riportano (sta nei
   PDF). L'inferenza dall'inquadramento copre ~91% dei bandi ma è una stima:
   il badge la marca e il footer invita a verificare sul bando.
2. **Prove d'esame**: il filtro «Senza prova scritta» è certo per definizione
   (modalità Colloquio/Titoli); «Con prova scritta dichiarata» copre solo i
   bandi che la citano nel testo.

## Filtri disponibili

Ricerca testuale · comune/località con autocompletamento per regione ·
titolo di studio (multi) · requisiti extra (multi) · tipo di procedura ·
modalità di selezione + filtri sulle prove · scadenza entro N giorni · posti
minimi · ordinamento (scadenza / recenti / posti). Tutti serializzati
nell'URL (vedi [casi-duso.md](casi-duso.md)).

## Licenze delle risorse geografiche

- Regioni: [svg-maps](https://github.com/VictorCazanave/svg-maps) di Victor
  Cazanave, CC-BY-4.0.
- Province: [openpolis/geojson-italy](https://github.com/openpolis/geojson-italy),
  CC-BY-4.0, processate da `scripts/build-province-map.mjs` (proiezione
  equirettangolare locale + semplificazione Douglas-Peucker, centroidi badge
  precalcolati).
