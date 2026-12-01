// Pruebas E2E con Playwright (Chromium). Ejecutar: node --test pruebas/e2e/
// Levanta herramientas/servidor.py (sitio y medios en orígenes distintos, Range + CORS) con medios
// SINTÉTICOS generados en pruebas/e2e/salida/. Las teselas de Esri se sustituyen por imágenes locales.
// Capturas: si VISOR_MUESTRA_REAL apunta a una carpeta con metadata.json y traza.geojson reales, se usan
// SOLO para las capturas locales (capturas/, no versionadas) con un video sintético de la misma duración.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { trazaSintetica, metadataSintetica } from '../../herramientas/generar-muestra.mjs';

const require = createRequire(import.meta.url);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SALIDA = path.join(RAIZ, 'pruebas/e2e/salida');
// Ruta de la base de medios tomada de config.js (p. ej. /fotos360/videos/), para que la prueba siga a la configuración.
const RUTA_BASE = new URL(fs.readFileSync(new URL('../../config.js', import.meta.url), 'utf8').match(/BASE_MEDIOS:\s*'([^']+)'/)[1]).pathname;
const MEDIOS = path.join(SALIDA, 'medios', RUTA_BASE);
const CAPTURAS = path.join(RAIZ, 'capturas');
const P_SITIO = 8821, P_MEDIOS = 8822;
const SITIO = 'http://127.0.0.1:' + P_SITIO, ORIGEN_MEDIOS = 'http://127.0.0.1:' + P_MEDIOS;
const TESELAS = { calles: fs.readFileSync(path.join(RAIZ, 'pruebas/e2e/teselas/calles.png')), imagen: fs.readFileSync(path.join(RAIZ, 'pruebas/e2e/teselas/imagen.png')) };

function cargarPlaywright() {
  try { return require('playwright'); } catch (_) { /* global */ }
  const g = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
  for (const c of [path.join(g, 'playwright'), '/opt/npm-tools/node_modules/playwright']) { try { return require(c); } catch (_) { /* siguiente */ } }
  throw new Error('Playwright no está instalado');
}
const { chromium } = cargarPlaywright();
let servidor, navegador, real = null;

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
function escribirRecorrido(id, { esquemaT, esquemaM, video = true, traza = true, alterar = false, videoSrc } = {}) {
  const dir = path.join(MEDIOS, id);
  fs.mkdirSync(dir, { recursive: true });
  const txt = JSON.stringify(trazaSintetica({ esquema: esquemaT }));
  const vb = fs.readFileSync(videoSrc || path.join(SALIDA, 'video-60.mp4'));
  const meta = metadataSintetica(id, txt, { duracion: 60, bytes: vb.length, sha256: sha(vb) }, { esquema: esquemaM, titulo: 'Recorrido ' + id });
  if (video) { fs.writeFileSync(path.join(dir, 'video.mp4'), vb); fs.copyFileSync(path.join(SALIDA, 'poster.jpg'), path.join(dir, 'poster.jpg')); }
  if (traza) fs.writeFileSync(path.join(dir, 'traza.geojson'), alterar ? txt.replace('"t":[1,', '"t":[1.5,') : txt);
  fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify(meta));
  return meta;
}

before(async () => {
  fs.rmSync(path.join(SALIDA, 'medios'), { recursive: true, force: true });
  fs.mkdirSync(MEDIOS, { recursive: true });
  const v60 = path.join(SALIDA, 'video-60.mp4');
  if (!fs.existsSync(v60)) execFileSync('bash', [path.join(RAIZ, 'herramientas/generar-video.sh'), v60, '60'], { cwd: RAIZ, stdio: 'ignore' });
  escribirRecorrido('demo-sintetico');
  escribirRecorrido('heredado', { esquemaT: 'sps-dronetrack/1.0', esquemaM: 'sps-dronevideo-meta/1.0' });
  escribirRecorrido('sin-video', { video: false });
  escribirRecorrido('traza-alterada', { alterar: true });
  escribirRecorrido('sin-traza', { traza: false });
  // muestra real (solo capturas locales)
  const dirReal = process.env.VISOR_MUESTRA_REAL;
  if (dirReal && fs.existsSync(path.join(dirReal, 'metadata.json'))) {
    const meta = JSON.parse(fs.readFileSync(path.join(dirReal, 'metadata.json'), 'utf8'));
    const dur = Math.ceil(meta.video.duracion_s);
    const vr = path.join(SALIDA, 'video-real-' + dur + '.mp4');
    if (!fs.existsSync(vr)) execFileSync('bash', [path.join(RAIZ, 'herramientas/generar-video.sh'), vr, String(dur)], { cwd: RAIZ, stdio: 'ignore' });
    const d = path.join(MEDIOS, meta.id);
    fs.mkdirSync(d, { recursive: true });
    fs.copyFileSync(path.join(dirReal, 'metadata.json'), path.join(d, 'metadata.json'));
    fs.copyFileSync(path.join(dirReal, 'traza.geojson'), path.join(d, 'traza.geojson'));
    fs.copyFileSync(vr, path.join(d, 'video.mp4'));
    real = meta;
  }
  servidor = spawn('python3', [path.join(RAIZ, 'herramientas/servidor.py'), '--sitio', RAIZ, '--medios', path.join(SALIDA, 'medios'), '--puerto', String(P_SITIO), '--puerto-medios', String(P_MEDIOS)], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res, rej) => { servidor.stdout.on('data', (d) => { if (String(d).includes('LISTO')) res(); }); servidor.on('exit', rej); setTimeout(() => rej(new Error('servidor no arrancó')), 8000); });
  navegador = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
});
after(async () => { if (navegador) await navegador.close(); if (servidor) servidor.kill(); });

/** Abre una página con teselas sustitutas y registro de consola, CSP y peticiones. */
async function abrir(ruta, { ancho = 1280, alto = 720, escala = 1, movil = false, ruteo } = {}) {
  const ctx = await navegador.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: escala, isMobile: movil, hasTouch: movil, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const reg = { errores: [], csp: [], peticiones: [], teselas: [] };
  await ctx.route('https://server.arcgisonline.com/**', (r) => {
    const u = r.request().url();
    const tipo = u.includes('World_Imagery') ? 'imagen' : 'calles';
    reg.teselas.push(tipo);
    r.fulfill({ status: 200, contentType: 'image/png', body: TESELAS[tipo] });
  });
  if (ruteo) await ruteo(ctx);
  await ctx.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => { (window.__csp = window.__csp || []).push(e.violatedDirective + ' ' + e.blockedURI); }); });
  page.on('console', (m) => { if (m.type() === 'error') reg.errores.push(m.text()); });
  page.on('pageerror', (e) => reg.errores.push('pageerror: ' + e.message));
  page.on('request', (q) => reg.peticiones.push(q.url()));
  await page.goto(SITIO + '/' + ruta);
  return { page, ctx, reg };
}
const listo = (page) => page.waitForFunction(() => document.documentElement.dataset.listo, null, { timeout: 15000 });
const videoListo = (page) => page.waitForFunction(() => window.__visor && window.__visor.videoOk, null, { timeout: 15000 });
async function cspPagina(page) { return page.evaluate(() => window.__csp || []); }
const sinErrores = (reg, permitidos = []) => reg.errores.filter((e) => !permitidos.some((p) => e.includes(p)));
async function estadoMapa(page) {
  return page.evaluate(() => {
    const V = window.__visor, v = document.getElementById('video'), ll = V.dron.getLatLng();
    const e = window.VisorNucleo.estadoEn(V.P, v.currentTime);
    return { t: v.currentTime, lat: ll.lat, lon: ll.lng, elat: e.lat, elon: e.lon, cursor: document.getElementById('grafCursor').style.transform };
  });
}

test('carga, metadatos, integridad y sin errores de consola ni CSP', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=demo-sintetico');
  await listo(page); await videoListo(page);
  await page.waitForFunction(() => /verificada/.test(document.getElementById('pieIntegridad').textContent), null, { timeout: 10000 });
  assert.equal(await page.textContent('#titulo'), 'Recorrido demo-sintetico');
  assert.match(await page.textContent('#fecha'), /15 de enero de 2026.*09:00.*hora local/);
  assert.match(await page.textContent('#pieAprobado'), /^Aprobado 16 ene/);
  assert.match(await page.textContent('#pieUnidad'), /Unidad de ejemplo/);
  assert.match(await page.textContent('#pieIntegridad'), /verificada \(SHA-256\)/);
  assert.equal(await page.isVisible('#grafico'), true);
  assert.equal(await page.isVisible('.controles .tiempo'), true);
  assert.deepEqual(await page.evaluate(() => window.__visor.rango), [0.5, 59.5]);
  // sin fila de telemetría bajo el video
  assert.equal(await page.locator('.col-video').getByText(/km\/h|Alt\./).count(), 0);
  // solo consulta: sin enlaces de descarga ni controles nativos
  assert.equal(await page.locator('a[download], video[controls]').count(), 0);
  // peticiones solo a sitio, medios y teselas
  for (const u of reg.peticiones) assert.ok(u.startsWith(SITIO) || u.startsWith(ORIGEN_MEDIOS) || u.startsWith('https://server.arcgisonline.com') || u.startsWith('data:'), u);
  assert.deepEqual(sinErrores(reg), []);
  assert.deepEqual(await cspPagina(page), []);
  await ctx.close();
});

test('sincronía video-traza-gráfico y saltos desde traza y gráfico', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=demo-sintetico');
  await listo(page); await videoListo(page);
  await page.click('#btnPlay');
  await page.waitForTimeout(2200);
  const usaRvfc = await page.evaluate(() => typeof document.getElementById('video').requestVideoFrameCallback === 'function');
  const c0 = await page.evaluate(() => ({ ...window.__visor.contador }));
  await page.waitForTimeout(2000);
  const c1 = await page.evaluate(() => ({ ...window.__visor.contador }));
  await page.click('#btnPlay');
  await page.waitForTimeout(300);
  const e = await estadoMapa(page);
  assert.ok(e.t > 3, 'el video avanzó: ' + e.t);
  assert.ok(Math.abs(e.lat - e.elat) < 1e-7 && Math.abs(e.lon - e.elon) < 1e-7, 'marcador = posición interpolada');
  assert.match(e.cursor, /translateX\(\d/);
  assert.ok(usaRvfc, 'requestVideoFrameCallback disponible');
  assert.ok(c1.actualizaciones - c0.actualizaciones <= 2 * 15 + 2, 'actualizaciones ≤ 15 Hz: ' + (c1.actualizaciones - c0.actualizaciones));
  // salto desde la traza: clic sobre el vértice con t = 20 s
  const pt = await page.evaluate(() => {
    const V = window.__visor, tr = V.P.tr; let i = 0; while (tr.t[i] < 20) i++;
    V.mapa.setView([tr.lat[i], tr.lon[i]], 18, { animate: false });
    const p = V.mapa.latLngToContainerPoint([tr.lat[i], tr.lon[i]]), r = document.getElementById('mapa').getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y, t: tr.t[i] };
  });
  await page.mouse.move(pt.x, pt.y); await page.waitForTimeout(150);
  assert.match(await page.textContent('.tip-traza'), /clic para ir/);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForFunction((t) => Math.abs(document.getElementById('video').currentTime - t) < 0.6, pt.t, { timeout: 5000 });
  // salto desde el gráfico a t = 40 s
  const g = await page.evaluate(() => { const r = document.getElementById('grafLienzo').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const [ini, fin] = await page.evaluate(() => window.__visor.rango);
  const x = g.x + 34 + (40 - ini) / (fin - ini) * (g.w - 74);
  await page.mouse.click(x, g.y + g.h / 2);
  await page.waitForFunction(() => Math.abs(document.getElementById('video').currentTime - 40) < 0.5, null, { timeout: 5000 });
  const e2 = await estadoMapa(page);
  assert.ok(Math.abs(e2.lat - e2.elat) < 1e-7, 'marcador sigue al salto del gráfico');
  assert.match(await page.getAttribute('#grafico', 'aria-valuetext'), /^0:39 de 0:59$/);
  assert.deepEqual(sinErrores(reg), []);
  assert.deepEqual(await cspPagina(page), []);
  await ctx.close();
});

test('teclado: Espacio, flechas ±5 s, Mayús ±1 s, S, F y ESC', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=demo-sintetico');
  await listo(page); await videoListo(page);
  await page.evaluate(() => { document.getElementById('video').currentTime = 20; document.body.focus(); });
  await page.waitForTimeout(200);
  const t = () => page.evaluate(() => document.getElementById('video').currentTime);
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  assert.ok(Math.abs(await t() - 25) < 0.05);
  await page.keyboard.press('Shift+ArrowLeft'); await page.waitForTimeout(150);
  assert.ok(Math.abs(await t() - 24) < 0.05);
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
  assert.ok(Math.abs(await t() - 19) < 0.05);
  await page.keyboard.press(' '); await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => document.getElementById('video').paused), false);
  assert.equal(await page.getAttribute('#btnPlay', 'aria-label'), 'Pausar (Espacio)');
  await page.keyboard.press(' '); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.getElementById('video').paused), true);
  assert.equal(await page.getAttribute('#btnSeguir', 'aria-pressed'), 'true');
  await page.keyboard.press('s');
  assert.equal(await page.getAttribute('#btnSeguir', 'aria-pressed'), 'false');
  await page.keyboard.press('S');
  assert.equal(await page.getAttribute('#btnSeguir', 'aria-pressed'), 'true');
  await page.keyboard.press('f'); await page.waitForTimeout(400);
  const enFull = await page.evaluate(() => document.fullscreenElement && document.fullscreenElement.id);
  if (enFull) { assert.equal(enFull, 'app'); await page.keyboard.press('Escape'); await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); }
  // gráfico como deslizador accesible
  await page.focus('#grafico');
  const antes = await t();
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  assert.ok(Math.abs(await t() - antes - 5) < 0.1);
  // etiquetas accesibles en todos los botones
  const sinEtiqueta = await page.evaluate(() => Array.from(document.querySelectorAll('button, a')).filter((b) => b.offsetParent && !(b.getAttribute('aria-label') || b.textContent.trim())).length);
  assert.equal(sinEtiqueta, 0);
  assert.deepEqual(sinErrores(reg), []);
  await ctx.close();
});

test('mapa base Calles/Imagen con atribución, indicador de norte y seguir dron', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=demo-sintetico');
  await listo(page);
  assert.equal(await page.getAttribute('.norte', 'aria-label'), 'Norte hacia arriba');
  assert.match(await page.textContent('.leaflet-control-attribution'), /Esri/);
  assert.equal(await page.getAttribute('#btnBase', 'data-base'), 'calles');
  assert.ok(reg.teselas.includes('calles') && !reg.teselas.includes('imagen'));
  await page.click('#btnBase'); await page.waitForTimeout(500);
  assert.equal(await page.getAttribute('#btnBase', 'data-base'), 'imagen');
  assert.ok(reg.teselas.includes('imagen'));
  assert.match(await page.textContent('.leaflet-control-attribution'), /Maxar/);
  assert.match(await page.getAttribute('#btnBase', 'aria-label'), /Calles/);
  await page.click('#btnBase'); await page.waitForTimeout(300);
  assert.equal(await page.getAttribute('#btnBase', 'data-base'), 'calles');
  // arrastrar el mapa desactiva «Seguir dron»
  const r = await page.evaluate(() => { const b = document.getElementById('mapa').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await page.mouse.move(r.x, r.y + 60); await page.mouse.down(); await page.mouse.move(r.x + 80, r.y + 100, { steps: 5 }); await page.mouse.up();
  assert.equal(await page.getAttribute('#btnSeguir', 'aria-pressed'), 'false');
  assert.deepEqual(sinErrores(reg), []);
  assert.deepEqual(await cspPagina(page), []);
  await ctx.close();
});

test('esquemas heredados se leen igual', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=heredado');
  await listo(page); await videoListo(page);
  assert.equal(await page.evaluate(() => window.__visor.meta.esquemaHeredado), true);
  assert.equal(await page.evaluate(() => !!window.__visor.P), true);
  assert.equal(await page.isHidden('#avisoTraza'), true);
  assert.deepEqual(sinErrores(reg), []);
  await ctx.close();
});

test('error de video: mensaje claro y la traza sigue disponible', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=sin-video');
  await listo(page);
  await page.waitForSelector('#avisoVideo:not([hidden])', { timeout: 10000 });
  assert.equal((await page.textContent('#avisoVideo p')).trim(), 'No se pudo cargar el video. La traza sigue disponible.');
  assert.equal(await page.evaluate(() => !!window.__visor.P), true);
  assert.equal(await page.isVisible('#grafico'), true);
  // el gráfico sigue moviendo el marcador sin video
  const g = await page.evaluate(() => { const r = document.getElementById('grafLienzo').getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + r.height / 2 }; });
  await page.mouse.click(g.x, g.y); await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => window.__visor.t) > 20);
  assert.deepEqual(sinErrores(reg, ['404']), []);
  assert.deepEqual(await cspPagina(page), []);
  await ctx.close();
});

test('traza alterada (SHA-256 distinto) o ausente: aviso y el video se reproduce', async () => {
  for (const id of ['traza-alterada', 'sin-traza']) {
    const { page, ctx, reg } = await abrir('index.html?id=' + id);
    await listo(page); await videoListo(page);
    assert.equal((await page.textContent('#avisoTraza p')).trim(), 'Este recorrido no tiene ubicación disponible.');
    assert.equal(await page.isVisible('#avisoTraza'), true);
    assert.equal(await page.evaluate(() => window.__visor.P), null);
    await page.click('#btnPlay'); await page.waitForTimeout(800);
    assert.ok(await page.evaluate(() => document.getElementById('video').currentTime) > 0.6, id);
    assert.deepEqual(sinErrores(reg, ['404']), [], id);
    assert.deepEqual(await cspPagina(page), [], id);
    await ctx.close();
  }
});

test('ID no válido y parámetros hostiles: no se pide nada a otros orígenes', async () => {
  const a = await abrir('index.html?id=../../etc');
  await a.page.waitForFunction(() => document.documentElement.dataset.listo === 'error');
  assert.match(await a.page.textContent('#titulo'), /Enlace no válido/);
  assert.equal(a.reg.peticiones.filter((u) => u.startsWith(ORIGEN_MEDIOS)).length, 0);
  await a.ctx.close();
  const b = await abrir('index.html?id=demo-sintetico&base=http://127.0.0.1:9/&src=http://127.0.0.1:9/x.mp4');
  await listo(b.page);
  assert.equal(b.reg.peticiones.filter((u) => new URL(u).port === '9').length, 0);
  assert.ok(b.reg.peticiones.some((u) => u === ORIGEN_MEDIOS + RUTA_BASE + 'demo-sintetico/metadata.json'));
  await b.ctx.close();
});

test('cabeceras _headers aplicadas por el servidor local (CSP con frame-ancestors)', async () => {
  const r = await fetch(SITIO + '/index.html');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /frame-ancestors 'self'/);
  assert.match(csp, new RegExp('media-src ' + ORIGEN_MEDIOS));
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const rr = await fetch(ORIGEN_MEDIOS + RUTA_BASE + 'demo-sintetico/video.mp4', { headers: { Range: 'bytes=0-99' } });
  assert.equal(rr.status, 206);
  assert.equal((await rr.arrayBuffer()).byteLength, 100);
});

test('modo incrustado (?embed=1)', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=demo-sintetico&embed=1', { ancho: 900, alto: 560 });
  await listo(page);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('embed')), true);
  assert.equal(await page.isHidden('#marca'), true);
  assert.equal(await page.isVisible('#btnAbrir'), true);
  assert.equal(await page.getAttribute('#btnAbrir', 'href'), SITIO + '/index.html?id=demo-sintetico');
  const alto = await page.evaluate(() => document.querySelector('.cabecera').getBoundingClientRect().height);
  assert.ok(alto < 56, 'cabecera compacta: ' + alto);
  assert.deepEqual(sinErrores(reg), []);
  await ctx.close();
});

test('demo: ventana flotante arrastrable, redimensionable, pantalla completa y ESC', async () => {
  const { page, ctx, reg } = await abrir('demo-incrustado.html', { ancho: 1440, alto: 900 });
  await page.waitForSelector('.leaflet-interactive');
  // validación de ruta del anfitrión
  const v = await page.evaluate(() => [
    window.__demo.validarRuta('index.html?id=abc'), window.__demo.validarRuta('https://malo.example/index.html?id=abc'),
    window.__demo.validarRuta('index.html?id=abc&base=x'), window.__demo.validarRuta('javascript:alert(1)'), window.__demo.validarRuta('otra.html?id=abc')]);
  assert.match(v[0].incrustado, /index\.html\?id=abc&embed=1$/);
  assert.deepEqual(v.slice(1), [null, null, null, null]);
  await page.click('.leaflet-interactive', { force: true });
  await page.waitForSelector('#ventana:not([hidden])');
  const marco = page.frameLocator('#ventanaMarco');
  await marco.locator('html[data-listo="1"]').waitFor({ timeout: 15000 });
  assert.match(await page.getAttribute('#ventanaMarco', 'src'), /embed=1/);
  assert.match(await page.getAttribute('#ventanaMarco', 'sandbox'), /allow-scripts/);
  // arrastre
  const r0 = await page.locator('#ventana').boundingBox();
  await page.mouse.move(r0.x + 60, r0.y + 18); await page.mouse.down(); await page.mouse.move(r0.x - 140, r0.y - 90, { steps: 6 }); await page.mouse.up();
  const r1 = await page.locator('#ventana').boundingBox();
  assert.ok(r1.x < r0.x - 150 && r1.y < r0.y - 80, 'se movió');
  // redimensión
  await page.mouse.move(r1.x + r1.width - 6, r1.y + r1.height - 6); await page.mouse.down(); await page.mouse.move(r1.x + r1.width + 80, r1.y + r1.height + 40, { steps: 5 }); await page.mouse.up();
  const r2 = await page.locator('#ventana').boundingBox();
  assert.ok(r2.width > r1.width + 60 && r2.height > r1.height + 30, 'se redimensionó');
  // pantalla completa y ESC
  await page.click('#ventanaFull');
  const r3 = await page.locator('#ventana').boundingBox();
  assert.ok(r3.width === 1440 && r3.height === 900);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getElementById('ventana').classList.contains('completa')), false);
  await page.keyboard.press('Escape');
  assert.equal(await page.isHidden('#ventana'), true);
  // ESC con el foco dentro del iframe: el visor avisa al anfitrión (postMessage validado)
  await page.click('.leaflet-interactive', { force: true });
  await marco.locator('html[data-listo="1"]').waitFor({ timeout: 15000 });
  await marco.locator('#grafico').focus();
  await marco.locator('#grafico').press('Escape');
  await page.waitForSelector('#ventana', { state: 'hidden', timeout: 3000 });
  assert.deepEqual(sinErrores(reg), []);
  assert.deepEqual(await cspPagina(page), []);
  await ctx.close();
});

test('demo en móvil: hoja inferior a todo el ancho', async () => {
  const { page, ctx } = await abrir('demo-incrustado.html', { ancho: 390, alto: 844, movil: true, escala: 2 });
  await page.waitForSelector('.leaflet-interactive');
  await page.locator('.leaflet-interactive').first().dispatchEvent('click');
  await page.waitForSelector('#ventana:not([hidden])');
  const r = await page.locator('#ventana').boundingBox();
  assert.equal(Math.round(r.width), 390);
  assert.ok(Math.abs(r.y + r.height - 844) < 2);
  await ctx.close();
});

test('móvil 390×844: video arriba, mapa abajo, sin desplazamiento horizontal', async () => {
  const { page, ctx, reg } = await abrir('index.html?id=demo-sintetico', { ancho: 390, alto: 844, movil: true, escala: 2 });
  await listo(page); await videoListo(page);
  const m = await page.evaluate(() => {
    const b = (s) => document.querySelector(s).getBoundingClientRect();
    return { v: b('.video-caja'), m: b('.mapa-caja'), g: b('#grafico'), sw: document.documentElement.scrollWidth, iw: innerWidth };
  });
  assert.ok(m.v.bottom <= m.m.top, 'video sobre el mapa');
  assert.ok(m.m.bottom <= m.g.top + 1, 'gráfico bajo el mapa');
  assert.ok(m.v.width > 350 && m.m.width > 350);
  assert.ok(m.sw <= m.iw, 'sin desplazamiento horizontal');
  const minimo = await page.evaluate(() => Math.min(...Array.from(document.querySelectorAll('.controles .btn')).map((b) => b.getBoundingClientRect().height)));
  assert.ok(minimo >= 40, 'objetivos táctiles');
  assert.deepEqual(sinErrores(reg), []);
  await ctx.close();
});

test('tema oscuro y movimiento reducido', async () => {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.route('https://server.arcgisonline.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: TESELAS.calles }));
  const page = await ctx.newPage();
  await page.goto(SITIO + '/index.html?id=demo-sintetico');
  await listo(page);
  const c = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color]);
  assert.equal(c[0], 'rgb(17, 20, 23)');
  assert.equal(c[1], 'rgb(232, 234, 236)');
  await page.click('#btnTema');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(243, 244, 245)');
  await ctx.close();
});

// ------------------------------------------------------------------ capturas (deviceScaleFactor 2)
async function prepararCaptura(page, t) {
  await listo(page); await videoListo(page);
  await page.evaluate((tt) => { window.__visor.seguir = false; document.getElementById('video').currentTime = tt; }, t);
  await page.waitForFunction((tt) => Math.abs(document.getElementById('video').currentTime - tt) < 0.3 && window.__visor.grafico, t);
  await page.waitForFunction(() => /Integridad del video: (verificada|no )/.test(document.getElementById('pieIntegridad').textContent), null, { timeout: 15000 });
  await page.waitForTimeout(600);
}
test('capturas', async () => {
  fs.mkdirSync(CAPTURAS, { recursive: true });
  const id = real ? real.id : 'demo-sintetico';
  const t = real ? 95 : 25;
  for (const [w, h, nombre] of [[1920, 1080, 'escritorio-1920x1080'], [1280, 720, 'escritorio-1280x720']]) {
    const { page, ctx, reg } = await abrir('index.html?id=' + id, { ancho: w, alto: h, escala: 2 });
    await prepararCaptura(page, t);
    if (w === 1920) await page.click('#btnBase');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(CAPTURAS, nombre + '.png') });
    assert.deepEqual(sinErrores(reg), []);
    await ctx.close();
  }
  {
    const { page, ctx } = await abrir('index.html?id=' + id, { ancho: 390, alto: 844, escala: 2, movil: true });
    await prepararCaptura(page, t);
    await page.screenshot({ path: path.join(CAPTURAS, 'movil-390x844.png') });
    await page.screenshot({ path: path.join(CAPTURAS, 'movil-390x844-completa.png'), fullPage: true });
    await ctx.close();
  }
  {
    const ruteo = real ? async (ctx) => {
      const [x0, y0, x1, y1] = real.bbox, m = 0.0004;
      const cob = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { titulo: real.titulo, ruta: 'index.html?id=' + real.id },
        geometry: { type: 'Polygon', coordinates: [[[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m], [x0 - m, y0 - m]]] } }] };
      await ctx.route('**/muestras/cobertura-demo.geojson', (r) => r.fulfill({ status: 200, contentType: 'application/geo+json', body: JSON.stringify(cob) }));
    } : undefined;
    const { page, ctx } = await abrir('demo-incrustado.html', { ancho: 1440, alto: 900, escala: 2, ruteo });
    await page.waitForSelector('.leaflet-interactive');
    await page.click('.leaflet-interactive', { force: true });
    const f = page.frame({ url: /embed=1/ }) || (await (await page.waitForSelector('#ventanaMarco')).contentFrame());
    await f.waitForFunction(() => document.documentElement.dataset.listo && window.__visor.videoOk, null, { timeout: 15000 });
    await f.evaluate((tt) => { window.__visor.seguir = false; document.getElementById('video').currentTime = tt; }, t);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(CAPTURAS, 'demo-ventana-flotante-1440x900.png') });
    await ctx.close();
  }
  const lista = fs.readdirSync(CAPTURAS).filter((f) => f.endsWith('.png'));
  assert.ok(lista.length >= 5);
});
