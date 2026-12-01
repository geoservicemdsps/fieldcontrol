#!/usr/bin/env node
// Genera la muestra SINTÉTICA (no es un vuelo real) en muestras/videos/<id>/:
// traza.geojson (vg-dronetrack/1.0), metadata.json (vg-dronevideo-meta/1.0) y y muestras/cobertura-demo.geojson (demo).
// Si existe muestras/videos/<id>/video.mp4 (herramientas/generar-video.sh), se registran su tamaño y SHA-256.
// Uso: node herramientas/generar-muestra.mjs [id]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Traza sintética: circuito ovalado de ~60 s con un hueco GPS, ascenso y descenso. */
export function trazaSintetica(opc = {}) {
  const lon0 = opc.lon0 ?? -87.2, lat0 = opc.lat0 ?? 14.45, dur = opc.dur ?? 58, esquema = opc.esquema || 'vg-dronetrack/1.0';
  const coords = [], t = [], alt = [], hdg = [], spd = [], gap = [];
  const rx = 0.0022, ry = 0.0014, k = Math.cos(lat0 * Math.PI / 180);
  for (let s = 0; s <= dur; s += 1) {
    if (s > 30 && s < 34) continue; // hueco GPS entre 30 s y 34 s
    if (s === 34) gap.push(coords.length - 1);
    const a = (s / dur) * 2 * Math.PI;
    const lon = lon0 + rx * Math.sin(a), lat = lat0 + ry * (1 - Math.cos(a));
    coords.push([+lon.toFixed(6), +lat.toFixed(6)]);
    t.push(+(s + 1).toFixed(2)); // la traza empieza 1 s después del inicio del video
    alt.push(+(s < 10 ? s * 6 : s > dur - 8 ? (dur - s) * 7.5 : 60 + 6 * Math.sin(s / 4)).toFixed(1));
  }
  for (let i = 0; i < coords.length; i++) {
    const a = coords[Math.max(0, i - 1)], b = coords[Math.min(coords.length - 1, i + 1)];
    const dx = (b[0] - a[0]) * k * 111320, dy = (b[1] - a[1]) * 110540;
    const dt = t[Math.min(coords.length - 1, i + 1)] - t[Math.max(0, i - 1)] || 1;
    hdg.push(Math.round((Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360));
    spd.push(+(Math.hypot(dx, dy) / dt).toFixed(1));
  }
  return { type: 'FeatureCollection', schema: esquema, features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords },
    properties: { utc_start: '2026-01-15T15:00:01.000Z', t, alt_rel: alt, alt_abs: alt.map((v) => +(v + 120).toFixed(1)), hdg, spd, gap_after: gap } }] };
}

export function metadataSintetica(id, trazaTxt, video, opc = {}) {
  const tr = JSON.parse(trazaTxt), c = tr.features[0].geometry.coordinates;
  const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  return {
    schema: opc.esquema || 'vg-dronevideo-meta/1.0', id,
    titulo: opc.titulo || 'Recorrido sintético de demostración',
    descripcion: 'Datos sintéticos generados para pruebas. No corresponde a un vuelo real.',
    fecha_utc: '2026-01-15T15:00:00.000Z', zona_horaria: 'America/Guatemala', unidad_responsable: 'Unidad de ejemplo',
    dron: { modelo: 'Sintético' },
    video: { archivo: 'video.mp4', duracion_s: video.duracion, fps: 30, ancho: 640, alto: 360, bytes: video.bytes, sha256: video.sha256, inicio_s: 0.5, fin_s: Math.min(video.duracion, 59.5) },
    traza: { archivo: 'traza.geojson', sha256: crypto.createHash('sha256').update(trazaTxt).digest('hex'), puntos: c.length, hz_origen: 30, hz_publicado: 1, t_offset_s: 0 },
    crs: 'OGC:CRS84', bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], distancia_m: 1500, alt_rel_media_m: 55,
    generador: { herramienta: 'generar-muestra.mjs', version: '1.0.0', fecha: '2026-01-15T16:00:00.000Z' },
    revision: { estado: 'aprobado', fecha: '2026-01-16' }, licencia: 'Todos los derechos reservados'
  };
}

export function infoVideo(ruta) {
  if (!fs.existsSync(ruta)) return { duracion: 60, bytes: null, sha256: null };
  const b = fs.readFileSync(ruta);
  return { duracion: 60, bytes: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2] || 'demo-sintetico';
  const dir = path.join(RAIZ, 'muestras/videos', id);
  fs.mkdirSync(dir, { recursive: true });
  const trazaTxt = JSON.stringify(trazaSintetica());
  fs.writeFileSync(path.join(dir, 'traza.geojson'), trazaTxt);
  const meta = metadataSintetica(id, trazaTxt, infoVideo(path.join(dir, 'video.mp4')));
  fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify(meta, null, 2) + '\n');
  // cobertura para la demo: rectángulo alrededor de la traza con margen; `ruta` = link del visor
  const [x0, y0, x1, y1] = meta.bbox, m = 0.0006;
  const cob = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { titulo: meta.titulo, ruta: 'index.html?id=' + id },
    geometry: { type: 'Polygon', coordinates: [[[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m], [x0 - m, y0 - m]]] } }] };
  fs.writeFileSync(path.join(RAIZ, 'muestras/cobertura-demo.geojson'), JSON.stringify(cob) + '\n');
  console.log('Muestra sintética en', dir, '(id ' + id + ')');
}
