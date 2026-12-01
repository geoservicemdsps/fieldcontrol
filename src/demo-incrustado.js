/*
 * demo-incrustado.js — Ejemplo de sitio anfitrión: mapa con polígonos de cobertura cuyo atributo
 * `ruta` es el link del visor. Clic → ventana flotante con el visor en un iframe (?embed=1).
 * La ruta se valida antes de usarla (origen y ruta exactos del visor; solo el parámetro id).
 */
(function () {
  'use strict';
  const CFG = self.VISOR_CONFIG, L = self.L;
  const $ = (id) => document.getElementById(id);
  // En un sitio real: ORIGEN_VISOR = 'https://<dominio-del-visor>' y RUTA_VISOR = '/'.
  const ORIGEN_VISOR = location.origin;
  const RUTAS_VISOR = [new URL('./', location.href).pathname, new URL('./index.html', location.href).pathname];
  const RE_ID = /^[A-Za-z0-9_-]{1,64}$/;
  const ventana = $('ventana'), marco = $('ventanaMarco'), cab = $('ventanaCab');
  let completa = false, focoPrevio = null;

  /** Valida `ruta` (atributo del polígono) y devuelve {directo, incrustado} o null. */
  function validarRuta(ruta) {
    if (typeof ruta !== 'string' || ruta.length > 300 || /[\\\u0000-\u001f]/.test(ruta)) return null;
    let u;
    try { u = new URL(ruta, location.href); } catch (_) { return null; }
    if (u.origin !== ORIGEN_VISOR || u.username || u.password || u.hash) return null;
    if (RUTAS_VISOR.indexOf(u.pathname) === -1) return null;
    const p = u.searchParams, claves = Array.from(p.keys());
    if (claves.length !== 1 || claves[0] !== 'id' || !RE_ID.test(p.get('id'))) return null;
    const directo = new URL(u.pathname, ORIGEN_VISOR); directo.searchParams.set('id', p.get('id'));
    const incrustado = new URL(directo.href); incrustado.searchParams.set('embed', '1');
    return { directo: directo.href, incrustado: incrustado.href };
  }

  function abrir(rutas, titulo, invocador) {
    focoPrevio = invocador || document.activeElement;
    $('ventanaTitulo').textContent = titulo || 'Recorrido';
    $('ventanaAbrir').href = rutas.directo;
    reiniciarGeometria();
    ventana.classList.add('mini'); ventana.classList.remove('completa'); completa = false; pintarFull();
    ventana.hidden = false;
    if (marco.src !== rutas.incrustado) marco.src = rutas.incrustado;
    ventana.focus();
  }
  function cerrar() {
    if (ventana.hidden) return;
    ventana.hidden = true;
    marco.src = 'about:blank';
    if (focoPrevio && focoPrevio.focus) focoPrevio.focus(); else $('mapa').focus();
  }
  function reiniciarGeometria() { ['top', 'left', 'width', 'height', 'right', 'bottom'].forEach((p) => ventana.style.removeProperty(p)); }
  function pintarFull() {
    const t = completa ? 'Salir de pantalla completa' : 'Pantalla completa';
    $('ventanaFull').setAttribute('aria-label', t); $('ventanaFull').title = t;
  }
  function alternarCompleta() {
    completa = !completa;
    ventana.classList.toggle('completa', completa);
    ventana.classList.toggle('mini', !completa);
    if (!completa) reiniciarGeometria();
    pintarFull();
  }
  const esMovil = () => matchMedia('(max-width: 600px)').matches;

  // arrastre por la cabecera
  let arr = null;
  cab.addEventListener('pointerdown', (e) => {
    if (completa || esMovil() || e.button !== 0 || e.target.closest('button, a')) return;
    const r = ventana.getBoundingClientRect();
    arr = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
    cab.setPointerCapture(e.pointerId);
    fijarCaja(r);
    ventana.classList.add('arrastrando');
    e.preventDefault();
  });
  cab.addEventListener('pointermove', (e) => {
    if (!arr || e.pointerId !== arr.id) return;
    const x = Math.max(0, Math.min(e.clientX - arr.dx, innerWidth - ventana.offsetWidth));
    const y = Math.max(0, Math.min(e.clientY - arr.dy, innerHeight - ventana.offsetHeight));
    ventana.style.left = x + 'px'; ventana.style.top = y + 'px';
  });
  const finArr = () => { arr = null; ventana.classList.remove('arrastrando'); };
  cab.addEventListener('pointerup', finArr); cab.addEventListener('pointercancel', finArr);
  cab.addEventListener('dblclick', (e) => { if (!e.target.closest('button, a')) alternarCompleta(); });

  // redimensión por la esquina
  const asa = $('ventanaAsa');
  let red = null;
  asa.addEventListener('pointerdown', (e) => {
    if (completa || esMovil()) return;
    const r = ventana.getBoundingClientRect();
    red = { x: e.clientX, y: e.clientY, w: r.width, h: r.height, left: r.left, top: r.top, id: e.pointerId };
    asa.setPointerCapture(e.pointerId);
    fijarCaja(r);
    ventana.classList.add('arrastrando');
    e.preventDefault(); e.stopPropagation();
  });
  asa.addEventListener('pointermove', (e) => {
    if (!red || e.pointerId !== red.id) return;
    ventana.style.width = Math.max(320, Math.min(innerWidth - red.left, red.w + e.clientX - red.x)) + 'px';
    ventana.style.height = Math.max(260, Math.min(innerHeight - red.top, red.h + e.clientY - red.y)) + 'px';
  });
  const finRed = () => { red = null; ventana.classList.remove('arrastrando'); };
  asa.addEventListener('pointerup', finRed); asa.addEventListener('pointercancel', finRed);
  function fijarCaja(r) {
    ventana.classList.remove('mini');
    ventana.style.left = r.left + 'px'; ventana.style.top = r.top + 'px';
    ventana.style.right = 'auto'; ventana.style.bottom = 'auto';
    ventana.style.width = r.width + 'px'; ventana.style.height = r.height + 'px';
  }

  $('ventanaCerrar').addEventListener('click', cerrar);
  $('ventanaFull').addEventListener('click', alternarCompleta);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !ventana.hidden) { e.preventDefault(); if (completa) alternarCompleta(); else cerrar(); }
  });
  // ESC dentro del iframe: el visor avisa con postMessage. Se valida origen Y ventana de origen.
  window.addEventListener('message', (e) => {
    if (e.origin !== ORIGEN_VISOR || e.source !== marco.contentWindow) return;
    const d = e.data;
    if (!d || typeof d !== 'object' || d.tipo !== 'visor-recorridos' || d.accion !== 'cerrar') return;
    if (completa) alternarCompleta(); else cerrar();
  });

  // mapa de ejemplo con coberturas
  async function iniciar() {
    const m = L.map('mapa', { zoomControl: true });
    m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
    const c = CFG.TESELAS.imagen;
    L.tileLayer(c.url, { maxZoom: c.maxZoom, attribution: c.atribucion, referrerPolicy: 'no-referrer' }).addTo(m);
    m.setView([0, 0], 2);
    let datos;
    try {
      const r = await fetch('muestras/cobertura-demo.geojson', { credentials: 'omit', redirect: 'error' });
      datos = await r.json();
    } catch (_) { $('ayuda').textContent = 'No se pudo cargar la cobertura de ejemplo.'; return; }
    const capa = L.geoJSON(datos, {
      style: () => ({ color: '#ffb000', weight: 2, fillColor: '#ffb000', fillOpacity: 0.28 }),
      onEachFeature(f, lyr) {
        const p = f && f.properties ? f.properties : {};
        const rutas = validarRuta(p.ruta);
        const titulo = typeof p.titulo === 'string' ? p.titulo.slice(0, 120) : 'Recorrido';
        const tip = document.createElement('span'); tip.textContent = titulo + ' · clic para ver';
        lyr.bindTooltip(tip, { sticky: true });
        lyr.on('click', () => {
          if (!rutas) { $('ayuda').textContent = 'Enlace de recorrido no válido.'; return; }
          abrir(rutas, titulo, $('mapa'));
        });
      }
    }).addTo(m);
    m.fitBounds(capa.getBounds(), { padding: [40, 40], animate: false });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  self.__demo = { validarRuta };
})();
