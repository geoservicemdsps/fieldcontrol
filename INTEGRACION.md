# Integración en un sitio anfitrión

Un sitio puede abrir el visor de dos maneras. En ninguna de las dos el anfitrión pasa URL de medios: solo pasa el `ID`.

## 1. Link directo

Es la forma más simple, la misma que usan los enlaces a fotos 360. Por ejemplo, en el atributo `ruta` de una capa de cobertura:

```
https://<dominio-del-visor>/?id=<ID>
```

Ábralo con `target="_blank" rel="noopener noreferrer"`.

## 2. Iframe en una ventana flotante

La demo `demo-incrustado.html` es la implementación de referencia. Para verla en local: `npm run muestra && npm run servidor` y abra `http://127.0.0.1:8811/demo-incrustado.html`.

### Pasos en el anfitrión

1. La capa de cobertura tiene un atributo `ruta` con el link del visor (`…/?id=<ID>`).
2. Al hacer clic, **valide** la ruta. Así lo hace `validarRuta()` en la demo:
   - el origen es exactamente el del visor;
   - la ruta es `/` o `/index.html`;
   - el único parámetro es `id`, que cumple `^[A-Za-z0-9_-]{1,64}$`;
   - no lleva credenciales ni `#`.
3. Abra la ventana flotante con `src = <link>&embed=1`.

### Comportamiento de la ventana

- Es arrastrable por la cabecera y redimensionable por la esquina.
- Tiene un botón de pantalla completa (llena la ventana del navegador), «abrir en pestaña nueva» y cerrar.
- ESC sale de pantalla completa y, si no está en pantalla completa, cierra.
- Tamaños: mini en escritorio (62 % × 64 %), tableta (≤ 1024 px, 86 % × 70 %), móvil (≤ 600 px, hoja inferior a todo el ancho, sin arrastre) y móvil horizontal.

### iframe recomendado

```html
<iframe src="https://<dominio-del-visor>/?id=<ID>&embed=1"
        title="Visor del recorrido"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        allow="fullscreen"
        referrerpolicy="strict-origin"
        loading="lazy"></iframe>
```

- `allow-scripts allow-same-origin` es necesario: el visor ejecuta JS y lee sus medios con CORS desde su propio origen. Esta combinación solo es segura si el visor está en un **origen distinto** del anfitrión, que es el caso normal: con el mismo origen, el iframe podría quitarse el sandbox.
- `allow-popups allow-popups-to-escape-sandbox` sirven para el botón «abrir en pestaña nueva». Puede omitirlos si no quiere ese botón.
- **No** agregue `allow-top-navigation`, `allow-forms`, `allow-modals` ni `allow-downloads`.
- `allow="fullscreen"` permite la tecla F dentro del visor.
- `referrerpolicy="strict-origin"` envía solo el origen del anfitrión. El visor lo usa para dirigir su único mensaje (ver abajo).

### CSP del anfitrión

El anfitrión necesita `frame-src https://<dominio-del-visor>`.

## frame-ancestors (configurable)

Qué sitios pueden incrustar el visor se controla con `ANFITRIONES_PERMITIDOS` en `config.js`. Por ejemplo, `['https://www.ejemplo.com']`. Después ejecute `node herramientas/aplicar-config.mjs`, que escribe `frame-ancestors 'self' <anfitriones>` en `_headers`.

- `frame-ancestors` **no funciona en `<meta>`**: requiere la cabecera HTTP, es decir, Cloudflare Pages con `_headers` o un servidor equivalente.
- Sin esa cabecera (por ejemplo, en GitHub Pages) cualquier sitio podría incrustar el visor. Es un riesgo bajo porque el visor es de solo consulta, pero conviene evitarlo.

## Mensaje del visor al anfitrión

Con ESC, cuando el foco está dentro del iframe, el visor envía:

```js
{ tipo: 'visor-recorridos', accion: 'cerrar', id: '<ID>' }
```

- El origen de destino es exacto, nunca `'*'`. Se obtiene de `location.ancestorOrigins` o del referrer, y solo se envía si es el propio origen o uno de `ANFITRIONES_PERMITIDOS`.
- El anfitrión debe validar `e.origin === ORIGEN_VISOR`, `e.source === iframe.contentWindow` y los campos exactos. El visor no acepta ningún mensaje entrante.

## Servidor de medios (requisitos)

| Requisito | Motivo |
|---|---|
| HTTPS | El visor rechaza bases `http:` (salvo loopback en pruebas) |
| **Range** (`Accept-Ranges: bytes`, respuestas 206) | Saltar en el video (desde la traza o el perfil) |
| **CORS**: `Access-Control-Allow-Origin: https://<dominio-del-visor>` en `metadata.json`, `traza.geojson` y `video.mp4` | `fetch` de metadata y traza con validación; verificación opcional del SHA-256 del video |
| `Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges` | Límite de tamaño y Range |
| `Content-Type`: `video/mp4`, `application/geo+json` (o `application/json`), `application/json`, `image/jpeg` | Tipos correctos con `nosniff` |
| Sin redirecciones | Las peticiones usan `redirect: 'error'` |
| Sin cookies ni autenticación | Las peticiones usan `credentials: 'omit'` |

- La reproducción del video **no** necesita CORS, porque el elemento `<video>` no usa `crossorigin`.
- La verificación del SHA-256 del video sí necesita CORS. Si falta, el pie muestra «no se pudo verificar» y el video se reproduce igual.

Ejemplo de reglas, en Apache `.htaccess` dentro de `videos/`:

```apache
Header set Access-Control-Allow-Origin "https://<dominio-del-visor>"
Header set Access-Control-Expose-Headers "Content-Length, Content-Range, Accept-Ranges"
Header set X-Content-Type-Options "nosniff"
AddType application/geo+json .geojson
```
