#!/usr/bin/env node
/**
 * Genera assets/italy-province.js dalla geometria delle province italiane.
 *
 * Uso:  node scripts/build-province-map.mjs <percorso limits_IT_provinces.geojson>
 * Fonte dati: https://github.com/openpolis/geojson-italy (CC-BY 4.0)
 *
 * Output: per ogni regione un oggetto { viewBox, provinces: [{sigla, nome, path}] }
 * con proiezione equirettangolare locale e semplificazione Douglas-Peucker,
 * pensato per la vista "zoom regione" della mappa.
 */

import { readFileSync, writeFileSync } from 'node:fs';

const SRC = process.argv[2];
if (!SRC) { console.error('Uso: node scripts/build-province-map.mjs <province.geojson>'); process.exit(1); }

const OUT = new URL('../assets/italy-province.js', import.meta.url);

// Nomi regione del geojson -> nomi usati dal portale
const REG_MAP = {
  'Valle d\'Aosta/Vallée d\'Aoste': "Valle d'Aosta",
  'Trentino-Alto Adige/Südtirol': 'Trentino-Alto Adige',
  'Friuli-Venezia Giulia': 'Friuli-Venezia Giulia',
  'Friuli Venezia Giulia': 'Friuli-Venezia Giulia',
};

// ---------------------------------------------------------------------------
// Semplificazione Douglas-Peucker (in gradi; tolleranza ~250 m)
// ---------------------------------------------------------------------------

const TOLERANCE = 0.0018;

function dp(points, eps) {
  if (points.length < 3) return points;
  const [x1, y1] = points[0];
  const [x2, y2] = points[points.length - 1];
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1e-12;
  let maxD = -1, idx = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len;
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const left = dp(points.slice(0, idx + 1), eps);
    const right = dp(points.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [points[0], points[points.length - 1]];
}

// Gli anelli GeoJSON sono chiusi (primo punto = ultimo): la retta di ancoraggio
// del DP sarebbe degenere. Si spezza l'anello a metà e si semplificano le due parti.
function simplifyRing(ring, eps) {
  if (ring.length < 5) return ring;
  const mid = Math.floor(ring.length / 2);
  const a = dp(ring.slice(0, mid + 1), eps);
  const b = dp(ring.slice(mid), eps);
  return a.slice(0, -1).concat(b);
}

// ---------------------------------------------------------------------------
// Lettura e raggruppamento per regione
// ---------------------------------------------------------------------------

const geo = JSON.parse(readFileSync(SRC, 'utf8'));
const regioni = {};

for (const f of geo.features) {
  const reg = REG_MAP[f.properties.reg_name] ?? f.properties.reg_name;
  const rings = f.geometry.type === 'Polygon'
    ? f.geometry.coordinates
    : f.geometry.coordinates.flat();
  (regioni[reg] ??= []).push({
    sigla: f.properties.prov_acr,
    nome: f.properties.prov_name,
    rings: rings.map((r) => simplifyRing(r, TOLERANCE)),
  });
}

// ---------------------------------------------------------------------------
// Proiezione locale per regione (equirettangolare con correzione cos(lat))
// ---------------------------------------------------------------------------

const out = {};
for (const [reg, provs] of Object.entries(regioni)) {
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const p of provs) for (const ring of p.rings) for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const latMid = (minLat + maxLat) / 2;
  const kx = Math.cos((latMid * Math.PI) / 180);
  const W = 600; // larghezza logica della vista regione
  const scale = W / ((maxLon - minLon) * kx);
  const H = (maxLat - minLat) * scale;
  const px = (lon, lat) => [
    ((lon - minLon) * kx * scale).toFixed(1),
    ((maxLat - lat) * scale).toFixed(1),
  ];
  out[reg] = {
    viewBox: `0 0 ${W} ${Math.ceil(H)}`,
    provinces: provs.map((p) => {
      // centro badge: bbox dell'anello più grande (per le province con isole
      // evita che il centro cada in mare tra le parti)
      let best = null;
      let bestArea = -1;
      for (const ring of p.rings) {
        let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        for (const [lon, lat] of ring) {
          if (lon < a) a = lon;
          if (lon > b) b = lon;
          if (lat < c) c = lat;
          if (lat > d) d = lat;
        }
        const area = (b - a) * (d - c);
        if (area > bestArea) { bestArea = area; best = [(a + b) / 2, (c + d) / 2]; }
      }
      const [cx, cy] = px(best[0], best[1]);
      return {
        sigla: p.sigla,
        nome: p.nome,
        cx: Number(cx),
        cy: Number(cy),
        path: p.rings.map((ring) =>
          'M' + ring.map(([lon, lat]) => px(lon, lat).join(',')).join('L') + 'Z').join(''),
      };
    }),
  };
}

const js = `/* Generato da scripts/build-province-map.mjs — dati openpolis/geojson-italy (CC-BY 4.0) */\nexport default ${JSON.stringify(out)};\n`;
writeFileSync(OUT, js, 'utf8');
console.log(`Salvato assets/italy-province.js — ${Object.keys(out).length} regioni, ${(js.length / 1024).toFixed(0)} KB`);
