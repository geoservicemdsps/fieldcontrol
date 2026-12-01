# Control Aéreo: cómo publicarlo

## 1. Subir el visor a GitHub
1. En la nueva cuenta de GitHub, cree un repositorio vacío, por ejemplo `control-aereo`.
2. Descomprima `Control-Aereo-visor.zip` y suba **todo su contenido a la raíz del repositorio**, con «Add file → Upload files» o con Git. Las carpetas `pruebas/` y `herramientas/` no hacen falta para que el visor funcione, pero conviene subirlas para mantener el proyecto.
3. Publique el sitio con una de estas opciones:
   - **GitHub Pages:** Settings → Pages → rama `main`, carpeta `/ (root)`. GitHub Pages no aplica el archivo `_headers`. La seguridad básica viene en la etiqueta `<meta>` de la página, pero sin cabeceras HTTP.
   - **Cloudflare Pages (recomendado):** conecte el repositorio, deje el comando de compilación vacío y use `/` como directorio de salida. Cloudflare sí aplica `_headers`, que trae la CSP completa, HSTS y el control de incrustación.
4. Anote la dirección final del visor, por ejemplo `https://control-aereo.pages.dev` o un subdominio propio.

## 2. Publicar cada recorrido en el servidor de medios
Video Geotagged deja cada recorrido en `3_publicar\<ID>\`. Esos archivos se copian, sin cambiarles el nombre, a:

```
https://fotos360.mdmsps.com/fotos360/videos/<ID>/
    video.mp4
    traza.geojson
    metadata.json
    poster.jpg      (opcional)
```

El `<ID>` debe ser exactamente el nombre de la carpeta, por ejemplo `jardines-del-valle-20261113-0954`: letras, números, guion y guion bajo, hasta 64 caracteres.

## 3. Link de cada recorrido
- Consulta directa: `https://<dirección-del-visor>/?id=<ID>`
- Dentro de una ventana flotante (iframe) de otro sitio: `https://<dirección-del-visor>/?id=<ID>&embed=1`

Ese link se guarda en el campo que el sitio anfitrión usa para abrir el visor, igual que con las fotos 360. La guía `INTEGRACION.md` explica la ventana flotante.

## 4. Ajustes en el servidor `fotos360.mdmsps.com` (obligatorio)
Para la carpeta `/fotos360/videos/`:
- **Range:** el servidor debe responder `Accept-Ranges: bytes` y `206 Partial Content`. Sin esto no se puede saltar a un punto del video.
- **CORS:** agregar `Access-Control-Allow-Origin: https://<dirección-del-visor>` en `metadata.json`, `traza.geojson` y `video.mp4`, y `Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges`.
- **Tipos MIME:** `video/mp4` para el video, `application/json` para metadata.json y `application/geo+json` para traza.geojson, además de `X-Content-Type-Options: nosniff`.
- Servir por HTTPS y sin redirecciones.

## 5. Si el visor se va a incrustar en otro sitio
En `config.js`, ponga en `ANFITRIONES_PERMITIDOS` la dirección del sitio que abre la ventana flotante, por ejemplo `'https://sitio-anfitrion.ejemplo'`. Después ejecute `node herramientas/aplicar-config.mjs` y vuelva a subir `_headers`. Si la lista queda vacía, ningún sitio puede incrustar el visor.

## 6. Comprobación rápida
Abra `https://<dirección-del-visor>/?id=<ID>`. Debe mostrar el video y el mapa lado a lado, con la traza, el norte y el botón Calles/Imagen arriba, y la barra de velocidad y altura debajo.
- Si el video no carga, revise los puntos 2 y 4.
- Si dice «Este recorrido no tiene ubicación disponible», revise que `traza.geojson` sea el original exportado por Video Geotagged, sin modificar.
