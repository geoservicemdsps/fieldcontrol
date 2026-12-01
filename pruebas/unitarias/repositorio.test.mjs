// Pruebas del repositorio: configuración aplicada (CSP/_headers), dependencias verificadas,
// reglas de código seguro y ausencia de términos prohibidos (lista codificada en ROT13).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { aplicar, cargarConfig, cspPagina, cspCabecera } from '../../herramientas/aplicar-config.mjs';
import { verificar } from '../../herramientas/verificar-vendor.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

test('config.js aplicada: CSP de páginas y _headers coherentes', () => {
  assert.deepEqual(aplicar(RAIZ, true), []);
  const cfg = cargarConfig(RAIZ);
  assert.ok(leer('index.html').includes(cspPagina(cfg, 'visor')));
  assert.ok(leer('_headers').includes(cspCabecera(cfg)));
});

test('CSP: sin unsafe-inline/eval; medios solo hacia el origen configurado; frame-ancestors en cabecera', () => {
  const cfg = cargarConfig(RAIZ), o = new URL(cfg.BASE_MEDIOS).origin;
  const c = cspPagina(cfg, 'visor');
  assert.doesNotMatch(c + cspCabecera(cfg), /unsafe-inline|unsafe-eval|\*/);
  assert.match(c, new RegExp("connect-src " + o + "(;|$)"));
  assert.match(c, new RegExp("media-src " + o + "(;|$)"));
  assert.match(cspCabecera(cfg), /frame-ancestors 'self'/);
});

test('config.js: base https, nombre en un solo lugar', () => {
  const cfg = cargarConfig(RAIZ);
  assert.equal(new URL(cfg.BASE_MEDIOS).protocol, 'https:');
  assert.ok(cfg.NOMBRE.length > 0);
  assert.ok(Object.isFrozen(cfg) && Object.isFrozen(cfg.LIMITES));
});

test('Leaflet vendorizado con SHA-256 verificado', () => { assert.deepEqual(verificar(RAIZ), []); });

function archivosVersionados() {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: RAIZ, encoding: 'utf8' }).split('\n').filter(Boolean);
}

test('código propio: sin innerHTML/insertAdjacentHTML/document.write/eval/new Function', () => {
  const propios = archivosVersionados().filter((f) => /^src\/.*\.js$/.test(f));
  assert.ok(propios.length >= 4);
  for (const f of propios) {
    const s = leer(f);
    assert.doesNotMatch(s, /\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\s*\(|setTimeout\s*\(\s*['"]/, f);
  }
});

test('HTML: sin scripts ni estilos en línea, sin manejadores on*', () => {
  for (const f of ['index.html', 'demo-incrustado.html']) {
    const s = leer(f);
    assert.doesNotMatch(s, /<script(?![^>]*\bsrc=)[^>]*>/i, f);
    assert.doesNotMatch(s, /\sstyle=|<style/i, f);
    assert.doesNotMatch(s, /\son[a-z]+=/i, f);
  }
});

const rot13 = (s) => s.replace(/[a-z]/gi, (c) => String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26));
// Términos que no deben aparecer en el repositorio (codificados para que este archivo no los contenga).
const PROHIBIDOS = ['zhavpvcny', 'fna crqeb fhyn', 'trbcbegny', 'arkgtvf', 'nypnyqvn'].map(rot13);
// Únicas apariciones admitidas de la sigla: identificadores de esquema heredado y el dominio de medios configurado.
const SIGLA = rot13('fcf');
const PERMITIDOS = [new RegExp('\\b' + SIGLA + '-dronevideo-meta/1\\.0\\b', 'g'), new RegExp('\\b' + SIGLA + '-dronetrack/1\\.0\\b', 'g'), new RegExp('fotos360\\.mdm' + SIGLA + '\\.com', 'g')];

test('sin referencias prohibidas ni correos personales en archivos versionados', () => {
  const textos = archivosVersionados().filter((f) => !/^vendor\//.test(f) && !/\.(png|jpg|mp4)$/.test(f));
  for (const f of textos) {
    let s = leer(f);
    const bajo = s.toLowerCase();
    for (const p of PROHIBIDOS) assert.ok(!bajo.includes(p), f + ' contiene un término prohibido');
    for (const r of PERMITIDOS) s = s.replace(r, '');
    assert.doesNotMatch(s, new RegExp(SIGLA, 'i'), f + ' contiene la sigla prohibida');
    assert.doesNotMatch(s, /(?<![:\w.%+-])[A-Za-z0-9._%+-]+@(?!anthropic\.com)[A-Za-z0-9.-]+\.[a-z]{2,}/, f + ' contiene un correo');
  }
});
