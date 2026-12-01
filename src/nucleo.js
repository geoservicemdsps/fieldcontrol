/*
 * nucleo.js — Lógica pura del visor (sin DOM). Se usa en el navegador (self.VisorNucleo) y en
 * node --test (module.exports). Todo lo que llega de la red es dato NO confiable: se valida tipo,
 * rango, tamaño y longitud de arreglos, y se copia por lista blanca a objetos sin prototipo.
 */
(function (raiz, fabrica) {
  const m = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else raiz.VisorNucleo = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Esquemas aceptados. Los identificadores heredados se mantienen solo por compatibilidad de lectura.
  const ESQUEMAS_META = Object.freeze(['vg-dronevideo-meta/1.0', 'sps-dronevideo-meta/1.0']);
  const ESQUEMAS_TRAZA = Object.freeze(['vg-dronetrack/1.0', 'sps-dronetrack/1.0']);
  const ARCHIVOS = Object.freeze({ video: 'video.mp4', traza: 'traza.geojson', metadata: 'metadata.json', poster: 'poster.jpg' });

  const RE_ID = /^[A-Za-z0-9_-]{1,64}$/;
  const RE_HEX64 = /^[0-9a-f]{64}$/;
  const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
  const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
  const RE_TZ = /^[A-Za-z]{1,20}(\/[A-Za-z0-9_+-]{1,30}){0,2}$/;
  const RE_CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
  const T_MAX = 86400;

  const esNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function esObjPlano(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const p = Object.getPrototypeOf(v);
    return p === Object.prototype || p === null;
  }
  /** Texto limpio: quita caracteres de control y de dirección (anti suplantación visual); recorta. */
  function texto(v, max) {
    if (typeof v !== 'string') return null;
    const s = v.replace(RE_CONTROL, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return null;
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  // ------------------------------------------------------------------ parámetros y URL
  function validarId(id) { return typeof id === 'string' && RE_ID.test(id); }

  /** Lee ?id=&embed=. Cualquier otro parámetro se ignora (nunca se usa). id repetido → error. */
  function leerParametros(search) {
    let p;
    try { p = new URLSearchParams(typeof search === 'string' ? search : ''); } catch (_) { return { ok: false, motivo: 'parámetros ilegibles' }; }
    const ids = p.getAll('id');
    if (ids.length !== 1) return { ok: false, motivo: ids.length ? 'id repetido' : 'falta id' };
    if (!validarId(ids[0])) return { ok: false, motivo: 'id no válido' };
    const e = p.getAll('embed');
    return { ok: true, id: ids[0], embed: e.length === 1 && e[0] === '1' };
  }

  const esLoopback = (h) => h === '127.0.0.1' || h === 'localhost' || h === '[::1]';
  /** Valida BASE_MEDIOS de config.js: https (o http solo en loopback, para pruebas locales). */
  function validarBase(base) {
    if (typeof base !== 'string' || base.length > 300) throw new Error('BASE_MEDIOS no válida');
    const u = new URL(base);
    if (!(u.protocol === 'https:' || (u.protocol === 'http:' && esLoopback(u.hostname)))) throw new Error('BASE_MEDIOS debe usar https');
    if (u.username || u.password || u.search || u.hash) throw new Error('BASE_MEDIOS con credenciales, search o hash');
    if (!u.pathname.endsWith('/')) throw new Error('BASE_MEDIOS debe terminar en «/»');
    return u;
  }

  /** URLs del recorrido derivadas SOLO de la base configurada y del ID validado; se re-validan. */
  function urlsRecorrido(base, id) {
    if (!validarId(id)) throw new Error('id no válido');
    const b = validarBase(base);
    const dir = new URL(id + '/', b);
    const out = Object.create(null);
    out.origen = b.origin;
    out.dir = dir.href;
    for (const k of Object.keys(ARCHIVOS)) {
      const u = new URL(ARCHIVOS[k], dir);
      if (u.origin !== b.origin || u.pathname !== b.pathname + id + '/' + ARCHIVOS[k] || u.search || u.hash) throw new Error('URL derivada inesperada');
      out[k] = u.href;
    }
    return out;
  }

  // ------------------------------------------------------------------ lectura con límites
  async function leerConLimite(respuesta, max) {
    if (!respuesta.ok) throw new Error('HTTP ' + respuesta.status);
    const cl = Number(respuesta.headers.get('content-length'));
    if (Number.isFinite(cl) && cl > max) throw new Error('archivo demasiado grande');
    if (!respuesta.body || !respuesta.body.getReader) {
      const ab = new Uint8Array(await respuesta.arrayBuffer());
      if (ab.byteLength > max) throw new Error('archivo demasiado grande');
      return ab;
    }
    const lector = respuesta.body.getReader();
    const partes = []; let total = 0;
    for (;;) {
      const r = await lector.read();
      if (r.done) break;
      total += r.value.byteLength;
      if (total > max) { try { lector.cancel(); } catch (_) { /* nada */ } throw new Error('archivo demasiado grande'); }
      partes.push(r.value);
    }
    const out = new Uint8Array(total); let o = 0;
    for (const p of partes) { out.set(p, o); o += p.byteLength; }
    return out;
  }

  /** JSON.parse que descarta claves peligrosas para prototipos. */
  function parsearJSON(bytes) {
    const txt = typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return JSON.parse(txt, function (k, v) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return undefined;
      return v;
    });
  }

  // ------------------------------------------------------------------ metadata
  function numOpc(v, min, max) { return esNum(v) && v >= min && v <= max ? v : null; }

  /**
   * Valida metadata.json (vg y heredado). Devuelve copia por lista blanca. Lanza Error si lo esencial falla.
   * idEsperado: el ID pedido; debe coincidir con metadata.id.
   */
  function validarMetadata(obj, idEsperado) {
    if (!esObjPlano(obj)) throw new Error('metadata: no es un objeto');
    if (ESQUEMAS_META.indexOf(obj.schema) === -1) throw new Error('metadata: esquema no admitido');
    if (!validarId(obj.id)) throw new Error('metadata: id no válido');
    if (idEsperado !== undefined && obj.id !== idEsperado) throw new Error('metadata: id no coincide con el solicitado');
    const m = Object.create(null);
    m.schema = obj.schema;
    m.esquemaHeredado = obj.schema.indexOf('vg-') !== 0;
    m.id = obj.id;
    m.titulo = texto(obj.titulo, 160);
    m.descripcion = texto(obj.descripcion, 1000);
    m.fecha_utc = (typeof obj.fecha_utc === 'string' && RE_ISO.test(obj.fecha_utc) && Number.isFinite(Date.parse(obj.fecha_utc))) ? obj.fecha_utc : null;
    m.zona_horaria = (typeof obj.zona_horaria === 'string' && RE_TZ.test(obj.zona_horaria) && zonaValida(obj.zona_horaria)) ? obj.zona_horaria : null;
    m.unidad_responsable = texto(obj.unidad_responsable, 160);
    m.licencia = texto(obj.licencia, 80);
    m.distancia_m = numOpc(obj.distancia_m, 0, 1e7);
    m.alt_rel_media_m = numOpc(obj.alt_rel_media_m, -1000, 20000);

    const v = esObjPlano(obj.video) ? obj.video : {};
    const video = Object.create(null);
    video.duracion_s = numOpc(v.duracion_s, 0.01, T_MAX);
    video.bytes = Number.isSafeInteger(v.bytes) && v.bytes > 0 ? v.bytes : null;
    video.sha256 = typeof v.sha256 === 'string' && RE_HEX64.test(v.sha256) ? v.sha256 : null;
    video.ancho = Number.isInteger(v.ancho) && v.ancho > 0 && v.ancho <= 16384 ? v.ancho : null;
    video.alto = Number.isInteger(v.alto) && v.alto > 0 && v.alto <= 16384 ? v.alto : null;
    let ini = numOpc(v.inicio_s, 0, T_MAX), fin = numOpc(v.fin_s, 0, T_MAX);
    if (ini === null) ini = 0;
    if (fin !== null && fin <= ini) throw new Error('metadata: fin_s ≤ inicio_s');
    if (fin !== null && video.duracion_s !== null && fin > video.duracion_s + 1) throw new Error('metadata: fin_s mayor que la duración');
    video.inicio_s = ini; video.fin_s = fin;
    m.video = video;

    const t = esObjPlano(obj.traza) ? obj.traza : {};
    const traza = Object.create(null);
    traza.sha256 = typeof t.sha256 === 'string' && RE_HEX64.test(t.sha256) ? t.sha256 : null;
    traza.puntos = Number.isInteger(t.puntos) && t.puntos >= 0 ? t.puntos : null;
    if (tiene(t, 't_offset_s') && t.t_offset_s !== null && !(esNum(t.t_offset_s) && Math.abs(t.t_offset_s) <= 3600)) throw new Error('metadata: t_offset_s no válido');
    traza.t_offset_s = esNum(t.t_offset_s) ? t.t_offset_s : 0;
    m.traza = traza;

    const r = esObjPlano(obj.revision) ? obj.revision : {};
    const rev = Object.create(null);
    rev.estado = texto(r.estado, 40);
    rev.fecha = typeof r.fecha === 'string' && RE_FECHA.test(r.fecha) && Number.isFinite(Date.parse(r.fecha + 'T00:00:00Z')) ? r.fecha : null;
    m.revision = rev;
    m.aprobado = rev.estado !== null && rev.estado.toLowerCase() === 'aprobado' && rev.fecha !== null;

    if (Array.isArray(obj.bbox) && obj.bbox.length === 4 && obj.bbox.every(esNum) &&
      obj.bbox[0] >= -180 && obj.bbox[2] <= 180 && obj.bbox[1] >= -90 && obj.bbox[3] <= 90 && obj.bbox[0] <= obj.bbox[2] && obj.bbox[1] <= obj.bbox[3]) m.bbox = obj.bbox.slice();
    else m.bbox = null;
    return m;
  }

  function zonaValida(tz) {
    try { new Intl.DateTimeFormat('es', { timeZone: tz }); return true; } catch (_) { return false; }
  }

  // ------------------------------------------------------------------ traza
  function arrNum(a, n, nombre, min, max) {
    if (!Array.isArray(a)) throw new Error(nombre + ': no es un arreglo');
    if (a.length !== n) throw new Error(nombre + ': longitud ' + a.length + ' distinta de ' + n);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const v = a[i];
      if (!esNum(v)) throw new Error(nombre + '[' + i + ']: no es un número finito');
      if (v < min || v > max) throw new Error(nombre + '[' + i + ']: fuera de rango');
      out[i] = v;
    }
    return out;
  }

  /**
   * Valida traza.geojson (vg y heredado) ya parseado. opciones: {maxVertices, maxHuecos, bbox}.
   * Devuelve {lon, lat, t, alt, spd, hdg (Float64Array|null), gap_after (int[]), utc_start, n}.
   */
  function validarTraza(obj, opciones) {
    const o = opciones || {};
    const maxV = o.maxVertices || 50000, maxH = o.maxHuecos || 2000;
    if (!esObjPlano(obj)) throw new Error('traza: no es un objeto');
    if (obj.type !== 'FeatureCollection') throw new Error('traza: type distinto de FeatureCollection');
    if (ESQUEMAS_TRAZA.indexOf(obj.schema) === -1) throw new Error('traza: esquema no admitido');
    if (!Array.isArray(obj.features) || obj.features.length !== 1) throw new Error('traza: se espera exactamente 1 feature');
    const f = obj.features[0];
    if (!esObjPlano(f) || f.type !== 'Feature') throw new Error('traza: feature no válida');
    const g = f.geometry;
    if (!esObjPlano(g) || g.type !== 'LineString' || !Array.isArray(g.coordinates)) throw new Error('traza: geometría distinta de LineString');
    const c = g.coordinates, n = c.length;
    if (n < 2) throw new Error('traza: menos de 2 vértices');
    if (n > maxV) throw new Error('traza: ' + n + ' vértices supera el límite');
    const p = f.properties;
    if (!esObjPlano(p)) throw new Error('traza: sin properties');
    const lon = new Float64Array(n), lat = new Float64Array(n);
    const bb = Array.isArray(o.bbox) && o.bbox.length === 4 ? o.bbox : null;
    for (let i = 0; i < n; i++) {
      const q = c[i];
      if (!Array.isArray(q) || q.length < 2 || q.length > 3) throw new Error('coordinates[' + i + ']: no es [lon,lat]');
      const x = q[0], y = q[1];
      if (!esNum(x) || !esNum(y) || x < -180 || x > 180 || y < -90 || y > 90) throw new Error('coordinates[' + i + ']: fuera de rango');
      if (bb && (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3])) throw new Error('coordinates[' + i + ']: fuera del área permitida');
      lon[i] = x; lat[i] = y;
    }
    const t = arrNum(p.t, n, 't', 0, T_MAX);
    for (let i = 1; i < n; i++) if (t[i] < t[i - 1]) throw new Error('t: decreciente en ' + i);
    if (t[n - 1] - t[0] <= 0) throw new Error('t: duración nula');
    const opc = (k, min, max) => (tiene(p, k) && p[k] !== null) ? arrNum(p[k], n, k, min, max) : null;
    const alt = opc('alt_rel', -1000, 20000);
    const spd = opc('spd', 0, 200);
    const hdg = opc('hdg', 0, 360);
    const gaps = [];
    if (tiene(p, 'gap_after') && p.gap_after !== null) {
      if (!Array.isArray(p.gap_after)) throw new Error('gap_after: no es un arreglo');
      if (p.gap_after.length > maxH) throw new Error('gap_after: demasiados huecos');
      for (const k of p.gap_after) {
        if (!Number.isInteger(k) || k < 0 || k > n - 2) throw new Error('gap_after: índice no válido');
        if (gaps.length && k <= gaps[gaps.length - 1]) throw new Error('gap_after: no ordenado');
        gaps.push(k);
      }
    }
    let utc = null;
    if (tiene(p, 'utc_start') && p.utc_start !== null) {
      if (!(typeof p.utc_start === 'string' && RE_ISO.test(p.utc_start) && Number.isFinite(Date.parse(p.utc_start)))) throw new Error('utc_start: no válido');
      utc = p.utc_start;
    }
    const out = Object.create(null);
    out.n = n; out.lon = lon; out.lat = lat; out.t = t; out.alt = alt; out.spd = spd; out.hdg = hdg;
    out.gap_after = gaps; out.utc_start = utc;
    return out;
  }

  /** Desplaza los tiempos de la traza (solo si APLICAR_T_OFFSET). */
  function aplicarDesfase(tr, s) {
    if (!s) return tr;
    for (let i = 0; i < tr.n; i++) tr.t[i] = Math.max(0, tr.t[i] + s);
    return tr;
  }

  // ------------------------------------------------------------------ geometría e interpolación
  const R_TIERRA = 6371008.8, RAD = Math.PI / 180;
  function distM(lon1, lat1, lon2, lat2) {
    const x = (lon2 - lon1) * RAD * Math.cos((lat1 + lat2) / 2 * RAD), y = (lat2 - lat1) * RAD;
    return Math.sqrt(x * x + y * y) * R_TIERRA;
  }
  function rumbo(lon1, lat1, lon2, lat2) {
    const x = (lon2 - lon1) * Math.cos((lat1 + lat2) / 2 * RAD), y = lat2 - lat1;
    return (Math.atan2(x, y) / RAD + 360) % 360;
  }
  function mediana(a) {
    if (!a.length) return 0;
    const s = Array.from(a).sort((x, y) => x - y), k = s.length >> 1;
    return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
  }
  function interpAng(a, b, f) { const d = ((b - a + 540) % 360) - 180; return (a + d * f + 360) % 360; }

  /** Prepara la traza validada: huecos (gap_after + Δt grandes) y rumbo por vértice. */
  function prepararTraza(tr) {
    const n = tr.n;
    const gap = new Uint8Array(Math.max(n - 1, 0));
    for (const k of tr.gap_after) gap[k] = 1;
    const dts = new Float64Array(n - 1);
    for (let i = 0; i < n - 1; i++) dts[i] = tr.t[i + 1] - tr.t[i];
    const med = mediana(dts);
    for (let i = 0; i < n - 1; i++) if (dts[i] > 3 && dts[i] > 3 * med) gap[i] = 1;
    const hdg = new Float64Array(n);
    let previo = rumbo(tr.lon[0], tr.lat[0], tr.lon[1], tr.lat[1]);
    for (let i = 0; i < n; i++) {
      if (tr.hdg) { hdg[i] = tr.hdg[i] % 360; continue; }
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      if (distM(tr.lon[a], tr.lat[a], tr.lon[b], tr.lat[b]) >= 2) previo = rumbo(tr.lon[a], tr.lat[a], tr.lon[b], tr.lat[b]);
      hdg[i] = previo;
    }
    const P = Object.create(null);
    P.tr = tr; P.n = n; P.gap = gap; P.hdg = hdg; P.cache = 0;
    P.utc0 = tr.utc_start ? Date.parse(tr.utc_start) : null;
    P.t0 = tr.t[0]; P.t1 = tr.t[n - 1];
    return P;
  }

  /** i tal que t[i] ≤ t < t[i+1]; índice cacheado y búsqueda binaria al saltar. */
  function indice(P, t) {
    const T = P.tr.t, n = P.n;
    if (!(t > T[0])) return 0;
    if (t >= T[n - 1]) return n - 1;
    const i = P.cache;
    if (i < n - 1 && T[i] <= t && t < T[i + 1]) return i;
    if (i + 2 < n && T[i + 1] <= t && t < T[i + 2]) { P.cache = i + 1; return i + 1; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
    P.cache = lo;
    return lo;
  }

  /** Estado interpolado en el tiempo t (s de video). */
  function estadoEn(P, t) {
    if (!Number.isFinite(t)) t = P.t0;
    const tr = P.tr, n = P.n, i = indice(P, t);
    const r = { i: i, f: 0, lon: 0, lat: 0, hdg: 0, alt: null, spd: null, sinGps: false, fuera: t < P.t0 || t > P.t1, epoch: null };
    if (i >= n - 1 || t <= tr.t[0]) {
      const k = t <= tr.t[0] ? 0 : n - 1;
      r.i = k; r.lon = tr.lon[k]; r.lat = tr.lat[k]; r.hdg = P.hdg[k];
      r.alt = tr.alt ? tr.alt[k] : null; r.spd = tr.spd ? tr.spd[k] : null;
    } else if (P.gap[i]) {
      r.sinGps = true;
      r.lon = tr.lon[i]; r.lat = tr.lat[i]; r.hdg = P.hdg[i];
      r.alt = tr.alt ? tr.alt[i] : null;
    } else {
      const a = tr.t[i], b = tr.t[i + 1], f = b > a ? (t - a) / (b - a) : 0;
      r.f = f;
      r.lon = tr.lon[i] + (tr.lon[i + 1] - tr.lon[i]) * f;
      r.lat = tr.lat[i] + (tr.lat[i + 1] - tr.lat[i]) * f;
      r.hdg = interpAng(P.hdg[i], P.hdg[i + 1], f);
      if (tr.alt) r.alt = tr.alt[i] + (tr.alt[i + 1] - tr.alt[i]) * f;
      if (tr.spd) r.spd = tr.spd[i] + (tr.spd[i + 1] - tr.spd[i]) * f;
    }
    if (P.utc0 !== null) r.epoch = P.utc0 + (t - P.t0) * 1000;
    return r;
  }

  /** Tiempo del punto de la traza más cercano a (lon, lat), proyectando sobre cada tramo (sin huecos). */
  function tiempoMasCercano(P, lon, lat) {
    const tr = P.tr, n = P.n, k = Math.cos(lat * RAD);
    let mejor = Infinity, tm = tr.t[0];
    for (let i = 0; i < n - 1; i++) {
      const ax = (tr.lon[i] - lon) * k, ay = tr.lat[i] - lat;
      if (P.gap[i]) { const d = ax * ax + ay * ay; if (d < mejor) { mejor = d; tm = tr.t[i]; } continue; }
      const bx = (tr.lon[i + 1] - lon) * k, by = tr.lat[i + 1] - lat;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      let f = L > 0 ? -(ax * dx + ay * dy) / L : 0;
      f = f < 0 ? 0 : f > 1 ? 1 : f;
      const px = ax + dx * f, py = ay + dy * f, d = px * px + py * py;
      if (d < mejor) { mejor = d; tm = tr.t[i] + (tr.t[i + 1] - tr.t[i]) * f; }
    }
    const ul = ((tr.lon[n - 1] - lon) * k) ** 2 + (tr.lat[n - 1] - lat) ** 2;
    if (ul < mejor) tm = tr.t[n - 1];
    return tm;
  }

  /** Tramos continuos (sin huecos) como listas de índices [ini, fin]; y tramos-hueco. */
  function tramos(P) {
    const cont = [], huecos = [];
    let ini = 0;
    for (let i = 0; i < P.n - 1; i++) {
      if (P.gap[i]) { cont.push([ini, i]); huecos.push([i, i + 1]); ini = i + 1; }
    }
    cont.push([ini, P.n - 1]);
    return { continuos: cont.filter((x) => x[1] > x[0]), huecos: huecos };
  }

  // ------------------------------------------------------------------ gráfico (muestreo y escalas)
  /**
   * Máximo por columna de pantalla (como la línea de tiempo de referencia). T creciente.
   * Devuelve Float64Array(cols) con NaN donde no hay muestras; ignora tramos-hueco si gap se pasa.
   */
  function muestrearSerie(T, V, t0, t1, cols) {
    const out = new Float64Array(cols).fill(NaN);
    if (!V || cols <= 0 || !(t1 > t0)) return out;
    const esc = cols / (t1 - t0);
    for (let i = 0; i < T.length; i++) {
      let x = Math.floor((T[i] - t0) * esc);
      if (x === cols && T[i] <= t1) x = cols - 1; // la muestra en t1 exacto va a la última columna
      if (x < 0 || x >= cols) continue;
      if (!(out[x] >= V[i])) out[x] = V[i];
    }
    // relleno lineal entre columnas vacías para que la curva sea continua
    let prev = -1;
    for (let x = 0; x < cols; x++) {
      if (Number.isNaN(out[x])) continue;
      if (prev >= 0 && x - prev > 1) for (let k = prev + 1; k < x; k++) out[k] = out[prev] + (out[x] - out[prev]) * (k - prev) / (x - prev);
      prev = x;
    }
    return out;
  }
  /** Tope "bonito" para un eje: múltiplo de paso ≥ v (mínimo `min`). */
  function topeEje(v, paso, min) { return Math.max(min, Math.ceil((esNum(v) ? v : 0) / paso) * paso); }
  function maximo(a) { let m = -Infinity; if (a) for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; }
  function minimo(a) { let m = Infinity; if (a) for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i]; return m; }

  // ------------------------------------------------------------------ formatos
  function mmss(s) {
    if (!Number.isFinite(s) || s < 0) s = 0;
    s = Math.floor(s + 1e-6);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
  }
  function fechaLocal(isoUtc, tz) {
    if (!isoUtc) return null;
    try {
      return new Intl.DateTimeFormat('es', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(isoUtc));
    } catch (_) { return null; }
  }
  function fechaCorta(yyyyMmDd) {
    if (!yyyyMmDd) return null;
    try { return new Intl.DateTimeFormat('es', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(yyyyMmDd + 'T12:00:00Z')); } catch (_) { return null; }
  }
  function horaLocal(epoch, tz) {
    if (!Number.isFinite(epoch)) return null;
    try { return new Intl.DateTimeFormat('es', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(epoch)); } catch (_) { return null; }
  }

  // ------------------------------------------------------------------ SHA-256 incremental (puro)
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function crearSha256() {
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const W = new Uint32Array(64), buf = new Uint8Array(64);
    let lleno = 0, total = 0;
    function bloque(b, o) {
      for (let i = 0; i < 16; i++) W[i] = (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) {
        const x = W[i - 15], y = W[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      let a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (S0 + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
      }
      H[0] += a; H[1] += bb; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    return {
      actualizar(datos) {
        let i = 0; const n = datos.length; total += n;
        if (lleno) { while (lleno < 64 && i < n) buf[lleno++] = datos[i++]; if (lleno === 64) { bloque(buf, 0); lleno = 0; } }
        for (; i + 64 <= n; i += 64) bloque(datos, i);
        while (i < n) buf[lleno++] = datos[i++];
        return this;
      },
      hex() {
        const bits = total * 8;
        buf[lleno++] = 0x80;
        if (lleno > 56) { buf.fill(0, lleno); bloque(buf, 0); lleno = 0; }
        buf.fill(0, lleno, 56);
        const hi = Math.floor(bits / 0x100000000), lo = bits >>> 0;
        buf[56] = hi >>> 24; buf[57] = hi >>> 16; buf[58] = hi >>> 8; buf[59] = hi;
        buf[60] = lo >>> 24; buf[61] = lo >>> 16; buf[62] = lo >>> 8; buf[63] = lo;
        bloque(buf, 0);
        let s = '';
        for (let i = 0; i < 8; i++) s += H[i].toString(16).padStart(8, '0');
        return s;
      }
    };
  }
  async function sha256Hex(bytes) {
    const c = typeof crypto !== 'undefined' ? crypto : null;
    if (c && c.subtle && c.subtle.digest) {
      const d = new Uint8Array(await c.subtle.digest('SHA-256', bytes));
      let s = ''; for (const b of d) s += b.toString(16).padStart(2, '0');
      return s;
    }
    return crearSha256().actualizar(bytes).hex();
  }

  // ------------------------------------------------------------------ utilidades
  /** Limita una función a `hz` llamadas por segundo (la última llamada pendiente se ejecuta). */
  function limitarFrecuencia(fn, hz, ahora) {
    const reloj = ahora || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const min = 1000 / hz; let ultimo = -Infinity;
    return function (forzar) {
      const t = reloj();
      if (forzar === true || t - ultimo >= min) { ultimo = t; fn(); return true; }
      return false;
    };
  }

  /** Rango de reproducción [ini, fin] del video publicado a partir de metadata y la duración real. */
  function rangoReproduccion(meta, duracionReal) {
    const d = Number.isFinite(duracionReal) && duracionReal > 0 ? duracionReal : (meta && meta.video.duracion_s) || 0;
    let ini = meta ? meta.video.inicio_s : 0, fin = meta && meta.video.fin_s !== null ? meta.video.fin_s : d;
    if (d > 0) { ini = Math.min(ini, d); fin = Math.min(fin, d); }
    if (!(fin > ini)) { ini = 0; fin = d; }
    return [ini, fin];
  }

  return Object.freeze({
    ESQUEMAS_META, ESQUEMAS_TRAZA, ARCHIVOS,
    validarId, leerParametros, validarBase, urlsRecorrido,
    leerConLimite, parsearJSON, validarMetadata, validarTraza, aplicarDesfase, zonaValida, esObjPlano, texto,
    distM, rumbo, prepararTraza, indice, estadoEn, tiempoMasCercano, tramos, interpAng,
    muestrearSerie, topeEje, maximo, minimo,
    mmss, fechaLocal, fechaCorta, horaLocal,
    crearSha256, sha256Hex, limitarFrecuencia, rangoReproduccion
  });
});
