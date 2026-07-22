<?php
/**
 * Sincronizza i bandi aperti da inPA e rigenera data/bandi.json.
 * Versione PHP dello script Node (scripts/sync.mjs), pensata per il cron
 * degli hosting condivisi (nessuna dipendenza: bastano PHP >= 7.4 e cURL).
 *
 * Uso da cron (una volta al giorno è più che sufficiente):
 *   php /percorso/assoluto/di/scripts/sync.php
 *
 * Uso via web (web-cron o test dal browser): richiede il token impostato in
 * concorsi-config.php ('cron_token'):
 *   https://tuosito.it/concorsi-bridge/scripts/sync.php?token=IL_TUO_TOKEN
 */

set_time_limit(0);

// In SAPI web STDERR non esiste: senza questa define i log andrebbero in fatal
if (!defined('STDERR')) define('STDERR', fopen('php://stderr', 'w'));

$IS_WEB = PHP_SAPI !== 'cli';
if ($IS_WEB) {
    header(isset($_GET['raw']) ? 'Content-Type: text/plain; charset=utf-8' : 'Content-Type: text/html; charset=utf-8');
    // output progressivo: si vede l'avanzamento invece di una pagina "appesa"
    @ini_set('zlib.output_compression', '0');
    while (ob_get_level() > 0) ob_end_flush();
    ob_implicit_flush(true);
    ignore_user_abort(true); // chiudere il browser non interrompe la corsa
    $cfgWeb = load_ai_config();
    $tokenAtteso = $cfgWeb['cron_token'] ?? '';
    if ($tokenAtteso === '' || !hash_equals($tokenAtteso, (string) ($_GET['token'] ?? ''))) {
        http_response_code(403);
        // Diagnostica (nessun segreto): dove/che cosa è stato trovato
        $trovato = config_path();
        $diagTxt = $trovato
            ? "Config: TROVATO in {$trovato} — cron_token " . ($tokenAtteso !== '' ? 'presente (il token inviato non corrisponde)' : 'ASSENTE o vuoto nel file')
            : 'Config: NON TROVATO. Percorsi cercati: ' . implode(' | ', config_candidates());
        if (isset($_GET['raw'])) {
            exit("Accesso negato.\n{$diagTxt}\nImposta 'cron_token' in concorsi-config.php e chiama sync.php?token=...\nIn alternativa esegui da riga di comando: php scripts/sync.php\n");
        }
        $diag = '<p class="diag">' . htmlspecialchars($diagTxt, ENT_QUOTES, 'UTF-8') . '</p>';
        $sbagliato = isset($_GET['token']) && $tokenAtteso !== '' ? '<p class="err">Token non valido, riprova.</p>' : '';
        $senzaToken = $tokenAtteso === '' ? '<p class="err">Sul server non risulta alcun <code>cron_token</code>: impostalo nel config prima di riprovare.</p>' : '';
        exit('<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>Sync bandi — accesso</title><style>
          body{font-family:system-ui,sans-serif;background:#f5f7f9;margin:0;display:grid;place-items:center;min-height:100vh}
          .box{background:#fff;border-radius:10px;box-shadow:0 2px 14px rgba(0,0,0,.12);padding:26px;max-width:420px;width:92%}
          h1{font-size:1.05rem;color:#a4161a;margin:0 0 6px}
          p{font-size:.83rem;color:#435160;margin:0 0 14px}
          .err{color:#a4161a;font-weight:600}
          input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #c6ced6;border-radius:6px;font-size:.95rem}
          button{margin-top:10px;width:100%;padding:11px;background:#a4161a;color:#fff;border:none;border-radius:6px;font-weight:700;font-size:.95rem;cursor:pointer}
          small{display:block;margin-top:10px;font-size:.72rem;color:#5b6875}
          .diag{font-size:.72rem;background:#f0f4f7;border-radius:6px;padding:8px;color:#37546e;word-break:break-all}
        </style></head><body><div class="box">
        <h1>Sincronizzazione bandi — accesso riservato</h1>
        <p>Inserisci il token di sincronizzazione (il valore di <code>cron_token</code> in concorsi-config.php).</p>
        ' . $sbagliato . $senzaToken . $diag . '
        <form method="get"><input type="password" name="token" placeholder="Token" autofocus required><button type="submit">Avvia sincronizzazione ›</button></form>
        <small>In alternativa da riga di comando: <code>php scripts/sync.php</code></small>
        </div></body></html>');
    }
}

// ---------------------------------------------------------------------------
// Anti-doppioni e freschezza: ricaricare la pagina non deve rilanciare una
// corsa completa se i dati sono recenti o se una corsa è già in atto.
// ?force=1 (o --force da CLI) scavalca entrambe le protezioni.
// ---------------------------------------------------------------------------

$FORCE = isset($_GET['force']) || in_array('--force', $GLOBALS['argv'] ?? [], true);
$DATA_FILE = __DIR__ . '/../data/bandi.json';
$LOCK_FILE = __DIR__ . '/../data/sync.lock';
$cfgTmp = load_ai_config() ?? [];
$minutiFreschezza = max(1, (int) ($cfgTmp['sync_min_interval'] ?? 30));

function esci_info(string $titolo, string $msg, ?string $forzaUrl): void {
    if (PHP_SAPI !== 'cli' && !isset($_GET['raw'])) {
        $btn = $forzaUrl ? '<a class="forza" href="' . htmlspecialchars($forzaUrl, ENT_QUOTES) . '">Forza comunque una nuova corsa ›</a>' : '';
        exit('<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>' . htmlspecialchars($titolo) . '</title><style>
          body{font-family:system-ui,sans-serif;background:#f5f7f9;margin:0;display:grid;place-items:center;min-height:100vh}
          .box{background:#fff;border-radius:10px;box-shadow:0 2px 14px rgba(0,0,0,.12);padding:26px;max-width:460px;width:92%}
          h1{font-size:1.05rem;color:#1a7f37;margin:0 0 8px}
          p{font-size:.86rem;color:#435160;margin:0 0 14px}
          .forza{display:inline-block;background:#a4161a;color:#fff;text-decoration:none;padding:10px 14px;border-radius:6px;font-size:.85rem;font-weight:700}
        </style></head><body><div class="box"><h1>' . htmlspecialchars($titolo) . '</h1><p>' . $msg . '</p>' . $btn . '</div></body></html>');
    }
    exit($titolo . "\n" . strip_tags($msg) . "\n" . ($forzaUrl ? "Per forzare: aggiungi force=1 (web) o --force (CLI)\n" : ''));
}

if (!$FORCE) {
    // corsa già in atto? (lock più recente di 15 minuti)
    if (is_file($LOCK_FILE) && time() - filemtime($LOCK_FILE) < 900) {
        esci_info('Sincronizzazione già in corso',
            'Una corsa è partita alle <strong>' . date('H:i', filemtime($LOCK_FILE)) . '</strong> ed è ancora attiva: ricaricare la pagina non la accelera (continua da sola anche a pagina chiusa). Riprova tra qualche minuto.',
            null);
    }
    // dati ancora freschi?
    if (is_file($DATA_FILE) && time() - filemtime($DATA_FILE) < $minutiFreschezza * 60) {
        $eta = (int) ((time() - filemtime($DATA_FILE)) / 60);
        $forzaUrl = $IS_WEB ? ('sync.php?token=' . urlencode((string) ($_GET['token'] ?? '')) . '&force=1') : null;
        esci_info('Dati già aggiornati ✔',
            "L'ultima sincronizzazione risale a <strong>{$eta} minut" . ($eta === 1 ? 'o' : 'i') . " fa</strong> (soglia: {$minutiFreschezza} min). Non serve una nuova corsa: i bandi cambiano lentamente e ogni corsa scarica tutto da inPA.",
            $forzaUrl);
    }
}

// lucchetto: rilasciato automaticamente a fine corsa (anche in caso di exit)
@touch($LOCK_FILE);
register_shutdown_function(function () use ($LOCK_FILE) { @unlink($LOCK_FILE); });

// Interfaccia minimale via web (senza ?raw=1): spinner + barra + log in diretta
$HTML_MODE = $IS_WEB && !isset($_GET['raw']);
if ($HTML_MODE) {
    echo '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>Sync bandi — Concorsi Italia</title><style>
      body{font-family:system-ui,sans-serif;background:#f5f7f9;color:#1a1a1a;margin:0;padding:24px}
      .box{max-width:760px;margin:0 auto;background:#fff;border-radius:10px;box-shadow:0 2px 14px rgba(0,0,0,.12);padding:22px}
      h1{font-size:1.1rem;margin:0 0 4px;color:#a4161a}
      .sub{font-size:.8rem;color:#5b6875;margin:0 0 14px}
      .bar{height:14px;background:#eee;border-radius:7px;overflow:hidden;margin-bottom:6px}
      .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#c23b3f,#a4161a);transition:width .4s ease}
      .fase{font-size:.82rem;color:#435160;min-height:1.2em;margin-bottom:12px}
      .fase .sp{display:inline-block;width:11px;height:11px;border:2px solid #f0c3c4;border-top-color:#a4161a;border-radius:50%;animation:g .8s linear infinite;vertical-align:-1px;margin-right:6px}
      @keyframes g{to{transform:rotate(360deg)}}
      pre{background:#14202b;color:#c8e6c9;font-size:.76rem;border-radius:8px;padding:12px;max-height:340px;overflow:auto;white-space:pre-wrap;margin:0}
      body.done .fase .sp{display:none}
      body.done .bar i{background:#1a7f37}
    </style></head><body><div class="box">
    <h1>Sincronizzazione bandi inPA</h1>
    <p class="sub">Non chiudere la pagina: l\'avanzamento qui sotto è reale, riga per riga.</p>
    <div class="bar"><i id="b"></i></div>
    <p class="fase"><span class="sp"></span><span id="f">Avvio…</span></p>
    <pre id="log">';
    @ob_flush(); @flush();
}

// Stampa con flush immediato (via web l'output arriva riga per riga)
function say(string $msg): void {
    global $HTML_MODE;
    echo $HTML_MODE ? htmlspecialchars($msg, ENT_NOQUOTES, 'UTF-8') : $msg;
    if (PHP_SAPI !== 'cli') { @ob_flush(); @flush(); }
}

// Aggiorna barra e fase nella UI web (no-op da CLI o in modalità raw).
// I <script> dentro il <pre> vengono eseguiti normalmente dal browser.
function avanza(int $pct, string $label): void {
    global $HTML_MODE;
    if (!$HTML_MODE) return;
    $l = htmlspecialchars($label, ENT_QUOTES, 'UTF-8');
    echo "<script>document.getElementById('b').style.width='{$pct}%';document.getElementById('f').textContent='{$l}';var L=document.getElementById('log');L.scrollTop=L.scrollHeight;</script>";
    @ob_flush(); @flush();
}

// Chiusura della UI web a fine corsa (registrata subito, copre anche gli exit)
if ($HTML_MODE) {
    register_shutdown_function(function () {
        echo "</pre><script>document.body.classList.add('done');document.getElementById('f').textContent='Completato ✔';document.getElementById('b').style.width='100%';</script></div></body></html>";
        @ob_flush(); @flush();
    });
}

const API = 'https://portale.inpa.gov.it/concorsi-smart/api/concorso-public-area/search-better';
const PAGE_SIZE = 100;

$OUT = __DIR__ . '/../data/bandi.json';
$AI_CACHE_FILE = __DIR__ . '/../data/ai-cache.json';

// ---------------------------------------------------------------------------
// Utilità
// ---------------------------------------------------------------------------

function strip_html(?string $html): string {
    if (!$html) return '';
    $t = preg_replace('/<[^>]+>/', ' ', $html);
    $t = html_entity_decode($t, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    return trim(preg_replace('/\s+/u', ' ', $t));
}

function title_case(?string $s): ?string {
    if (!$s) return $s;
    $minor = ['di','a','da','in','con','su','per','tra','fra','e','ed','o','od','del','della','dello','dei','degli','delle','al','alla','allo','ai','agli','alle','il','lo','la','i','gli','le','un','una','uno','nel','nella','presso','ad'];
    $words = preg_split('/(\s+)/u', mb_strtolower($s, 'UTF-8'), -1, PREG_SPLIT_DELIM_CAPTURE);
    $out = '';
    $first = true;
    foreach ($words as $w) {
        if (trim($w) === '') { $out .= $w; continue; }
        if (!$first && in_array($w, $minor, true)) { $out .= $w; }
        else { $out .= mb_strtoupper(mb_substr($w, 0, 1, 'UTF-8'), 'UTF-8') . mb_substr($w, 1, null, 'UTF-8'); }
        $first = false;
    }
    return $out;
}

// ---------------------------------------------------------------------------
// Estrazione località (comuni/province) da ente, titolo e sedi
// ---------------------------------------------------------------------------

const LUOGO_EXCLUDE = ['nazionale', 'estero', 'italia', 'interregionale', 'varie sedi', 'più sedi'];
const LUOGO_STOP = '/\s+(?:per|in|con|su|da|presso|indetto|indizione|avviso|bando|concorso|concorsi|selezione|selezioni|procedura|graduatoria|ricerca|assunzione|copertura|mediante|finalizzat\w*|riservat\w*|scadenza|prot|nr?|num|art|ex|cat|categoria|profilo|posti|posto|unita|unità|tempo|e|ha|is|the)\b.*$/iu';
const LUOGO_RX = '/(?:comune|provincia|citt[aà]\s+metropolitana|libero\s+consorzio\s+comunale)\s+di\s+([a-zà-ù\'’\- ]{2,45})/iu';

function luogo_case(string $s): string {
    // title case + maiuscola dopo l'apostrofo (Colle di Val D'Elsa)
    return preg_replace_callback("/(['’])([a-zà-ù])/u",
        fn($m) => $m[1] . mb_strtoupper($m[2], 'UTF-8'),
        title_case($s));
}

function clean_luogo(string $raw, array $regioniLow): ?string {
    $s = preg_replace('/[()\[\]]/u', ' ', $raw);
    $s = preg_split('=[,;:./–—]|\s-\s=u', $s)[0];
    $s = preg_replace(LUOGO_STOP, '', $s);
    $s = trim(preg_replace('/\s+/u', ' ', $s));
    $s = rtrim($s, " .'’");
    $w = explode(' ', $s);
    if (count($w) > 4) $s = implode(' ', array_slice($w, 0, 4));
    $len = mb_strlen($s, 'UTF-8');
    if ($len < 3 || $len > 40) return null;
    $low = mb_strtolower($s, 'UTF-8');
    if (in_array($low, LUOGO_EXCLUDE, true) || in_array($low, $regioniLow, true)) return null;
    return luogo_case($s);
}

function estrai_luoghi(?string $ente, string $titolo, array $sediExtra, array $regioniLow): array {
    $out = [];
    foreach ($sediExtra as $s) {
        $c = clean_luogo($s, $regioniLow);
        if ($c) $out[mb_strtolower($c, 'UTF-8')] = $c;
    }
    foreach ([(string) $ente, $titolo] as $src) {
        if (preg_match_all(LUOGO_RX, $src, $mm)) {
            foreach ($mm[1] as $m) {
                $c = clean_luogo($m, $regioniLow);
                if ($c) $out[mb_strtolower($c, 'UTF-8')] = $c;
            }
        }
    }
    return array_values($out);
}

// ---------------------------------------------------------------------------
// Classificazione requisiti (stesse regole di sync.mjs)
// ---------------------------------------------------------------------------

$RX = [
    'lauream' => '/laurea\s+magistrale|laurea\s+specialistica|diploma\s+di\s+laurea\s+(?:vecchio|conseguito)|\bLM[-\s]?\d|\blaurea\s+in\s+medicina|laurea\s+magistrale\s+a\s+ciclo\s+unico/iu',
    'laureat' => '/laurea\s+triennale|\bL[-\s]?\d\d?\b|laurea\s+breve|diploma\s+universitario/iu',
    'laurea' => '/\blaurea\b|\blaureat[oi]\b/iu',
    'diploma' => '/diploma\s+di\s+(?:istruzione\s+secondaria|scuola\s+(?:media\s+)?superiore|maturit[aà])|istruzione\s+secondaria\s+di\s+secondo\s+grado|scuola\s+secondaria\s+(?:superiore|di\s+secondo\s+grado)|diploma\s+di\s+maturit[aà]|diploma\s+quinquennale|\bdiplomat[oi]\b|qualifica\s+professionale/iu',
    'media' => '/scuola\s+secondaria\s+di\s+primo\s+grado|licenza\s+media|scuola\s+dell\'?obbligo|istruzione\s+primaria|licenza\s+di\s+scuola\s+media/iu',
    'specializzazione' => '/diploma\s+di\s+specializzazione|specializzazione\s+in|scuola\s+di\s+specializzazione|\bspecializzat[oi]\b/iu',
    'dottorato' => '/dottorato\s+di\s+ricerca|\bphd\b/iu',
    'albo' => '/iscrizione\s+(?:all\')?\s*albo|iscritt[oi]\s+all\'?albo|ordine\s+(?:dei|degli|delle)\s+\w+|iscrizione\s+all\'?ordine/iu',
    'abilitazione' => '/abilitazione\s+(?:professionale|all\'esercizio|alla\s+professione)|abilitat[oi]\s+all/iu',
    'patente' => '/patente\s+di\s+guida|patente\s+(?:di\s+)?cat(?:egoria|\.)?\s*[a-e]|in\s+possesso\s+della\s+patente/iu',
    'inglese' => '/lingua\s+inglese|conoscenza\s+dell\'inglese|\binglese\b/iu',
    'lingue' => '/lingua\s+(?:francese|tedesca|spagnola|straniera)|conoscenza\s+di\s+(?:una|due)\s+lingu[ae]|bilinguismo|lingua\s+ladina/iu',
    'informatica' => '/apparecchiature\s+e\s+applicazioni\s+informatiche|conoscenz[ae]\s+informatich[ae]|uso\s+delle\s+tecnologie|competenze\s+digitali|strumenti\s+informatici|pacchetto\s+office/iu',
    'esperienza' => '/esperienza\s+(?:professionale|lavorativa|di\s+servizio|almeno|minima|pluriennale)|anzianit[aà]\s+di\s+servizio|aver\s+maturato/iu',
    'riservato' => '/riservat[oa]\s+(?:al|ai|alle|esclusivamente)|riserva\s+esclusiva|interamente\s+riservat/iu',
];

// Inferenza del titolo di studio dall'inquadramento della figura ricercata
$INFERENZE = [
    ['/dirigente\s+medic|medico|odontoiatr|veterinari|farmacist|biolog[oi]|psicolog|chimic[oi]\b|fisic[oi]\s+sanitari|avvocat|ingegner|architett|geolog|agronom|commercialist|dirigente\s+sanitari|dirigente\s+delle\s+professioni/iu', 'laurea-magistrale'],
    ['/\boiv\b|organismo\s+indipendente\s+di\s+valutazione|dirigen[tz]|segretario\s+(?:comunale|generale)|direttore\s+(?:generale|amministrativo|sanitario|di\s+struttura)/iu', 'laurea-magistrale'],
    ['/ricercat|professor|docente|\btecnolog[oi]\b|assegn(?:o|ista)\s+di\s+ricerca|borsa\s+di\s+(?:ricerca|studio)|dottorand/iu', 'laurea-magistrale'],
    ['/scuola\s+dell\'infanzia|scuola\s+primaria|insegnante|maestr[ao]\b|pedagogist/iu', 'laurea-magistrale'],
    ['/infermier|fisioterapist|ostetric|logopedist|tecnico\s+(?:sanitario|di\s+radiologia|di\s+laboratorio\s+biomedico|della\s+prevenzione|di\s+neurofisiopatologia|ortopedic|audiometrist|audioprotesist|di\s+fisiopatologia)|\btsrm\b|\bcps\b|collaboratore\s+professionale\s+sanitario|assistente\s+sanitari|dietist|igienist[ae]\s+dentale|terapist|educatore\s+professionale|ortottist/iu', 'laurea-triennale'],
    ['/assistente\s+social|educat(?:ore|rice)\s+(?:asilo|nido|socio)/iu', 'laurea-triennale'],
    ['/funzionari|istruttore\s+direttiv|specialist[ai]\b|elevata\s+qualificazione|posizione\s+organizzativa|\bcat(?:egoria|\.)?\s*D\b|area\s+dei\s+funzionari|espert[oi]\s+(?:amministrativ|tecnic|contabil|legal|informatic)/iu', 'laurea'],
    ['/istruttor|assistente\s+(?:amministrativ|tecnic|contabil|informatic|di\s+vigilanza|giudiziari)|geometr[ai]|ragionier|perit[oi]\s|agente\s+di\s+polizia|vigile|maresciall|ispettor|educatore\s+(?:di\s+comunit)|animator|\bcat(?:egoria|\.)?\s*C\b|area\s+degli\s+istruttori|segretari[oa]\s+(?:amministrativ|di\s+direzione)/iu', 'diploma'],
    ['/operatore\s+socio|\boss\b|autist|conducent|necrofor|cuoc[oa]\b|addett[oi]\s|operai|esecutor|ausiliari|bidell|custode|usciere|messo\s+(?:comunale|notificatore)|\bcat(?:egoria|\.)?\s*[AB]s?\b|area\s+degli\s+operatori|collaborator[ei]\s+(?:tecnic|professionale\s+(?!sanitari))/iu', 'media'],
];

// Prove d'esame dichiarate nel testo (parziale: spesso stanno solo nel PDF)
$PROVE_RX = [
    'scritta' => '/prov[ae]\s+scritt|elaborato\s+scritt/iu',
    'orale' => '/prov[ae]\s+oral|colloquio/iu',
    'pratica' => '/prov[ae]\s+pratic|tecnico[- ]pratic/iu',
    'preselettiva' => '/preselettiv|preselezione/iu',
];

function estrai_prove(string $text): array {
    global $PROVE_RX;
    $out = [];
    foreach ($PROVE_RX as $k => $rx) if (preg_match($rx, $text)) $out[] = $k;
    return $out;
}

function classify(string $text, string $figura): array {
    global $RX, $INFERENZE;
    $req = [];
    $titolo = 'nd';
    $stimato = false;
    if (preg_match($RX['dottorato'], $text)) $titolo = 'dottorato';
    elseif (preg_match($RX['lauream'], $text)) $titolo = 'laurea-magistrale';
    elseif (preg_match($RX['laureat'], $text)) $titolo = 'laurea-triennale';
    elseif (preg_match($RX['laurea'], $text)) $titolo = 'laurea';
    elseif (preg_match($RX['diploma'], $text)) $titolo = 'diploma';
    elseif (preg_match($RX['media'], $text)) $titolo = 'media';
    else {
        foreach ($INFERENZE as [$rx, $t]) {
            if (preg_match($rx, $figura . " \n " . $text)) { $titolo = $t; $stimato = true; break; }
        }
    }
    foreach ([
        'specializzazione' => 'specializzazione', 'albo' => 'albo', 'abilitazione' => 'abilitazione',
        'patente' => 'patente', 'inglese' => 'inglese', 'lingue' => 'altre-lingue',
        'informatica' => 'informatica', 'esperienza' => 'esperienza', 'riservato' => 'riserva',
    ] as $key => $label) {
        if (preg_match($RX[$key], $text)) $req[] = $label;
    }
    return [$titolo, $stimato, $req];
}

// ---------------------------------------------------------------------------
// Regioni
// ---------------------------------------------------------------------------

$REGIONI = ['Abruzzo','Basilicata','Calabria','Campania','Emilia-Romagna','Friuli-Venezia Giulia','Lazio','Liguria','Lombardia','Marche','Molise','Piemonte','Puglia','Sardegna','Sicilia','Toscana','Trentino-Alto Adige','Umbria',"Valle d'Aosta",'Veneto'];

// Sigle ufficiali delle province italiane: l'API inPA supporta provinciaCodice
const PROVINCE_NAME = [
    'AG'=>'Agrigento','AL'=>'Alessandria','AN'=>'Ancona','AO'=>'Aosta','AR'=>'Arezzo','AP'=>'Ascoli Piceno',
    'AT'=>'Asti','AV'=>'Avellino','BA'=>'Bari','BT'=>'Barletta-Andria-Trani','BL'=>'Belluno','BN'=>'Benevento',
    'BG'=>'Bergamo','BI'=>'Biella','BO'=>'Bologna','BZ'=>'Bolzano','BS'=>'Brescia','BR'=>'Brindisi',
    'CA'=>'Cagliari','CL'=>'Caltanissetta','CB'=>'Campobasso','CE'=>'Caserta','CT'=>'Catania','CZ'=>'Catanzaro',
    'CH'=>'Chieti','CO'=>'Como','CS'=>'Cosenza','CR'=>'Cremona','KR'=>'Crotone','CN'=>'Cuneo','EN'=>'Enna',
    'FM'=>'Fermo','FE'=>'Ferrara','FI'=>'Firenze','FG'=>'Foggia','FC'=>'Forlì-Cesena','FR'=>'Frosinone',
    'GE'=>'Genova','GO'=>'Gorizia','GR'=>'Grosseto','IM'=>'Imperia','IS'=>'Isernia','AQ'=>"L'Aquila",
    'SP'=>'La Spezia','LT'=>'Latina','LE'=>'Lecce','LC'=>'Lecco','LI'=>'Livorno','LO'=>'Lodi','LU'=>'Lucca',
    'MC'=>'Macerata','MN'=>'Mantova','MS'=>'Massa-Carrara','MT'=>'Matera','ME'=>'Messina','MI'=>'Milano',
    'MO'=>'Modena','MB'=>'Monza e Brianza','NA'=>'Napoli','NO'=>'Novara','NU'=>'Nuoro','OR'=>'Oristano',
    'PD'=>'Padova','PA'=>'Palermo','PR'=>'Parma','PV'=>'Pavia','PG'=>'Perugia','PU'=>'Pesaro e Urbino',
    'PE'=>'Pescara','PC'=>'Piacenza','PI'=>'Pisa','PT'=>'Pistoia','PN'=>'Pordenone','PZ'=>'Potenza',
    'PO'=>'Prato','RG'=>'Ragusa','RA'=>'Ravenna','RC'=>'Reggio Calabria','RE'=>'Reggio Emilia','RI'=>'Rieti',
    'RN'=>'Rimini','RM'=>'Roma','RO'=>'Rovigo','SA'=>'Salerno','SS'=>'Sassari','SV'=>'Savona','SI'=>'Siena',
    'SR'=>'Siracusa','SO'=>'Sondrio','SU'=>'Sud Sardegna','TA'=>'Taranto','TE'=>'Teramo','TR'=>'Terni',
    'TO'=>'Torino','TP'=>'Trapani','TN'=>'Trento','TV'=>'Treviso','TS'=>'Trieste','UD'=>'Udine',
    'VA'=>'Varese','VE'=>'Venezia','VB'=>'Verbano-Cusio-Ossola','VC'=>'Vercelli','VR'=>'Verona',
    'VV'=>'Vibo Valentia','VI'=>'Vicenza','VT'=>'Viterbo',
];
$ALIASES = [
    'emilia romagna' => 'Emilia-Romagna',
    'friuli venezia giulia' => 'Friuli-Venezia Giulia',
    'trentino alto adige' => 'Trentino-Alto Adige',
    'trentino-alto adige/sudtirol' => 'Trentino-Alto Adige',
    "valle d'aosta/vallee d'aoste" => "Valle d'Aosta",
    "valle d'aosta" => "Valle d'Aosta",
];

function normalize_region(?string $name): ?string {
    global $REGIONI, $ALIASES;
    if (!$name) return null;
    $clean = trim($name);
    if (in_array($clean, $REGIONI, true)) return $clean;
    $low = preg_replace('/\s+/u', ' ', mb_strtolower($clean, 'UTF-8'));
    if (isset($ALIASES[$low])) return $ALIASES[$low];
    foreach ($REGIONI as $r) if (mb_strtolower($r, 'UTF-8') === $low) return $r;
    return null;
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

function fetch_page(int $page, array $extra = []): array {
    $ch = curl_init(API . "?page={$page}&size=" . PAGE_SIZE);
    $opts = [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(array_merge(['text' => '', 'status' => ['OPEN']], $extra)),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 60,
    ];
    // Su alcuni PHP locali (tipicamente Windows) manca il bundle CA di sistema:
    // se accanto allo script c'è un cacert.pem (https://curl.se/ca/cacert.pem)
    // viene usato quello. Sugli hosting condivisi non serve.
    $cacert = __DIR__ . '/cacert.pem';
    if (is_file($cacert)) $opts[CURLOPT_CAINFO] = $cacert;
    curl_setopt_array($ch, $opts);
    $body = curl_exec($ch);
    $err = curl_error($ch);
    $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($body === false || $code !== 200) {
        fwrite(STDERR, "Errore HTTP {$code} sulla pagina {$page}" . ($err ? " ({$err})" : '') . "\n");
        exit(1);
    }
    return json_decode($body, true);
}

say("Scarico i bandi aperti da inPA...\n");
$first = fetch_page(0);
$total = $first['totalElements'];
$pages = (int) ceil($total / PAGE_SIZE);
say("{$total} bandi aperti, {$pages} pagine\n");

$raw = $first['content'];
avanza(3, "Scarico i bandi: pagina 1/{$pages}");
for ($p = 1; $p < $pages; $p++) {
    $d = fetch_page($p);
    $raw = array_merge($raw, $d['content']);
    avanza(3 + (int) (22 * $p / max(1, $pages - 1)), 'Scarico i bandi: pagina ' . ($p + 1) . "/{$pages}");
    usleep(150000); // non martellare l'API
}
avanza(27, 'Normalizzo e classifico i bandi…');

// ---------------------------------------------------------------------------
// Normalizzazione
// ---------------------------------------------------------------------------

$seen = [];
$bandi = [];
$regioniLow = array_map(fn($r) => mb_strtolower($r, 'UTF-8'), $REGIONI);
foreach ($raw as $c) {
    $id = $c['id'] ?? null;
    if (!$id || isset($seen[$id])) continue;
    $seen[$id] = true;

    $figura = $c['figuraRicercata'] ?? '';
    $testo = ($c['titolo'] ?? '') . " \n " . $figura . " \n " . strip_html($c['descrizione'] ?? '');
    [$titolo, $stimato, $req] = classify($testo, $figura);

    $regioni = [];
    $sediExtra = [];
    foreach (($c['sedi'] ?? []) as $s) {
        $r = normalize_region($s);
        if ($r) $regioni[] = $r; else $sediExtra[] = $s;
    }

    $bandi[] = [
        'id' => $id,
        'codice' => $c['codice'] ?? null,
        'titolo' => strip_html($c['titolo'] ?? ''),
        'figura' => $figura ? title_case(strip_html($figura)) : null,
        'ente' => $c['entiRiferimento'][0] ?? null,
        'regioni' => $regioni,
        'sediExtra' => $sediExtra,
        'luoghi' => estrai_luoghi($c['entiRiferimento'][0] ?? null, strip_html($c['titolo'] ?? ''), $sediExtra, $regioniLow),
        'province' => [],
        'categoria' => $c['categorie'][0] ?? null,
        'settori' => $c['settori'] ?? [],
        'tipoProcedura' => $c['tipoProcedura'] ?? null,
        'prove' => estrai_prove($testo),
        'posti' => $c['numPosti'] ?? null,
        'pubblicato' => $c['dataPubblicazione'] ?? null,
        'scadenza' => $c['dataScadenza'] ?? null,
        'titoloStudio' => $titolo,
        'titoloStimato' => $stimato,
        'requisiti' => $req,
        'link' => $c['linkReindirizzamento']
            ?? "https://www.inpa.gov.it/bandi-e-avvisi/dettaglio-bando-avviso/?concorso_id={$id}",
    ];
}

// Province ufficiali dal filtro nativo inPA (una query per sigla).
// I bandi "Nazionale" (senza regione) sono esclusi: inPA li restituisce per
// qualsiasi provincia e taggarli tutti sarebbe fuorviante.
say("Mappo le province ufficiali (107 sigle)...\n");
$byIndex = [];
foreach ($bandi as $i => $b) $byIndex[$b['id']] = $i;
$sigleTot = count(PROVINCE_NAME);
$sigleFatte = 0;
foreach (PROVINCE_NAME as $sigla => $nome) {
    $sigleFatte++;
    if ($sigleFatte % 5 === 0) avanza(28 + (int) (47 * $sigleFatte / $sigleTot), "Province: {$sigla} ({$sigleFatte}/{$sigleTot})");
    $page = 0;
    $pages = 1;
    do {
        $d = fetch_page($page, ['provinciaCodice' => $sigla]);
        if ($page === 0) $pages = (int) ceil(($d['totalElements'] ?? 0) / PAGE_SIZE);
        foreach (($d['content'] ?? []) as $c) {
            $id = $c['id'] ?? null;
            if (!$id || !isset($byIndex[$id])) continue;
            $b = &$bandi[$byIndex[$id]];
            if (!count($b['regioni'])) { unset($b); continue; }
            if (!in_array($sigla, $b['province'], true)) $b['province'][] = $sigla;
            $giaPresente = false;
            foreach ($b['luoghi'] as $l) if (mb_strtolower($l, 'UTF-8') === mb_strtolower($nome, 'UTF-8')) { $giaPresente = true; break; }
            if (!$giaPresente) $b['luoghi'][] = $nome;
            unset($b);
        }
        $page++;
        usleep(100000);
    } while ($page < $pages);
}
$conProvincia = count(array_filter($bandi, fn($b) => count($b['province'])));
say("Province assegnate a {$conProvincia} bandi
");

usort($bandi, fn($a, $b) => strcmp($a['scadenza'] ?? '9999', $b['scadenza'] ?? '9999'));

// ---------------------------------------------------------------------------
// Semplificazione AI server-side (opzionale: serve una chiave in config)
// Le chiavi restano sul server; i visitatori ricevono card già semplificate.
// ---------------------------------------------------------------------------

function config_candidates(): array {
    $candidates = [];
    if (getenv('CONCORSI_CONFIG')) $candidates[] = getenv('CONCORSI_CONFIG');
    $candidates[] = __DIR__ . '/../concorsi-config.php'; // dentro la cartella del portale
    $candidates[] = __DIR__ . '/config.local.php';
    return $candidates;
}

// Percorso del config effettivamente trovato (per la diagnostica), o null
function config_path(): ?string {
    foreach (config_candidates() as $p) if (is_file($p)) return $p;
    return null;
}

function load_ai_config(): ?array {
    foreach (config_candidates() as $p) {
        if (is_file($p)) {
            $c = require $p;
            if (is_array($c)) return $c;
        }
    }
    return null;
}

function http_post_json(string $url, array $headers, array $payload): array {
    $ch = curl_init($url);
    $opts = [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
        CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json'], $headers),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 90,
    ];
    $cacert = __DIR__ . '/cacert.pem';
    if (is_file($cacert)) $opts[CURLOPT_CAINFO] = $cacert;
    curl_setopt_array($ch, $opts);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return [$code, $body === false ? '' : $body];
}

function ai_prompt(array $items): string {
    return "Per ogni bando dell'elenco restituisci un oggetto JSON. Formato di risposta: {\"bandi\":[{\"id\":\"...\",\"titolo\":\"...\",\"sintesi\":\"...\"}]}\n\n"
        . "Regole:\n"
        . "- \"titolo\": massimo 80 caratteri, linguaggio semplice e diretto. Indica ruolo e numero di posti. Niente sigle burocratiche, niente maiuscolo urlato.\n"
        . "- \"sintesi\": massimo 180 caratteri. Solo informazioni presenti nei dati: tipo di selezione, contratto/durata, requisiti chiave, ente. Non inventare MAI nulla.\n"
        . "- Mantieni l'id identico.\n\nBandi:\n" . json_encode($items, JSON_UNESCAPED_UNICODE);
}

const AI_SYSTEM = 'Semplifichi bandi di concorso pubblici italiani per renderli comprensibili a chiunque. Rispondi SOLO con JSON valido, nessun testo extra.';

/** Ritorna mappa id => ['t' => titolo, 's' => sintesi], oppure null se il batch fallisce. */
function ai_call_batch(array $items, array $cfg): ?array {
    $parse = function (?string $text): ?array {
        $t = trim((string) $text);
        // recupero da recinti markdown e risposte sporche
        $t = preg_replace('/^```(?:json)?\s*/i', '', $t);
        $t = preg_replace('/```\s*$/', '', $t);
        $d = json_decode($t, true);
        if (!is_array($d)) {
            $a = strpos($t, '{');
            $b = strrpos($t, '}');
            if ($a !== false && $b !== false && $b > $a) {
                $d = json_decode(substr($t, $a, $b - $a + 1), true);
            }
        }
        $list = $d['bandi'] ?? (is_array($d) ? $d : null);
        if (!is_array($list)) return null;
        $out = [];
        foreach ($list as $r) {
            if (!empty($r['id']) && !empty($r['titolo'])) {
                $out[$r['id']] = ['t' => trim($r['titolo']), 's' => trim($r['sintesi'] ?? '')];
            }
        }
        return $out ?: null;
    };

    // 1) Gemini (gratuito), provando i modelli in ordine
    if (!empty($cfg['gemini_key'])) {
        foreach ($cfg['gemini_models'] as $model) {
            [$code, $body] = http_post_json(
                rtrim($cfg['gemini_base'], '/') . "/v1beta/models/{$model}:generateContent",
                ['x-goog-api-key: ' . $cfg['gemini_key']],
                [
                    'systemInstruction' => ['parts' => [['text' => AI_SYSTEM]]],
                    'contents' => [['role' => 'user', 'parts' => [['text' => ai_prompt($items)]]]],
                    'generationConfig' => ['responseMimeType' => 'application/json', 'temperature' => 0.2, 'maxOutputTokens' => 8192],
                ]
            );
            if ($code === 200) {
                $d = json_decode($body, true);
                $text = '';
                foreach (($d['candidates'][0]['content']['parts'] ?? []) as $p) $text .= $p['text'] ?? '';
                $res = $parse($text);
                if ($res) return $res;
            }
            if (!in_array($code, [429, 404, 503], true)) break; // errore non recuperabile: inutile provare altri modelli
            fwrite(STDERR, "  Gemini {$model}: HTTP {$code}, provo il prossimo\n");
        }
    }

    // 2) DeepSeek (riserva a pagamento)
    if (!empty($cfg['deepseek_key'])) {
        [$code, $body] = http_post_json(
            rtrim($cfg['deepseek_base'], '/') . '/v1/chat/completions',
            ['Authorization: Bearer ' . $cfg['deepseek_key']],
            [
                'model' => $cfg['deepseek_model'],
                'messages' => [
                    ['role' => 'system', 'content' => AI_SYSTEM],
                    ['role' => 'user', 'content' => ai_prompt($items)],
                ],
                'response_format' => ['type' => 'json_object'],
                'temperature' => 0.2,
                // il ragionamento dei v4 (sempre attivo, minimo 'low') consuma
                // max_tokens: tetto alto o il content arriva vuoto
                'reasoning_effort' => 'low',
                'max_tokens' => 8000,
            ]
        );
        if ($code === 200) {
            $d = json_decode($body, true);
            return $parse($d['choices'][0]['message']['content'] ?? '');
        }
        fwrite(STDERR, "  DeepSeek: HTTP {$code}\n");
    }
    return null;
}

function ai_enrich(array &$bandi, array $cfg, string $cacheFile): array {
    $cfg += ['gemini_models' => ['gemini-3.1-flash-lite'], 'ai_batch' => 10, 'ai_sleep_ms' => 1500,
             'ai_max_calls' => 250, 'gemini_base' => 'https://generativelanguage.googleapis.com',
             'deepseek_base' => 'https://api.deepseek.com'];

    $cache = is_file($cacheFile) ? (json_decode(file_get_contents($cacheFile), true) ?: []) : [];

    // Da semplificare: solo i bandi non ancora in cache
    $todo = [];
    foreach ($bandi as $i => $b) {
        if (!isset($cache[$b['id']])) $todo[] = $i;
    }

    $calls = 0; $failures = 0;
    foreach (array_chunk($todo, max(1, (int) $cfg['ai_batch'])) as $chunk) {
        if ($calls >= $cfg['ai_max_calls']) { fwrite(STDERR, "  limite ai_max_calls raggiunto, il resto alla prossima corsa\n"); break; }
        if ($failures >= 3) { fwrite(STDERR, "  3 batch falliti di fila: AI sospesa per questa corsa\n"); break; }
        $items = [];
        foreach ($chunk as $i) {
            $b = $bandi[$i];
            $items[] = [
                'id' => $b['id'],
                'titolo' => mb_substr($b['titolo'], 0, 420),
                'figura' => $b['figura'],
                'ente' => $b['ente'],
                'posti' => $b['posti'],
                'tipo' => $b['tipoProcedura'],
            ];
        }
        $calls++;
        $res = ai_call_batch($items, $cfg);
        if ($res) {
            $failures = 0;
            foreach ($res as $id => $v) $cache[$id] = $v;
        } else {
            $failures++;
        }
        // salvataggio periodico: un timeout non butta via i batch già pagati
        if ($calls % 5 === 0) {
            file_put_contents($cacheFile, json_encode($cache, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            say("  AI: {$calls} chiamate, cache salvata (" . count($cache) . " card)\n");
            $totBatch = max(1, (int) ceil(count($todo) / max(1, (int) $cfg['ai_batch'])));
            avanza(80 + (int) (18 * min($calls, $totBatch) / $totBatch), "Semplificazione AI: batch {$calls}");
        }
        usleep((int) $cfg['ai_sleep_ms'] * 1000);
    }

    // Applica la cache ai bandi e tienila allineata ai soli bandi aperti
    $done = 0;
    $pruned = [];
    foreach ($bandi as &$b) {
        if (isset($cache[$b['id']])) {
            $b['tAI'] = $cache[$b['id']]['t'];
            $b['sAI'] = $cache[$b['id']]['s'];
            $pruned[$b['id']] = $cache[$b['id']];
            $done++;
        }
    }
    unset($b);
    file_put_contents($cacheFile, json_encode($pruned, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    return [$done, $calls];
}

function scrivi_output(array $bandi, string $OUT, array $REGIONI): void {
    $perRegione = array_fill_keys($REGIONI, 0);
    $senzaRegione = 0;
    foreach ($bandi as $b) {
        if (!count($b['regioni'])) $senzaRegione++;
        foreach ($b['regioni'] as $r) $perRegione[$r]++;
    }
    $out = [
        'aggiornato' => gmdate('Y-m-d\TH:i:s\Z'),
        'fonte' => 'inPA - Portale del reclutamento (portale.inpa.gov.it)',
        'totale' => count($bandi),
        'perRegione' => $perRegione,
        'senzaRegione' => $senzaRegione,
        'bandi' => $bandi,
    ];
    file_put_contents($OUT, json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    say("Salvato {$OUT} — " . count($bandi) . " bandi\n");
}

// 1° salvataggio SUBITO: bandi/province/località freschi anche se la fase AI
// venisse interrotta da un timeout del gateway
avanza(77, 'Salvo bandi.json (dati base)…');
scrivi_output($bandi, $OUT, $REGIONI);

$aiCfg = load_ai_config();
// Diagnostica chiavi (mai i valori): quale config è in uso e cosa contiene
say('Config in uso: ' . (config_path() ?? 'NESSUNO') .
    ' — gemini_key: ' . (!empty($aiCfg['gemini_key']) ? 'presente' : 'ASSENTE') .
    ', deepseek_key: ' . (!empty($aiCfg['deepseek_key']) ? 'presente' : 'ASSENTE') . "\n");
if ($aiCfg && (!empty($aiCfg['gemini_key']) || !empty($aiCfg['deepseek_key']))) {
    avanza(80, 'Semplificazione AI server-side…');
    say("Semplificazione AI server-side...\n");
    [$aiDone, $aiCalls] = ai_enrich($bandi, $aiCfg, $AI_CACHE_FILE);
    say("AI: {$aiDone}/" . count($bandi) . " card semplificate ({$aiCalls} chiamate in questa corsa)\n");
    // 2° salvataggio: dati arricchiti con tAI/sAI
    scrivi_output($bandi, $OUT, $REGIONI);
} else {
    say("AI: nessuna chiave configurata (scripts/config.sample.php), card senza semplificazione server-side\n");
}
