// Pruebas unitarias del núcleo: parámetros, URL, esquemas vg/heredados, validación hostil, interpolación, SHA-256.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { trazaSintetica, metadataSintetica } from '../../herramientas/generar-muestra.mjs';

const require = createRequire(import.meta.url);
const N = require('../../src/nucleo.js');
const BASE = 'https://medios.ejemplo.com/videos/';

function muestra(esquemaT, esquemaM) {
  const tr = trazaSintetica({ esquema: esquemaT });
  const txt = JSON.stringify(tr);
  const meta = metadataSintetica('demo-1', txt, { duracion: 60, bytes: 1000, sha256: 'a'.repeat(64) }, { esquema: esquemaM });
  return { tr, txt, meta };
}
const clonar = (o) => JSON.parse(JSON.stringify(o));
const LEG_T = N.ESQUEMAS_TRAZA[1], LEG_M = N.ESQUEMAS_META[1];

describe('parámetros e ID', () => {
  test('acepta id válido y embed=1', () => {
    assert.deepEqual(N.leerParametros('?id=abc_DEF-123&embed=1'), { ok: true, id: 'abc_DEF-123', embed: true });
    assert.equal(N.leerParametros('?id=x').embed, false);
    assert.equal(N.leerParametros('?id=x&embed=true').embed, false);
  });
  test('rechaza id ausente, repetido, largo o con caracteres no permitidos', () => {
    for (const q of ['', '?embed=1', '?id=a&id=b', '?id=' + 'a'.repeat(65), '?id=../x', '?id=a%2Fb', '?id=a b', '?id=', '?id=%00', '?id=ñ', '?id=a.b'])
      assert.equal(N.leerParametros(q).ok, false, q);
  });
  test('ignora parámetros de URL de medios (nunca se usan)', () => {
    const p = N.leerParametros('?id=ok&base=https://malo.example/&src=https://malo.example/v.mp4');
    assert.equal(p.ok, true);
    assert.deepEqual(Object.keys(p).sort(), ['embed', 'id', 'ok']);
  });
});

describe('base de medios y URL derivadas', () => {
  test('deriva las cuatro URL bajo la base', () => {
    const u = N.urlsRecorrido(BASE, 'r1');
    assert.equal(u.video, BASE + 'r1/video.mp4');
    assert.equal(u.traza, BASE + 'r1/traza.geojson');
    assert.equal(u.metadata, BASE + 'r1/metadata.json');
    assert.equal(u.poster, BASE + 'r1/poster.jpg');
    assert.equal(u.origen, 'https://medios.ejemplo.com');
  });
  test('rechaza bases inseguras', () => {
    for (const b of ['http://medios.ejemplo.com/videos/', 'https://u:p@medios.ejemplo.com/videos/', 'https://medios.ejemplo.com/videos', 'https://medios.ejemplo.com/videos/?x=1', 'javascript:alert(1)//', 'ftp://x/'])
      assert.throws(() => N.validarBase(b), b);
  });
  test('http solo en loopback (pruebas locales)', () => {
    assert.doesNotThrow(() => N.validarBase('http://127.0.0.1:8812/videos/'));
    assert.throws(() => N.validarBase('http://10.0.0.1/videos/'));
  });
  test('ID hostil no puede salir de la carpeta', () => {
    for (const id of ['..', '../x', 'a/b', '%2e%2e', 'a?b', 'a#b']) assert.throws(() => N.urlsRecorrido(BASE, id), id);
  });
});

describe('metadata (vg y heredado)', () => {
  test('acepta vg-dronevideo-meta/1.0', () => {
    const { meta } = muestra();
    const m = N.validarMetadata(meta, 'demo-1');
    assert.equal(m.schema, 'vg-dronevideo-meta/1.0');
    assert.equal(m.esquemaHeredado, false);
    assert.equal(m.aprobado, true);
    assert.equal(m.video.inicio_s, 0.5);
    assert.equal(m.video.fin_s, 59.5);
    assert.match(m.traza.sha256, /^[0-9a-f]{64}$/);
    assert.equal(Object.getPrototypeOf(m), null);
  });
  test('acepta el esquema heredado', () => {
    const { meta } = muestra(undefined, LEG_M);
    const m = N.validarMetadata(meta, 'demo-1');
    assert.equal(m.esquemaHeredado, true);
  });
  test('rechaza esquema desconocido, id distinto o no válido', () => {
    const { meta } = muestra();
    assert.throws(() => N.validarMetadata({ ...meta, schema: 'otro/1.0' }, 'demo-1'));
    assert.throws(() => N.validarMetadata(meta, 'otro-id'));
    assert.throws(() => N.validarMetadata({ ...meta, id: '../x' }));
    assert.throws(() => N.validarMetadata([], 'x'));
    assert.throws(() => N.validarMetadata(null, 'x'));
  });
  test('rango inicio/fin incoherente', () => {
    const { meta } = muestra();
    const a = clonar(meta); a.video.inicio_s = 30; a.video.fin_s = 10;
    assert.throws(() => N.validarMetadata(a, 'demo-1'));
    const b = clonar(meta); b.video.fin_s = 500;
    assert.throws(() => N.validarMetadata(b, 'demo-1'));
  });
  test('t_offset_s fuera de rango o de tipo incorrecto', () => {
    const { meta } = muestra();
    for (const v of ['5', 1e9, NaN, {}]) { const x = clonar(meta); x.traza.t_offset_s = v; if (Number.isNaN(v)) x.traza.t_offset_s = 'NaN'; assert.throws(() => N.validarMetadata(x, 'demo-1'), String(v)); }
  });
  test('textos hostiles: control/bidi eliminados, longitud recortada, tipos erróneos ignorados', () => {
    const { meta } = muestra();
    const x = clonar(meta);
    x.titulo = '<img src=x onerror=alert(1)>‮\u0000' + 'x'.repeat(5000);
    x.unidad_responsable = 42; x.licencia = ['a']; x.revision = { estado: 'aprobado', fecha: '2026-99-99' };
    x.video.sha256 = 'XYZ'; x.bbox = [1, 2, 'a', 4];
    const m = N.validarMetadata(x, 'demo-1');
    assert.ok(m.titulo.length <= 160);
    assert.ok(!/[\u0000‮]/.test(m.titulo));
    assert.equal(m.unidad_responsable, null);
    assert.equal(m.licencia, null);
    assert.equal(m.aprobado, false);
    assert.equal(m.video.sha256, null);
    assert.equal(m.bbox, null);
  });
  test('contaminación de prototipo descartada por parsearJSON', () => {
    const o = N.parsearJSON('{"__proto__":{"contaminado":1},"constructor":{"prototype":{"x":1}},"a":1}');
    assert.equal(({}).contaminado, undefined);
    assert.equal(o.a, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(o, '__proto__'), false);
  });
  test('parsearJSON rechaza UTF-8 inválido', () => {
    assert.throws(() => N.parsearJSON(new Uint8Array([0x7b, 0xff, 0x7d])));
  });
});

describe('traza (vg y heredado)', () => {
  test('acepta vg-dronetrack/1.0 y heredado', () => {
    for (const e of ['vg-dronetrack/1.0', LEG_T]) {
      const tr = N.validarTraza(trazaSintetica({ esquema: e }));
      assert.ok(tr.n > 50);
      assert.equal(tr.gap_after.length, 1);
      assert.ok(tr.t instanceof Float64Array);
    }
  });
  test('longitudes distintas entre arreglos paralelos', () => {
    for (const k of ['t', 'alt_rel', 'spd', 'hdg']) {
      const o = trazaSintetica(); o.features[0].properties[k].pop();
      assert.throws(() => N.validarTraza(o), /longitud/, k);
    }
  });
  test('valores no numéricos, no finitos o fuera de rango', () => {
    const casos = [
      (p) => { p.t[3] = '3'; }, (p) => { p.t[3] = null; }, (p) => { p.spd[1] = -1; }, (p) => { p.hdg[1] = 400; },
      (p) => { p.alt_rel[2] = 1e9; }, (p) => { p.t[5] = 1; }, (p) => { p.gap_after = [999]; }, (p) => { p.gap_after = [5, 2]; },
      (p) => { p.gap_after = ['1']; }, (p) => { p.utc_start = 'ayer'; }, (p) => { p.gap_after = 'x'; }
    ];
    for (const c of casos) { const o = trazaSintetica(); c(o.features[0].properties); assert.throws(() => N.validarTraza(o)); }
  });
  test('coordenadas hostiles', () => {
    const casos = [[200, 10], [10, -95], ['1', 2], [1], [1, 2, 3, 4], null, [NaN, 1]];
    for (const c of casos) { const o = trazaSintetica(); o.features[0].geometry.coordinates[4] = c; assert.throws(() => N.validarTraza(o), JSON.stringify(c)); }
  });
  test('estructura inválida', () => {
    const base = trazaSintetica();
    assert.throws(() => N.validarTraza({ ...base, type: 'Feature' }));
    assert.throws(() => N.validarTraza({ ...base, schema: 'x' }));
    assert.throws(() => N.validarTraza({ ...base, features: [] }));
    assert.throws(() => N.validarTraza({ ...base, features: [base.features[0], base.features[0]] }));
    const o = clonar(base); o.features[0].geometry.type = 'Polygon'; assert.throws(() => N.validarTraza(o));
    const p = clonar(base); delete p.features[0].properties; assert.throws(() => N.validarTraza(p));
  });
  test('límite de vértices y de huecos', () => {
    assert.throws(() => N.validarTraza(trazaSintetica(), { maxVertices: 10 }), /límite/);
    const o = trazaSintetica(); o.features[0].properties.gap_after = [1, 2, 3];
    assert.throws(() => N.validarTraza(o, { maxHuecos: 2 }), /huecos/);
  });
  test('recuadro permitido opcional', () => {
    assert.throws(() => N.validarTraza(trazaSintetica(), { bbox: [0, 0, 1, 1] }), /área/);
    assert.doesNotThrow(() => N.validarTraza(trazaSintetica(), { bbox: [-88, 14, -86, 15] }));
  });
  test('campos opcionales ausentes (alt_rel, spd, hdg)', () => {
    const o = trazaSintetica(); const p = o.features[0].properties;
    delete p.alt_rel; delete p.spd; p.hdg = null; delete p.gap_after; delete p.utc_start;
    const tr = N.validarTraza(o);
    assert.equal(tr.alt, null); assert.equal(tr.spd, null); assert.equal(tr.hdg, null);
    const P = N.prepararTraza(tr);
    assert.ok(Number.isFinite(N.estadoEn(P, 10).hdg));
    assert.equal(N.estadoEn(P, 10).epoch, null);
  });
  test('aplicarDesfase desplaza t sin valores negativos', () => {
    const tr = N.validarTraza(trazaSintetica());
    const t0 = tr.t[0];
    N.aplicarDesfase(tr, -5);
    assert.equal(tr.t[0], 0);
    assert.ok(t0 - 5 < 0);
  });
});

describe('interpolación', () => {
  function simple() {
    return N.prepararTraza(N.validarTraza({ type: 'FeatureCollection', schema: 'vg-dronetrack/1.0', features: [{ type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[0, 0], [0, 0.001], [0.001, 0.001], [0.002, 0.001], [0.003, 0.001]] },
      properties: { utc_start: '2026-01-01T00:00:00Z', t: [0, 10, 20, 30, 40], alt_rel: [0, 10, 20, 30, 40], spd: [1, 2, 3, 4, 5], hdg: [0, 350, 90, 90, 90], gap_after: [2] } }] }));
  }
  test('lineal en posición, altura y velocidad', () => {
    const P = simple(), e = N.estadoEn(P, 5);
    assert.equal(e.i, 0); assert.ok(Math.abs(e.lat - 0.0005) < 1e-12); assert.equal(e.alt, 5); assert.equal(e.spd, 1.5);
    assert.equal(e.epoch, Date.parse('2026-01-01T00:00:05Z'));
  });
  test('rumbo por arco corto (350° → 90° pasa por 0°)', () => {
    const P = simple(), e = N.estadoEn(P, 15);
    assert.ok(Math.abs(e.hdg - 40) < 1e-9, String(e.hdg));
  });
  test('hueco GPS: se queda en el último punto válido', () => {
    const P = simple(), e = N.estadoEn(P, 25);
    assert.equal(e.sinGps, true); assert.equal(e.lon, 0.001); assert.equal(e.spd, null);
  });
  test('antes del inicio y después del fin', () => {
    const P = simple();
    assert.equal(N.estadoEn(P, -3).i, 0); assert.equal(N.estadoEn(P, -3).fuera, true);
    assert.equal(N.estadoEn(P, 99).i, 4); assert.equal(N.estadoEn(P, 99).lon, 0.003);
    assert.equal(N.estadoEn(P, NaN).i, 0);
  });
  test('búsqueda binaria coincide con búsqueda lineal (saltos aleatorios)', () => {
    const tr = N.validarTraza(trazaSintetica()), P = N.prepararTraza(tr);
    for (let k = 0; k < 2000; k++) {
      const t = Math.random() * 70 - 5;
      let lin = 0; for (let i = 0; i < tr.n; i++) if (tr.t[i] <= t) lin = i;
      if (t >= tr.t[tr.n - 1]) lin = tr.n - 1;
      assert.equal(N.indice(P, t), lin, 't=' + t);
    }
  });
  test('Δt grande sin gap_after también se trata como hueco', () => {
    const P = N.prepararTraza(N.validarTraza({ type: 'FeatureCollection', schema: 'vg-dronetrack/1.0', features: [{ type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1e-4], [0, 2e-4], [0, 3e-4], [0, 4e-4]] }, properties: { t: [0, 1, 2, 12, 13] } }] }));
    assert.equal(P.gap[2], 1);
    assert.deepEqual(N.tramos(P).huecos, [[2, 3]]);
  });
  test('tiempoMasCercano proyecta sobre el tramo', () => {
    const P = simple();
    assert.ok(Math.abs(N.tiempoMasCercano(P, 0.00001, 0.0005) - 5) < 0.1);
    assert.ok(Math.abs(N.tiempoMasCercano(P, 0.0025, 0.0011) - 35) < 0.1);
    assert.equal(N.tiempoMasCercano(P, 0.01, 0.001), 40);
  });
});

describe('gráfico y utilidades', () => {
  test('muestrearSerie: máximo por columna y relleno continuo', () => {
    const s = N.muestrearSerie([0, 1, 2, 10], [1, 5, 3, 7], 0, 10, 10);
    assert.equal(s[0], 1); assert.equal(s[1], 5); assert.equal(s[2], 3);
    assert.ok(s[5] > 3 && s[5] < 7);
    assert.ok(Number.isNaN(N.muestrearSerie([0], [1], 0, 0, 5)[0]));
  });
  test('topeEje', () => { assert.equal(N.topeEje(61, 20, 20), 80); assert.equal(N.topeEje(-Infinity, 10, 10), 10); });
  test('mmss', () => { assert.equal(N.mmss(0), '0:00'); assert.equal(N.mmss(61.9), '1:01'); assert.equal(N.mmss(3725), '1:02:05'); assert.equal(N.mmss(-4), '0:00'); });
  test('fechas locales', () => {
    assert.match(N.fechaLocal('2026-11-13T15:54:19.000Z', 'America/Guatemala'), /13 de noviembre de 2026.*09:54/);
    assert.match(N.fechaCorta('2026-11-20'), /20.*nov.*2026/);
    assert.equal(N.fechaLocal(null, 'UTC'), null);
  });
  test('limitarFrecuencia ≤ hz', () => {
    let reloj = 0, n = 0;
    const f = N.limitarFrecuencia(() => { n++; }, 15, () => reloj);
    for (; reloj < 1000; reloj += 1) f();
    assert.ok(n <= 15, String(n));
    f(true); assert.equal(n <= 16, true);
  });
  test('rangoReproduccion', () => {
    const m = N.validarMetadata(muestra().meta, 'demo-1');
    assert.deepEqual(N.rangoReproduccion(m, 60), [0.5, 59.5]);
    assert.deepEqual(N.rangoReproduccion(m, 30), [0.5, 30]);
    assert.deepEqual(N.rangoReproduccion(null, 12), [0, 12]);
  });
});

describe('SHA-256 y lectura con límites', () => {
  test('SHA-256 incremental = node:crypto (tamaños y trozos variados)', () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 1000, 70000]) {
      const b = crypto.randomBytes(n);
      const h = N.crearSha256();
      for (let o = 0; o < n;) { const k = 1 + Math.floor(Math.random() * 97); h.actualizar(b.subarray(o, o + k)); o += k; }
      assert.equal(h.hex(), crypto.createHash('sha256').update(b).digest('hex'), 'n=' + n);
    }
  });
  test('sha256Hex (WebCrypto)', async () => {
    assert.equal(await N.sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  test('leerConLimite corta por bytes reales aunque Content-Length mienta', async () => {
    const r = new Response(new Uint8Array(2000), { headers: { 'content-length': '10' } });
    await assert.rejects(N.leerConLimite(r, 1000), /grande/);
    const ok = await N.leerConLimite(new Response(new Uint8Array(500)), 1000);
    assert.equal(ok.byteLength, 500);
    await assert.rejects(N.leerConLimite(new Response('x', { status: 404 }), 1000), /404/);
    await assert.rejects(N.leerConLimite(new Response('x', { headers: { 'content-length': '5000' } }), 1000), /grande/);
  });
  test('la traza modificada no coincide con el SHA-256 de metadata', async () => {
    const { txt, meta } = muestra();
    assert.equal(await N.sha256Hex(new TextEncoder().encode(txt)), meta.traza.sha256);
    assert.notEqual(await N.sha256Hex(new TextEncoder().encode(txt.replace('14.45', '14.46'))), meta.traza.sha256);
  });
});
