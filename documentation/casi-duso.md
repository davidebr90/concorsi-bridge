# Casi d'uso con URL di esempio

Ogni ricerca del portale vive nell'URL: gli esempi qui sotto sono link reali
che puoi aprire, salvare nei preferiti o inviare su WhatsApp. Le URL usano la
demo pubblica come base — su una installazione self-hosted basta sostituire il
dominio.

Base demo: `https://davidebr90.github.io/concorsi-bridge/`

## 1. "Cosa c'è aperto nella mia regione?"

Maria vive in Puglia e vuole una panoramica. Apre la mappa, tocca la Puglia e
vede la regione suddivisa in province con il numero di bandi per ciascuna.

> `…/#/regione/puglia` — tutti i bandi pugliesi, in ordine di scadenza

## 2. "Solo la mia provincia"

Vuole restringere a Brindisi: tocca la provincia sulla mappa (o la sua card).
Il filtro località si compila da solo.

> `…/#/regione/puglia/BR` — bandi della provincia di Brindisi

## 3. "Sono diplomato, cosa posso fare in Lombardia entro fine mese?"

Luca ha il diploma e non vuole leggere bandi per laureati. Combina titolo di
studio e scadenza:

> `…/#/regione/lombardia?titoli=diploma&scad=30`

## 4. "Cerco posti da infermiere, dove ce ne sono di più?"

Ricerca testuale su tutta Italia, ordinata per numero di posti:

> `…/#/italia?q=infermiere&ord=posti`

## 5. "Ho la patente C e voglio un concorso con tanti posti"

Requisiti extra + posti minimi su scala nazionale:

> `…/#/italia?req=patente&posti=5`

## 6. "Niente prova scritta, per favore"

Le modalità a colloquio o per soli titoli non prevedono lo scritto per
definizione: il filtro dedicato le raggruppa.

> `…/#/regione/emilia-romagna?prova=S%3Ano-scritta&luogo=parma`

## 7. "Bandi senza sede definita" (smart working, sedi nel bando)

Alcuni bandi non dichiarano una regione: hanno una scelta dedicata, in mappa
e in home.

> `…/#/regione/altre-sedi`

## 8. Condividere una ricerca con un amico

Qualsiasi combinazione di filtri produce un URL stabile: impostala una volta,
copia la barra degli indirizzi, invia. Chi apre il link ritrova esattamente
la stessa vista (filtri compilati, contatore attivo, stesso ordinamento).

## Parametri disponibili nell'URL

| Parametro | Significato | Esempio |
|---|---|---|
| `q` | ricerca testuale (titolo, ente, figura) | `q=istruttore` |
| `luogo` | comune, provincia o pezzo di nome | `luogo=bari` |
| `titoli` | titoli di studio (CSV) | `titoli=diploma,laurea` |
| `req` | requisiti extra (CSV) | `req=patente,inglese` |
| `cat` | tipo di procedura | `cat=Concorso` |
| `prova` | modalità o filtro prove | `prova=S:no-scritta` |
| `scad` | scadenza entro N giorni | `scad=30` |
| `posti` | posti minimi | `posti=5` |
| `ord` | ordinamento (`scadenza`, `recenti`, `posti`) | `ord=posti` |

Percorsi: `#/italia`, `#/regione/<slug>`, `#/regione/<slug>/<SIGLA>`,
`#/regione/altre-sedi`. Il parametro `?demo=1` (se abilitato dall'admin) apre
il portale in modalità dimostrativa senza login.
