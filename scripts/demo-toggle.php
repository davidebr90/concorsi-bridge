<?php
/**
 * Interruttore globale della modalità demo (?demo=1) del portale.
 * Stato salvato in data/portal.json, letto dal frontend a ogni visita.
 *
 * Uso (richiede il cron_token del config):
 *   demo-toggle.php?token=XXX&state=get   → {"demo":true|false}
 *   demo-toggle.php?token=XXX&state=on    → attiva
 *   demo-toggle.php?token=XXX&state=off   → disattiva
 */

header('Content-Type: application/json; charset=utf-8');

function carica_config(): ?array {
    $candidates = [];
    if (getenv('CONCORSI_CONFIG')) $candidates[] = getenv('CONCORSI_CONFIG');
    $candidates[] = __DIR__ . '/../concorsi-config.php';
    $candidates[] = __DIR__ . '/config.local.php';
    foreach ($candidates as $p) {
        if (is_file($p)) {
            $c = require $p;
            if (is_array($c)) return $c;
        }
    }
    return null;
}

$cfg = carica_config();
$tokenAtteso = $cfg['cron_token'] ?? '';
if ($tokenAtteso === '' || !hash_equals($tokenAtteso, (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit(json_encode(['error' => 'token non valido']));
}

$file = __DIR__ . '/../data/portal.json';
$stato = is_file($file) ? (json_decode(file_get_contents($file), true) ?: []) : [];

$azione = $_GET['state'] ?? 'get';
if ($azione === 'on' || $azione === 'off') {
    $stato['demo'] = ($azione === 'on');
    file_put_contents($file, json_encode($stato));
}

echo json_encode(['demo' => (bool) ($stato['demo'] ?? false)]);
