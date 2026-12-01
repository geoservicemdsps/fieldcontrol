/*
 * visor.js — Aplicación del visor (solo consulta). Carga metadata, traza y video del recorrido
 * ?id=<ID> desde la base de medios configurada; sincroniza video, mapa y perfil.
 * Reglas: sin innerHTML con datos, sin eval, URL de medios solo derivadas de config.js + ID validado.
 */
(function () {
  'use strict';
  const CFG = self.VISOR_CONFIG, N = self.VisorNucleo, L = self.L;
  const $ = (id) => document.getElementById(id);
  const reducido = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ESTADO = {
    id: null, embed: false, urls: null, meta: null, P: null, grafico: null,
    rango: [0, 0], t: 0, videoOk: false, videoError: false, reproduciendo: false,
    seguir: true, mapa: null, capas: null, base: 'calles', dron: null, dronGiro: null,
    recorrido: null, segmentos: [], ultimoI: -1, programatico: 0, zona: CFG.ZONA_HORARIA_RESPALDO,
    contador: { actualizaciones: 0, mapa: 0 }
  };
  self.__visor = ESTADO; // inspección en pruebas (sin datos sensibles)
  const video = $('video');

  // ---------------------------------------------------------------- utilidades de interfaz
  function anunciar(txt) { const v = $('vivo'); v.textContent = ''; setTimeout(() => { v.textContent = txt; }, 30); }
  function icono(btn, nombre) { btn.querySelector('use').setAttribute('href', '#i-' + nombre); }
  function textoValor(t) {
    if (!ESTADO.P) return '';
    const e = N.estadoEn(ESTADO.P, t);
    const partes = [N.mmss(t - ESTADO.rango[0])];
    if (e.sinGps) partes.push('sin GPS');
    else {
      if (e.spd !== null) partes.push(Math.round(e.spd * 3.6) + ' km/h');
      if (e.alt !== null) partes.push(Math.round(e.alt) + ' m');
    }
    return partes.join(' · ');
  }

  // ---------------------------------------------------------------- tema
  function iniciarTema() {
    let guardado = null;
    try { guardado = localStorage.getItem('visor-tema'); } catch (_) { /* sin almacenamiento */ }
    if (guardado === 'claro' || guardado === 'oscuro') document.documentElement.setAttribute('data-tema', guardado);
    $('btnTema').addEventListener('click', () => {
      const actual = document.documentElement.getAttribute('data-tema') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro');
      const nuevo = actual === 'oscuro' ? 'claro' : 'oscuro';
      document.documentElement.setAttribute('data-tema', nuevo);
      try { localStorage.setItem('visor-tema', nuevo); } catch (_) { /* nada */ }
      if (ESTADO.grafico) ESTADO.grafico.dibujar();
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (ESTADO.grafico) ESTADO.grafico.dibujar(); });
  }

  // ---------------------------------------------------------------- red
  async function traer(url, max) {
    const ctrl = new AbortController();
    const temp = setTimeout(() => ctrl.abort(), CFG.LIMITES.TIMEOUT_MS);
    try {
      const r = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', mode: 'cors', cache: 'no-cache', signal: ctrl.signal });
      return await N.leerConLimite(r, max);
    } finally { clearTimeout(temp); }
  }

  // ---------------------------------------------------------------- mapa
  function crearMapa() {
    const m = L.map('mapa', { zoomControl: true, attributionControl: true, keyboard: true, worldCopyJump: false, zoomSnap: 0.25, maxZoom: 19 });
    m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
    ESTADO.capas = {};
    for (const k of Object.keys(CFG.TESELAS)) {
      const c = CFG.TESELAS[k];
      ESTADO.capas[k] = L.tileLayer(c.url, { maxZoom: c.maxZoom, maxNativeZoom: c.maxZoom, attribution: c.atribucion, crossOrigin: false, referrerPolicy: 'no-referrer' });
    }
    ESTADO.capas[ESTADO.base].addTo(m);
    m.setView([0, 0], 2);
    // Controles: norte (arriba derecha), mapa base y seguir dron
    const Norte = L.Control.extend({
      onAdd() {
        const d = L.DomUtil.create('div', 'norte');
        d.setAttribute('role', 'img'); d.setAttribute('aria-label', 'Norte hacia arriba');
        d.title = 'Norte';
        const ns = 'http://www.w3.org/2000/svg';
        const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 18 22'); s.setAttribute('aria-hidden', 'true');
        const a = document.createElementNS(ns, 'path'); a.setAttribute('d', 'M9 0 15 11H3z'); a.setAttribute('class', 'flecha-n');
        const b = document.createElementNS(ns, 'path'); b.setAttribute('d', 'M3 11h12L9 22z'); b.setAttribute('class', 'flecha-s');
        s.appendChild(a); s.appendChild(b);
        const n = document.createElement('span'); n.textContent = 'N';
        d.appendChild(n); d.appendChild(s);
        return d;
      }
    });
    new Norte({ position: 'topright' }).addTo(m);
    const Botones = L.Control.extend({
      onAdd() {
        const d = L.DomUtil.create('div', 'ctl-mapa');
        const bBase = boton('btnBase', 'capas', '', 'Cambiar mapa base');
        const bSeg = boton('btnSeguir', 'seguir', 'Seguir dron', 'Seguir dron (S)');
        bSeg.setAttribute('aria-pressed', 'true');
        d.appendChild(bBase); d.appendChild(bSeg);
        L.DomEvent.disableClickPropagation(d);
        L.DomEvent.disableScrollPropagation(d);
        return d;
      }
    });
    new Botones({ position: 'topright' }).addTo(m);
    $('btnBase').addEventListener('click', alternarBase);
    $('btnSeguir').addEventListener('click', () => fijarSeguir(!ESTADO.seguir, true));
    pintarBotonBase();
    m.on('dragstart', () => { if (ESTADO.seguir) fijarSeguir(false, false, 'Seguimiento pausado: moviste el mapa'); });
    m.on('zoomstart', () => { if (!ESTADO.programatico && ESTADO.seguir && ESTADO.reproduciendo) fijarSeguir(false, false, 'Seguimiento pausado: cambiaste el zoom'); });
    ESTADO.mapa = m;
  }
  function boton(id, ico, texto, etiqueta) {
    const b = document.createElement('button');
    b.type = 'button'; b.id = id; b.className = 'btn'; b.setAttribute('aria-label', etiqueta); b.title = etiqueta;
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg'); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(ns, 'use'); u.setAttribute('href', '#i-' + ico); s.appendChild(u);
    const sp = document.createElement('span'); sp.textContent = texto;
    b.appendChild(s); b.appendChild(sp);
    return b;
  }
  function pintarBotonBase() {
    const otra = ESTADO.base === 'calles' ? 'imagen' : 'calles';
    const b = $('btnBase');
    b.querySelector('span').textContent = CFG.TESELAS[otra].nombre;
    b.setAttribute('aria-label', 'Cambiar mapa base a ' + CFG.TESELAS[otra].nombre + ' (actual: ' + CFG.TESELAS[ESTADO.base].nombre + ')');
    b.dataset.base = ESTADO.base;
  }
  function alternarBase() {
    const m = ESTADO.mapa, otra = ESTADO.base === 'calles' ? 'imagen' : 'calles';
    m.removeLayer(ESTADO.capas[ESTADO.base]);
    ESTADO.capas[otra].addTo(m);
    ESTADO.base = otra;
    pintarBotonBase();
    anunciar('Mapa base: ' + CFG.TESELAS[otra].nombre);
  }
  function fijarSeguir(on, porUsuario, aviso) {
    ESTADO.seguir = on;
    const b = $('btnSeguir');
    if (b) b.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on && ESTADO.P) centrarEnDron(true);
    if (aviso) anunciar(aviso);
    else if (porUsuario) anunciar(on ? 'Seguir dron activado' : 'Seguir dron desactivado');
  }

  function dibujarTraza() {
    const P = ESTADO.P, tr = P.tr, m = ESTADO.mapa;
    const ll = (i) => [tr.lat[i], tr.lon[i]];
    const tram = N.tramos(P);
    const grupos = tram.continuos.map((r) => { const a = []; for (let i = r[0]; i <= r[1]; i++) a.push(ll(i)); return a; });
    ESTADO.segmentos = tram.continuos;
    const casco = L.polyline(grupos, { color: '#0d2236', weight: 7, opacity: 0.55, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(m);
    const linea = L.polyline(grupos, { color: '#ffffff', weight: 3.5, opacity: 0.95, lineCap: 'round', lineJoin: 'round', className: 'traza-linea' }).addTo(m);
    if (tram.huecos.length) L.polyline(tram.huecos.map((h) => [ll(h[0]), ll(h[1])]), { color: '#ffb000', weight: 3, dashArray: '6 7', opacity: 0.95, interactive: false }).addTo(m);
    ESTADO.recorrido = L.polyline([], { color: '#ff6d00', weight: 4.5, opacity: 1, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(m);
    // clic en traza = saltar el video; tooltip con el tiempo del punto
    const tip = document.createElement('span'); tip.className = 'tip-traza';
    linea.bindTooltip(tip, { sticky: true, direction: 'top', offset: [0, -8], opacity: 0.95 });
    const tipLimitado = N.limitarFrecuencia(() => {}, 15);
    linea.on('mousemove', (e) => {
      if (!tipLimitado()) return;
      const t = N.tiempoMasCercano(P, e.latlng.lng, e.latlng.lat);
      tip.textContent = N.mmss(t - ESTADO.rango[0]) + ' · clic para ir';
    });
    linea.on('click', (e) => { L.DomEvent.stop(e); saltar(N.tiempoMasCercano(P, e.latlng.lng, e.latlng.lat)); });
    casco.bringToBack();
    // marcador del dron con rumbo (elemento DOM; nunca HTML en texto)
    const cont = document.createElement('div'); cont.className = 'dron';
    const giro = document.createElement('div'); giro.className = 'dron-giro';
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 32 32'); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(ns, 'use'); u.setAttribute('href', '#i-dron'); s.appendChild(u);
    giro.appendChild(s); cont.appendChild(giro);
    ESTADO.dron = L.marker(ll(0), { icon: L.divIcon({ html: cont, className: '', iconSize: [34, 34], iconAnchor: [17, 17] }), interactive: false, keyboard: false, zIndexOffset: 1000, title: 'Dron' }).addTo(m);
    ESTADO.dronEl = cont; ESTADO.dronGiro = giro;
    ESTADO.programatico++;
    m.fitBounds(linea.getBounds(), { padding: [28, 28], animate: false, maxZoom: 18 });
    ESTADO.programatico--;
  }

  /** Tramo recorrido hasta el estado e (solo reconstruye el prefijo cuando cambia el índice). */
  function pintarRecorrido(e) {
    const P = ESTADO.P, tr = P.tr;
    if (e.i !== ESTADO.ultimoI) {
      ESTADO.ultimoI = e.i;
      const partes = [];
      for (const r of ESTADO.segmentos) {
        if (r[0] > e.i) break;
        const fin = Math.min(r[1], e.i), a = [];
        for (let i = r[0]; i <= fin; i++) a.push([tr.lat[i], tr.lon[i]]);
        partes.push(a);
      }
      ESTADO.prefijo = partes;
    }
    const partes = ESTADO.prefijo.map((a) => a.slice());
    if (partes.length && !e.sinGps && e.f > 0) partes[partes.length - 1].push([e.lat, e.lon]);
    ESTADO.recorrido.setLatLngs(partes);
  }

  function centrarEnDron(forzar) {
    const m = ESTADO.mapa, p = ESTADO.dron.getLatLng();
    const caja = m.getBounds().pad(-0.25);
    if (!forzar && caja.contains(p)) return;
    ESTADO.programatico++;
    m.panTo(p, { animate: !reducido.matches, duration: 0.5, noMoveStart: true });
    setTimeout(() => { ESTADO.programatico--; }, 600);
  }

  // ---------------------------------------------------------------- sincronía
  function textoTiempo(t) {
    const [a, b] = ESTADO.rango;
    $('tiempo').textContent = N.mmss(t - a) + ' / ' + N.mmss(b - a);
    const barra = $('barra');
    if (!barra.matches(':active')) barra.value = String(Math.round((t - a) / Math.max(0.001, b - a) * 1000));
    barra.setAttribute('aria-valuetext', N.mmss(t - a) + ' de ' + N.mmss(b - a));
  }
  function aplicar(t) {
    ESTADO.contador.actualizaciones++;
    textoTiempo(t);
    if (!ESTADO.P) return;
    const e = N.estadoEn(ESTADO.P, t);
    ESTADO.dron.setLatLng([e.lat, e.lon]);
    ESTADO.dronGiro.style.transform = 'rotate(' + e.hdg.toFixed(1) + 'deg)';
    ESTADO.dronEl.classList.toggle('sin-gps', e.sinGps);
    pintarRecorrido(e);
    if (ESTADO.seguir && ESTADO.reproduciendo) centrarEnDron(false);
    if (ESTADO.grafico) ESTADO.grafico.mover(t, true);
    ESTADO.contador.mapa++;
  }
  const aplicarLimitado = N.limitarFrecuencia(() => aplicar(ESTADO.t), 15);
  function actualizar(t, forzar) {
    ESTADO.t = t;
    if (forzar) aplicarLimitado(true); else aplicarLimitado();
  }

  let bucleActivo = false;
  function bucle() {
    if (!ESTADO.reproduciendo) { bucleActivo = false; return; }
    bucleActivo = true;
    if (typeof video.requestVideoFrameCallback === 'function') {
      video.requestVideoFrameCallback((ahora, md) => { cuadro(md && Number.isFinite(md.mediaTime) ? md.mediaTime : video.currentTime); bucle(); });
    } else {
      requestAnimationFrame(() => { cuadro(video.currentTime); bucle(); });
    }
  }
  function cuadro(t) {
    const fin = ESTADO.rango[1];
    if (t >= fin - 0.02) { video.pause(); terminar(); return; }
    actualizar(t, false);
  }
  function terminar() {
    ESTADO.reproduciendo = false;
    actualizar(ESTADO.rango[1], true);
    $('avisoFin').hidden = false;
    pintarPlay();
    anunciar('Recorrido finalizado');
  }

  function saltar(t) {
    const [a, b] = ESTADO.rango;
    if (!(b > a)) return;
    t = Math.min(b, Math.max(a, t));
    $('avisoFin').hidden = t < b - 0.05;
    if (ESTADO.videoOk) { try { video.currentTime = t; } catch (_) { /* nada */ } }
    actualizar(t, true);
    if (ESTADO.seguir && ESTADO.P) centrarEnDron(false);
  }
  function relativo(d) { saltar((ESTADO.videoOk ? video.currentTime : ESTADO.t) + d); }

  function alternarPlay() {
    if (!ESTADO.videoOk) return;
    if (video.paused) {
      if (video.currentTime >= ESTADO.rango[1] - 0.05 || video.currentTime < ESTADO.rango[0]) video.currentTime = ESTADO.rango[0];
      $('avisoFin').hidden = true;
      const p = video.play();
      if (p && p.catch) p.catch(() => { /* bloqueo de autoplay o error: lo maneja 'error' */ });
    } else video.pause();
  }
  function pintarPlay() {
    const pausado = video.paused || !ESTADO.videoOk;
    const b = $('btnPlay');
    icono(b, pausado ? 'play' : 'pausa');
    b.setAttribute('aria-label', pausado ? 'Reproducir (Espacio)' : 'Pausar (Espacio)');
    $('btnPlayGrande').hidden = !(pausado && ESTADO.videoOk && $('avisoFin').hidden);
  }

  // ---------------------------------------------------------------- video
  function iniciarVideo() {
    video.addEventListener('contextmenu', (e) => e.preventDefault());
    video.addEventListener('loadedmetadata', () => {
      ESTADO.videoOk = true; ESTADO.videoError = false;
      fijarRango(N.rangoReproduccion(ESTADO.meta, video.duration));
      if (video.currentTime < ESTADO.rango[0] || video.currentTime > ESTADO.rango[1]) video.currentTime = ESTADO.rango[0];
      $('avisoVideo').hidden = true;
      $('cargando').hidden = true;
      pintarPlay();
      setTimeout(verificarVideo, 1500);
    });
    video.addEventListener('play', () => { ESTADO.reproduciendo = true; if (ESTADO.seguir && ESTADO.P) centrarEnDron(false); pintarPlay(); if (!bucleActivo) bucle(); });
    video.addEventListener('pause', () => { ESTADO.reproduciendo = false; pintarPlay(); actualizar(video.currentTime, true); });
    video.addEventListener('seeked', () => actualizar(video.currentTime, true));
    video.addEventListener('ended', () => terminar());
    video.addEventListener('error', () => {
      ESTADO.videoOk = false; ESTADO.videoError = true; ESTADO.reproduciendo = false;
      $('cargando').hidden = true; $('avisoVideo').hidden = false; $('btnPlayGrande').hidden = true;
      pintarPlay();
      if (ESTADO.P && !(ESTADO.rango[1] > ESTADO.rango[0])) fijarRango(rangoSinVideo());
    });
    $('btnReintentar').addEventListener('click', () => { $('avisoVideo').hidden = true; $('cargando').hidden = false; video.src = ESTADO.urls.video; video.load(); });
    video.poster = ESTADO.urls.poster;
    video.src = ESTADO.urls.video;
  }
  function rangoSinVideo() {
    if (ESTADO.meta && ESTADO.meta.video.duracion_s) return N.rangoReproduccion(ESTADO.meta, NaN);
    return [ESTADO.P.t0, ESTADO.P.t1];
  }
  function fijarRango(r) {
    ESTADO.rango = r;
    const barra = $('barra');
    barra.setAttribute('aria-valuemin', '0');
    if (ESTADO.grafico) ESTADO.grafico.fijarRango(r[0], r[1]);
    else if (ESTADO.P) crearGrafico();
    actualizar(Math.min(r[1], Math.max(r[0], ESTADO.t || r[0])), true);
  }

  /** SHA-256 del video en segundo plano: informativo, nunca bloquea la reproducción. */
  async function verificarVideo() {
    const pie = $('pieIntegridad'), m = ESTADO.meta;
    if (!m || !m.video.sha256 || ESTADO.verificando) return;
    ESTADO.verificando = true;
    const declarado = m.video.bytes;
    if (!declarado || declarado > CFG.LIMITES.VIDEO_SHA_MAX_BYTES) { pie.textContent = 'Integridad del video: no verificada (archivo grande)'; return; }
    const con = navigator.connection;
    if (con && con.saveData) { pie.textContent = 'Integridad del video: no verificada (ahorro de datos)'; return; }
    pie.textContent = 'Integridad del video: verificando…';
    try {
      const r = await fetch(ESTADO.urls.video, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', mode: 'cors' });
      if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
      const h = N.crearSha256(), lector = r.body.getReader();
      let total = 0, desde = performance.now();
      for (;;) {
        const x = await lector.read();
        if (x.done) break;
        total += x.value.byteLength;
        if (total > declarado) { lector.cancel(); throw new Error('tamaño mayor que el declarado'); }
        for (let o = 0; o < x.value.byteLength; o += 1 << 20) {
          h.actualizar(x.value.subarray(o, Math.min(x.value.byteLength, o + (1 << 20))));
          if (performance.now() - desde > 12) { await new Promise((res) => setTimeout(res, 0)); desde = performance.now(); }
        }
      }
      const ok = total === declarado && h.hex() === m.video.sha256;
      pie.textContent = ok ? 'Integridad del video: verificada (SHA-256)' : 'Integridad del video: no coincide con la publicada';
      pie.classList.toggle('mal', !ok);
    } catch (_) {
      pie.textContent = 'Integridad del video: no se pudo verificar';
    }
  }

  // ---------------------------------------------------------------- gráfico
  function crearGrafico() {
    if (!ESTADO.P || !(ESTADO.rango[1] > ESTADO.rango[0])) return;
    ESTADO.grafico = self.VisorGrafico.crearGrafico({
      raiz: $('grafico'), lienzo: $('grafLienzo'), canvas: $('grafBase'), cursor: $('grafCursor'), hover: $('grafHover'),
      valor: $('grafValor'), leyHueco: $('leyHueco'), P: ESTADO.P, rango: ESTADO.rango, alSaltar: saltar, textoValor
    });
    ESTADO.grafico.dibujar();
  }

  // ---------------------------------------------------------------- carga de datos
  async function cargarDatos() {
    let meta = null, bytesTraza = null;
    const [rm, rt] = await Promise.allSettled([traer(ESTADO.urls.metadata, CFG.LIMITES.METADATA_BYTES), traer(ESTADO.urls.traza, CFG.LIMITES.TRAZA_BYTES)]);
    if (rm.status === 'fulfilled') {
      try { meta = N.validarMetadata(N.parsearJSON(rm.value), ESTADO.id); } catch (e) { console.warn('[visor] metadata rechazada:', e.message); }
    } else console.warn('[visor] metadata no disponible');
    ESTADO.meta = meta;
    pintarMeta();
    if (rt.status === 'fulfilled') bytesTraza = rt.value;
    try {
      if (!meta) throw new Error('sin metadata no se puede verificar la traza');
      if (!bytesTraza) throw new Error('traza no disponible');
      if (!meta.traza.sha256) throw new Error('metadata sin SHA-256 de la traza');
      const sha = await N.sha256Hex(bytesTraza);
      if (sha !== meta.traza.sha256) throw new Error('SHA-256 de la traza no coincide');
      const tr = N.validarTraza(N.parsearJSON(bytesTraza), { maxVertices: CFG.LIMITES.VERTICES, maxHuecos: CFG.LIMITES.HUECOS, bbox: CFG.BBOX_PERMITIDO });
      if (CFG.APLICAR_T_OFFSET) N.aplicarDesfase(tr, meta.traza.t_offset_s);
      ESTADO.P = N.prepararTraza(tr);
    } catch (e) {
      console.warn('[visor] traza rechazada:', e.message);
      ESTADO.P = null;
    }
    if (ESTADO.P) {
      dibujarTraza();
      if (ESTADO.videoOk) fijarRango(ESTADO.rango);
      else if (ESTADO.videoError) fijarRango(rangoSinVideo());
    } else {
      $('avisoTraza').hidden = false;
      $('grafico').hidden = true;
      if (meta && meta.bbox) ESTADO.mapa.fitBounds([[meta.bbox[1], meta.bbox[0]], [meta.bbox[3], meta.bbox[2]]], { animate: false });
    }
    if (ESTADO.videoOk) setTimeout(verificarVideo, 1500);
    ESTADO.listo = true;
    document.documentElement.setAttribute('data-listo', '1');
  }

  function pintarMeta() {
    const m = ESTADO.meta;
    if (m && m.zona_horaria) ESTADO.zona = m.zona_horaria;
    const titulo = (m && m.titulo) || 'Recorrido ' + ESTADO.id;
    $('titulo').textContent = titulo;
    document.title = titulo + ' · ' + CFG.NOMBRE;
    const f = m ? N.fechaLocal(m.fecha_utc, ESTADO.zona) : null;
    $('fecha').textContent = m ? (f ? f + ' (hora local)' : '') : 'No se pudo cargar la información del recorrido.';
    $('pieUnidad').textContent = m && m.unidad_responsable ? 'Unidad responsable: ' + m.unidad_responsable : '';
    $('pieLicencia').textContent = m && m.licencia ? 'Licencia: ' + m.licencia : '';
    $('pieAprobado').textContent = m && m.aprobado ? 'Aprobado ' + N.fechaCorta(m.revision.fecha) : '';
    if (m && !m.video.sha256) $('pieIntegridad').textContent = '';
  }

  // ---------------------------------------------------------------- teclado y pantalla completa
  function pantallaCompleta() {
    const app = $('app');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (app.requestFullscreen) app.requestFullscreen().catch(() => {});
  }
  function teclado(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    const enCampo = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const k = e.key;
    if (k === ' ' || k === 'Spacebar') {
      if (t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return; // el botón enfocado maneja su propia activación
      e.preventDefault(); alternarPlay(); return;
    }
    if (enCampo && t.id !== 'barra') return;
    if (t && t.id === 'barra' && (k === 'ArrowLeft' || k === 'ArrowRight')) { e.preventDefault(); relativo((k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 5)); return; }
    if (t && t.closest && t.closest('.leaflet-container') && k.indexOf('Arrow') === 0) return; // flechas = mover el mapa
    switch (k) {
      case 'ArrowLeft': e.preventDefault(); relativo(e.shiftKey ? -1 : -5); break;
      case 'ArrowRight': e.preventDefault(); relativo(e.shiftKey ? 1 : 5); break;
      case 'Home': e.preventDefault(); saltar(ESTADO.rango[0]); break;
      case 'End': e.preventDefault(); saltar(ESTADO.rango[1]); break;
      case 'f': case 'F': e.preventDefault(); pantallaCompleta(); break;
      case 's': case 'S': if (ESTADO.P) { e.preventDefault(); fijarSeguir(!ESTADO.seguir, true); } break;
      case 'Escape':
        if (document.fullscreenElement) return; // el navegador sale de pantalla completa
        if (ESTADO.embed) avisarAnfitrion('cerrar');
        break;
      default:
    }
  }
  /** Mensaje mínimo al sitio anfitrión (modo incrustado). Solo a orígenes permitidos, nunca '*'. */
  function avisarAnfitrion(accion) {
    if (window.parent === window) return;
    let origen = null;
    try { if (location.ancestorOrigins && location.ancestorOrigins.length) origen = location.ancestorOrigins[0]; } catch (_) { /* nada */ }
    if (!origen && document.referrer) { try { origen = new URL(document.referrer).origin; } catch (_) { /* nada */ } }
    const permitidos = [location.origin].concat(CFG.ANFITRIONES_PERMITIDOS);
    if (!origen || permitidos.indexOf(origen) === -1) return;
    window.parent.postMessage({ tipo: 'visor-recorridos', accion: accion, id: ESTADO.id }, origen);
  }

  // ---------------------------------------------------------------- arranque
  function error(msg) {
    $('titulo').textContent = msg;
    $('cargando').hidden = true;
    $('grafico').hidden = true;
    document.documentElement.setAttribute('data-listo', 'error');
  }
  function iniciar() {
    $('marca').textContent = CFG.NOMBRE;
    $('pieTitular').textContent = '© ' + CFG.TITULAR;
    iniciarTema();
    const p = N.leerParametros(location.search);
    if (!p.ok) { error('Enlace no válido: falta un identificador de recorrido válido.'); return; }
    ESTADO.id = p.id; ESTADO.embed = p.embed;
    if (p.embed) {
      document.documentElement.classList.add('embed');
      const u = new URL(location.href); u.search = '?id=' + encodeURIComponent(p.id);
      $('btnAbrir').href = u.href;
    }
    try { ESTADO.urls = N.urlsRecorrido(CFG.BASE_MEDIOS, p.id); } catch (e) { error('Configuración de medios no válida.'); return; }
    crearMapa();
    // controles
    $('btnPlay').addEventListener('click', alternarPlay);
    $('btnPlayGrande').addEventListener('click', alternarPlay);
    $('btnRepetir').addEventListener('click', () => { $('avisoFin').hidden = true; saltar(ESTADO.rango[0]); alternarPlay(); });
    $('btnAtras').addEventListener('click', () => relativo(-5));
    $('btnAdelante').addEventListener('click', () => relativo(5));
    $('btnPantalla').addEventListener('click', pantallaCompleta);
    $('barra').addEventListener('input', (e) => { const [a, b] = ESTADO.rango; saltar(a + Number(e.target.value) / 1000 * (b - a)); });
    video.addEventListener('click', alternarPlay);
    document.addEventListener('keydown', teclado);
    iniciarVideo();
    cargarDatos().catch((e) => { console.warn('[visor] error al cargar:', e && e.message); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
