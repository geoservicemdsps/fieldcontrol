# Revisión de seguridad — Control Aéreo

Fecha: 2026-11-21. Alcance: `index.html`, `demo-incrustado.html`, `src/`, `config.js`, `_headers` y `herramientas/aplicar-config.mjs`.

## Modelo de amenazas

| Activo o riesgo | Origen | Controles |
|---|---|---|
| Ejecución de código (XSS) a través de metadata o traza | Archivos del servidor de medios: un servidor comprometido o un error del productor | Datos tratados como **no confiables**, sin `innerHTML` con datos, CSP sin `unsafe-inline`/`unsafe-eval`, textos limpiados |
| Uso del visor para mostrar medios ajenos | Enlaces manipulados (`?base=`, `?src=`) | El visor solo lee `?id=`; las URL se derivan de `BASE_MEDIOS` y se revalidan; la CSP limita `connect-src` y `media-src` al origen de medios |
| Traza manipulada (ubicación falsa) | Alteración en el servidor o en tránsito | SHA-256 de `traza.geojson` comparado con `metadata.traza.sha256`; si no coincide, la traza se rechaza |
| Video sustituido | Alteración en el servidor | SHA-256 informativo en segundo plano (ver decisión) |
| Denegación de servicio en el navegador | Archivos enormes o patológicos | Límites de bytes contados en el flujo, de vértices, de huecos y de longitud de texto; tiempo de espera de 15 s |
| Contaminación de prototipos | JSON con `__proto__` o `constructor` | `parsearJSON` descarta esas claves; copia por lista blanca a objetos `Object.create(null)` |
| Clickjacking o incrustación no autorizada | Sitios de terceros | `frame-ancestors 'self' <ANFITRIONES_PERMITIDOS>` en `_headers` |
| Fuga del referrer o de credenciales | Peticiones a medios y teselas | `referrer no-referrer`, `credentials: 'omit'`, `redirect: 'error'` |

## Controles implementados

1. **Parámetros.** `leerParametros` acepta solo `id` (exactamente uno, `^[A-Za-z0-9_-]{1,64}$`) y `embed=1`. Ignora los demás. La prueba E2E verifica que `?base=` y `?src=` no generan peticiones.
2. **URL de medios.** `urlsRecorrido` usa `new URL(<archivo>, <BASE_MEDIOS><ID>/)` y comprueba que el origen y la ruta resultantes sean los esperados. `validarBase` exige `https:` (`http:` solo en loopback, para pruebas) y rechaza credenciales, `?` y `#`.
3. **Red.** `fetch` con `credentials:'omit'`, `redirect:'error'`, `referrerPolicy:'no-referrer'`, `mode:'cors'` y `AbortController`. Límites: metadata ≤ 64 KB, traza ≤ 5 MB; se cuentan los bytes del flujo y no se confía en `Content-Length`.
4. **Validación de metadata.**
   - Esquema en lista blanca (vg y heredado).
   - `id` igual al solicitado.
   - Fechas ISO.
   - Zona horaria aceptada por `Intl`.
   - Números finitos dentro de rango.
   - `inicio_s` < `fin_s` ≤ duración + 1.
   - `t_offset_s` con |valor| ≤ 3600.
   - SHA-256 hexadecimal de 64 caracteres.
   - Textos sin caracteres de control ni de dirección bidireccional (anti suplantación) y recortados.
5. **Validación de traza.**
   - `FeatureCollection` con exactamente 1 `LineString`.
   - Coordenadas finitas dentro de rango (y dentro de `BBOX_PERMITIDO`, si se configura).
   - **Arreglos paralelos de la misma longitud** (`t`, `alt_rel`, `spd`, `hdg`).
   - `t` no decreciente.
   - `gap_after` con índices enteros, ordenados y dentro de rango.
   - Límites: ≤ 50 000 vértices y ≤ 2000 huecos.
6. **DOM.**
   - Sin `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function` ni `setTimeout` con texto en el código propio (prueba automática).
   - Textos con `textContent`.
   - Marcador, tooltip y controles de Leaflet creados como nodos DOM.
   - Los únicos HTML que se pasan a Leaflet son constantes propias: el prefijo de atribución y las atribuciones de Esri de `config.js`.
7. **CSP.**
   - Visor (`<meta>`): `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: <teselas Esri> <medios>; media-src <medios>; connect-src <medios>; frame-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; worker-src 'none'; manifest-src 'none'`.
   - `_headers`: la unión de lo que necesitan el visor y la demo, más `frame-ancestors`. El navegador aplica la intersección de las dos políticas, así que cada página queda con la de su `<meta>`.
   - `img-src data:` es necesario porque Leaflet 1.9.4 asigna a las teselas descartadas un GIF `data:` fijo (constante interna no configurable). Solo afecta imágenes: no permite ejecutar código.
   - La prueba E2E registra `securitypolicyviolation`: 0 violaciones.
8. **Cabeceras adicionales** (`_headers`): `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` restrictiva (solo `fullscreen=(self)`), `Cross-Origin-Opener-Policy: same-origin` y HSTS.
9. **postMessage.**
   - El visor no escucha mensajes.
   - Envía un único mensaje sin datos sensibles (`cerrar`), solo a un origen permitido y exacto.
   - La demo valida `origin`, `source` y los campos.
10. **Dependencias.** Leaflet 1.9.4 vendorizado; SHA-256 verificado contra el tarball oficial de npm (`herramientas/verificar-vendor.mjs` y prueba unitaria). No hay CDN en tiempo de ejecución.
11. **Solo consulta.**
    - Sin descargas, edición ni evidencias.
    - `controlslist="nodownload"`, sin controles nativos y menú contextual del video desactivado.
    - Esto es **estético, no un control de acceso**: quien conozca la URL del MP4 puede descargarlo. Si el titular necesita restringir la descarga, se requiere protección en el servidor de medios (URL firmadas o tokens).

## Decisión: SHA-256 del video

- Se verifica **en segundo plano y solo como dato informativo**: nunca bloquea ni retrasa la reproducción.
- Solo se hace si `metadata.video.bytes` ≤ `VIDEO_SHA_MAX_BYTES` (48 MB por defecto) y el usuario no activó el ahorro de datos.
- Motivos:
  - Exige descargar el archivo completo por segunda vez, porque el `<video>` usa Range y su caché no se puede leer.
  - Con videos de 200 MB o más duplicaría el consumo de datos (por ejemplo, la muestra real tiene 222 MB).
  - Se usa SHA-256 incremental en JS cediendo el hilo cada ~12 ms. No se usa Worker, para no abrir `worker-src`, y `crypto.subtle` no admite hash incremental.
- Si se supera el tamaño, el pie indica «no verificada (archivo grande)». Si no coincide, indica «no coincide con la publicada», resaltado, sin detener la reproducción.
- La **traza** sí se verifica siempre y de forma bloqueante con `crypto.subtle`, porque es pequeña.

## Riesgos residuales y recomendaciones

- **Servidor de medios comprometido.** Puede publicar a la vez una metadata y una traza coherentes entre sí: el SHA-256 protege la integridad del par, no su autenticidad. Para autenticidad haría falta firmar `metadata.json` (por ejemplo, con Ed25519 y la clave pública en `config.js`). Se propone para una versión posterior.
- **Teselas de Esri.** Son un tercero del que se cargan imágenes (sin scripts). Revise sus términos de uso para un sitio público (ver `AVISOS-TERCEROS.md`).
- **Trusted Types** no se activó: Leaflet usa `innerHTML` internamente para la atribución. Se puede evaluar en una versión posterior con una política propia.
- **Sin cabecera** (si el sitio se publica donde no se pueda aplicar `_headers`), `frame-ancestors` no tiene efecto.

## Verificación

- Pruebas unitarias: 48, incluidas las hostiles (prototipos, tipos erróneos, longitudes distintas, valores fuera de rango, coordenadas no válidas, límites, UTF-8 inválido, Content-Length falso), las reglas de código seguro, los términos prohibidos y la coherencia de la CSP.
- Pruebas E2E: 15, sin errores de consola ni violaciones de CSP en los casos normales. En los casos de error solo se admiten los 404 esperados.
