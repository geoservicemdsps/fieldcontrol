#!/usr/bin/env node
// Aplica config.js a los archivos que no pueden leerlo en tiempo de ejecución:
// CSP <meta> de index.html y demo-incrustado.html, <title> y el archivo _headers (Cloudflare Pages).
// Uso: node herramientas/aplicar-config.mjs [--comprobar]   (--comprobar: no escribe; sale con 1 si hay diferencias)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function cargarConfig(raiz = RAIZ) {
  const ctx = { self: {}, globalThis: {} };
  vm.runInNewContext(fs.readFileSync(path.join(raiz, 'config.js'), 'utf8'), ctx, { timeout: 1000 });
  return ctx.self.VISOR_CONFIG;
}

export function origenMedios(cfg) { return new URL(cfg.BASE_MEDIOS).origin; }

/** CSP por página (meta). frame-ancestors no se admite en <meta>: va solo en _headers. */
export function cspPagina(cfg, pagina) {
  const m = origenMedios(cfg), t = cfg.ORIGEN_TESELAS;
  const base = ["default-src 'none'", "script-src 'self'", "style-src 'self'", `img-src 'self' data: ${t} ${m}`];
  if (pagina === 'visor') {
    base.push(`media-src ${m}`, `connect-src ${m}`, "frame-src 'none'");
  } else { // demo-incrustado: mapa con teselas + iframe del visor (mismo origen)
    base[3] = `img-src 'self' data: ${t}`;
    base.push("media-src 'none'", "connect-src 'self'", "frame-src 'self'");
  }
  base.push("base-uri 'none'", "form-action 'none'", "object-src 'none'", "worker-src 'none'", "manifest-src 'none'");
  return base.join('; ');
}

export function cspCabecera(cfg) {
  const m = origenMedios(cfg), t = cfg.ORIGEN_TESELAS;
  const anc = ["'self'"].concat(cfg.ANFITRIONES_PERMITIDOS || []).join(' ');
  return ["default-src 'none'", "script-src 'self'", "style-src 'self'", `img-src 'self' data: ${t} ${m}`, `media-src ${m}`, `connect-src 'self' ${m}`,
    "frame-src 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'", "worker-src 'none'", "manifest-src 'none'",
    `frame-ancestors ${anc}`].join('; ');
}

export function contenidoHeaders(cfg) {
  return [
    '# Generado por herramientas/aplicar-config.mjs a partir de config.js. No editar a mano.',
    '/*',
    `  Content-Security-Policy: ${cspCabecera(cfg)}`,
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), fullscreen=(self)',
    '  Cross-Origin-Opener-Policy: same-origin',
    '  Strict-Transport-Security: max-age=31536000',
    '/vendor/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    ''
  ].join('\n');
}

const RE_META = /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(">)/;
const RE_TITULO = /<title>[^<]*<\/title>/;
const RE_MARCA = /(<span id="marca" class="marca">)[^<]*(<\/span>)/;

export function aplicar(raiz = RAIZ, comprobar = false) {
  const cfg = cargarConfig(raiz);
  const cambios = [];
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const paginas = [['index.html', 'visor', cfg.NOMBRE], ['demo-incrustado.html', 'demo', 'Demostración de integración · ' + cfg.NOMBRE]];
  for (const [archivo, tipo, titulo] of paginas) {
    const ruta = path.join(raiz, archivo);
    if (!fs.existsSync(ruta)) continue;
    const antes = fs.readFileSync(ruta, 'utf8');
    let d = antes.replace(RE_META, (_, a, b) => a + cspPagina(cfg, tipo) + b).replace(RE_TITULO, '<title>' + esc(titulo) + '</title>');
    d = d.replace(RE_MARCA, (_, a, b) => a + esc(cfg.NOMBRE) + b);
    if (d !== antes) { cambios.push(archivo); if (!comprobar) fs.writeFileSync(ruta, d); }
  }
  const rh = path.join(raiz, '_headers'), h = contenidoHeaders(cfg);
  if (!fs.existsSync(rh) || fs.readFileSync(rh, 'utf8') !== h) { cambios.push('_headers'); if (!comprobar) fs.writeFileSync(rh, h); }
  return cambios;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const comprobar = process.argv.includes('--comprobar');
  const c = aplicar(RAIZ, comprobar);
  if (comprobar) { console.log(c.length ? 'Diferencias: ' + c.join(', ') : 'Configuración aplicada y coherente.'); process.exit(c.length ? 1 : 0); }
  console.log(c.length ? 'Actualizado: ' + c.join(', ') : 'Sin cambios.');
}
