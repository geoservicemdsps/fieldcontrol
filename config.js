/*
 * config.js — ÚNICO lugar de configuración del visor.
 * Tras cambiar NOMBRE o BASE_MEDIOS ejecute:  node herramientas/aplicar-config.mjs
 * (actualiza <title>, la CSP de index.html / demo-incrustado.html y el archivo _headers).
 * El visor NUNCA acepta URL de medios por parámetro: solo ?id=<ID> y ?embed=1.
 */
'use strict';
(function (raiz) {
  const CONFIG = {
    // Nombre provisional del producto (pendiente de confirmación del titular).
    NOMBRE: 'Control Aéreo',
    TITULAR: 'Inversiones de Innovación y Desarrollo de Proyectos S. de R.L.',
    // Carpeta base de los medios: <BASE_MEDIOS><ID>/video.mp4, traza.geojson, metadata.json, poster.jpg
    BASE_MEDIOS: 'https://fotos360.mdmsps.com/fotos360/videos/',
    // Orígenes que pueden incrustar el visor en un iframe (cabecera frame-ancestors en _headers).
    // 'self' siempre se incluye. Ejemplo: ['https://www.ejemplo.com'].
    ANFITRIONES_PERMITIDOS: [],
    // Zona horaria si metadata no trae una válida.
    ZONA_HORARIA_RESPALDO: 'America/Tegucigalpa',
    // Recuadro opcional [lonMin, latMin, lonMax, latMax] fuera del cual la traza se rechaza (null = sin límite).
    BBOX_PERMITIDO: null,
    // t de la traza ya está en tiempo del video publicado; t_offset_s es informativo. Ver README.
    APLICAR_T_OFFSET: false,
    LIMITES: {
      METADATA_BYTES: 64 * 1024,
      TRAZA_BYTES: 5 * 1024 * 1024,
      VERTICES: 50000,
      HUECOS: 2000,
      TIMEOUT_MS: 15000,
      // SHA-256 del video: solo si el archivo declarado no supera este tamaño (informativo, no bloquea).
      VIDEO_SHA_MAX_BYTES: 48 * 1024 * 1024
    },
    TESELAS: {
      calles: {
        nombre: 'Calles',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        maxZoom: 19,
        atribucion: 'Sources: Esri, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), NOSTRA, © OpenStreetMap contributors, and the GIS User Community'
      },
      imagen: {
        nombre: 'Imagen',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        maxZoom: 19,
        atribucion: 'Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
      }
    },
    ORIGEN_TESELAS: 'https://server.arcgisonline.com'
  };
  function congelar(o) { Object.values(o).forEach(function (v) { if (v && typeof v === 'object') congelar(v); }); return Object.freeze(o); }
  raiz.VISOR_CONFIG = congelar(CONFIG);
})(typeof self !== 'undefined' ? self : globalThis);
