<?php
/**
 * Configurazione AI server-side per sync.php — COPIA questo file, inserisci
 * le chiavi e salvalo come UNO di questi (in ordine di priorità):
 *
 *   1. percorso indicato dalla variabile d'ambiente CONCORSI_CONFIG
 *   2. concorsi-config.php DENTRO la cartella del portale (consigliato):
 *        .../public_html/concorsi-bridge/concorsi-config.php
 *   3. scripts/config.local.php
 *
 * Il file non stampa nulla: anche richiamato via web mostra pagina bianca e
 * non rivela le chiavi (l'hosting deve sempre eseguire il PHP).
 * NON committare mai il file con le chiavi vere in un repository.
 */

return [
    // Gemini (gratuito) — provider primario. Vuoto = salta Gemini.
    'gemini_key'    => '',
    // Modelli provati in ordine; al primo 429/404 si passa al successivo
    'gemini_models' => ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'],

    // DeepSeek (a pagamento) — riserva se Gemini fallisce. Vuoto = nessuna riserva.
    'deepseek_key'   => '',
    'deepseek_model' => 'deepseek-v4-flash',

    // Quante card per chiamata e pausa tra le chiamate (ms).
    // Con il free tier Gemini tenere la pausa alta per non sforare i limiti/minuto.
    'ai_batch'    => 10,
    'ai_sleep_ms' => 1500,
    // Numero massimo di chiamate AI per esecuzione (il resto alla prossima corsa)
    'ai_max_calls' => 250,

    // Minuti di "freschezza": se bandi.json è più recente di così, una nuova
    // corsa (web o CLI) viene saltata con un messaggio, salvo force=1/--force.
    'sync_min_interval' => 30,

    // Token per eseguire sync.php via web (web-cron o browser):
    //   https://tuosito.it/concorsi-bridge/scripts/sync.php?token=QUESTO_VALORE
    // Vuoto = esecuzione via web disabilitata (resta solo la riga di comando).
    // Usare una stringa lunga e casuale.
    'cron_token' => '',

    // Solo per test/sviluppo: endpoint alternativi
    'gemini_base'   => 'https://generativelanguage.googleapis.com',
    'deepseek_base' => 'https://api.deepseek.com',
];
