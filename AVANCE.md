# Registro de avance — Visor de Recorridos

Producto de Inversiones de Innovación y Desarrollo de Proyectos S. de R.L. Nombre provisional (config.js).

## Paso 1 — Base del proyecto (2026-11-21)
- Repositorio local nuevo (`git init`, rama `main`, sin remoto).
- Leaflet 1.9.4 vendorizado; SHA-256 de `leaflet.js`, `leaflet.css` y `LICENSE` comprobados contra el tarball npm `leaflet-1.9.4.tgz` (integridad sha512 del registro coincide) → `herramientas/verificar-vendor.mjs`.
- `config.js` como único lugar de configuración; `herramientas/aplicar-config.mjs` propaga nombre y base de medios a la CSP de las páginas y a `_headers`.
- Núcleo puro `src/nucleo.js` (validación vg/heredado, interpolación con búsqueda binaria, SHA-256 incremental), `src/grafico.js`, `src/visor.js`, demo de integración.
- Muestra sintética (`herramientas/generar-video.sh`, `herramientas/generar-muestra.mjs`); servidor local de dos orígenes con Range y CORS (`herramientas/servidor.py`).
- Pruebas unitarias: 48/48.
- Decisión: `img-src` incluye `data:` porque Leaflet asigna un GIF `data:` fijo a las teselas descartadas (constante interna no configurable). Solo afecta imágenes.
- Entorno: el proxy de este entorno rechaza `server.arcgisonline.com` (HTTP 403). Las pruebas E2E y capturas interceptan las teselas con imágenes sustitutas locales (`pruebas/e2e/teselas/`); en producción se usan las teselas reales de Esri.

## Paso 2 — Pruebas E2E y capturas (2026-11-21)
- `pruebas/e2e/visor.e2e.mjs` (Playwright, Chromium preinstalado): 15/15. Servidor local de dos orígenes (sitio y medios) con Range (206) y CORS; aplica `_headers`.
- Cubre: carga y metadatos, integridad SHA-256 del video, sincronía video–marcador–gráfico (requestVideoFrameCallback, ≤ 15 Hz), saltos desde traza y gráfico, teclado, mapa base y atribución, norte, «Seguir dron», esquemas heredados, errores de video y de traza (alterada / ausente), parámetros hostiles, modo incrustado, ventana flotante (arrastre, redimensión, pantalla completa, ESC en el anfitrión y dentro del iframe), móvil 390×844, tema oscuro; sin errores de consola ni violaciones CSP.
- Capturas (deviceScaleFactor 2) en `capturas/` (no versionadas): escritorio 1920×1080 (mapa base Imagen) y 1280×720, móvil 390×844 (pantalla y página completa), ventana flotante en la demo 1440×900.
- **Datos de las capturas:** metadata.json y traza.geojson REALES (copiados a una carpeta temporal fuera del repositorio vía `VISOR_MUESTRA_REAL`); el video NO es el real (222 MB, no disponible): se usó un video SINTÉTICO de 221 s generado con ffmpeg, rotulado «VIDEO SINTETICO DE PRUEBA». Por eso la integridad del video aparece «no verificada (archivo grande)». Las teselas son imágenes sustitutas locales (el proxy de este entorno bloquea Esri).
- Ajustes tras revisar capturas: atribución del mapa con ajuste de línea (antes se recortaba), leyenda del gráfico en una línea, verificación de integridad también cuando la metadata llega después del video.

## Paso 3 — Documentación (2026-11-21)
- README.md, INTEGRACION.md (link directo, iframe en ventana flotante, sandbox/allow, frame-ancestors, requisitos del servidor de medios), SEGURIDAD.md (revisión y decisión sobre el SHA-256 del video), LICENCIA.md (todos los derechos reservados; términos pendientes), AVISOS-TERCEROS.md (Leaflet BSD-2, Esri con atribución y nota sobre sus términos).
- `package.json` sin dependencias (scripts: `test`, `test:e2e`, `verificar`, `config`, `muestra`, `servidor`).
- Verificación final: unitarias 48/48, E2E 15/15, `npm run verificar` correcto.

## Pendiente del titular
- Confirmar el nombre (`config.js` → `NOMBRE`) y ejecutar `node herramientas/aplicar-config.mjs`.
- Conectar el repositorio de la otra cuenta de GitHub (`git remote add origin …` y `git push -u origin main`).
- Confirmar `BASE_MEDIOS` y `ANFITRIONES_PERMITIDOS`; configurar CORS y Range en el servidor de medios (INTEGRACION.md).
- Confirmar que `t_offset_s` es informativo (`APLICAR_T_OFFSET: false`).
- Definir LICENCIA.md y revisar los términos de Esri para uso público.
