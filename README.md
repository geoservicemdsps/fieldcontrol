# Control Aéreo

Visor web **de solo consulta** para recorridos de dron: video y mapa lado a lado, traza sincronizada, marcador con rumbo y perfil de velocidad y altura. Es un producto de **Inversiones de Innovación y Desarrollo de Proyectos S. de R.L.** El nombre es provisional y se cambia en un solo lugar: `config.js`.

## Uso

```
https://<dominio-del-visor>/?id=<ID>            vista completa (link directo)
https://<dominio-del-visor>/?id=<ID>&embed=1    modo incrustado (iframe en una ventana flotante)
```

- `ID` cumple `^[A-Za-z0-9_-]{1,64}$`. Cualquier otro parámetro se ignora. El visor **no acepta URL de medios por parámetro**.
- Los medios se leen de `BASE_MEDIOS` + `<ID>/`. Por defecto la base es `https://fotos360.mdmsps.com/fotos360/videos/`. En esa carpeta van:
  - `video.mp4`: H.264 con `+faststart`, servido con soporte de Range.
  - `traza.geojson`: esquema `vg-dronetrack/1.0` o el heredado `sps-dronetrack/1.0`.
  - `metadata.json`: esquema `vg-dronevideo-meta/1.0` o el heredado `sps-dronevideo-meta/1.0`.
  - `poster.jpg`: opcional.

## Funciones

- **Disposición:** video y mapa lado a lado. En móvil o en pantalla vertical se apilan con el video arriba y el mapa abajo. Bajo el video no hay fila de telemetría.
- **Mapa:**
  - Botón para cambiar el mapa base entre Calles e Imagen (Esri World Street Map y World Imagery, con atribución).
  - Indicador de norte.
  - «Seguir dron», que se desactiva al arrastrar el mapa.
  - Tramo recorrido pintado y marcador del dron con rumbo.
  - Clic en la traza: el video salta a ese punto.
- **Perfil bajo el mapa:** velocidad en km/h (línea) y altura relativa en m (área), con los huecos GPS sombreados.
  - El cursor está sincronizado con el video.
  - Clic o arrastre en el perfil: el video salta a ese punto.
  - También funciona con teclado (rol `slider`).
- **Cabecera y pie:**
  - La cabecera muestra el título y la fecha local del recorrido.
  - El pie muestra la unidad responsable, la licencia, «Aprobado <fecha>» y el estado de integridad del video.
- **Teclado:** Espacio (reproducir o pausar), ←/→ (±5 s), Mayús+←/→ (±1 s), Inicio y Fin, F (pantalla completa), S (seguir dron) y ESC.
- **Tiempos:**
  - El visor reproduce solo `video.inicio_s`–`video.fin_s`.
  - `gap_after` y los saltos de tiempo grandes se muestran como huecos.
  - **`t_offset_s`:** el `t` de la traza ya está en tiempo del video publicado (así lo exporta el generador), por eso `t_offset_s` es informativo y **no se vuelve a sumar**. Si un productor publica `t` sin desfase aplicado, ponga `APLICAR_T_OFFSET: true` en `config.js`. **El titular debe confirmar esta decisión.**
- **Errores:**
  - «No se pudo cargar el video. La traza sigue disponible.»: el perfil sigue moviendo el marcador.
  - «Este recorrido no tiene ubicación disponible.»: aparece si la traza falta, no es válida o su SHA-256 no coincide.

## Estructura

| Ruta | Contenido |
|---|---|
| `index.html` | Página del visor |
| `config.js` | **Única configuración**: nombre, titular, base de medios, anfitriones permitidos, límites, teselas |
| `_headers` | Cabeceras para Cloudflare Pages (generado) |
| `demo-incrustado.html` | Ejemplo de sitio anfitrión con ventana flotante |
| `src/nucleo.js` | Lógica pura: validación, esquemas, interpolación, SHA-256 (probada con `node --test`) |
| `src/visor.js`, `src/grafico.js`, `src/estilos.css` | Interfaz del visor |
| `src/demo-incrustado.*` | Interfaz de la demo |
| `vendor/leaflet/` | Leaflet 1.9.4 (SHA-256 verificado) |
| `herramientas/` | `aplicar-config.mjs`, `verificar-vendor.mjs`, `generar-video.sh`, `generar-muestra.mjs`, `servidor.py` |
| `muestras/` | Muestra **sintética** (`demo-sintetico`) y cobertura de la demo |
| `pruebas/` | Unitarias (`unitarias/`) y E2E con Playwright (`e2e/`) |

## Configurar y publicar

1. Edite `config.js`: `NOMBRE`, `BASE_MEDIOS` y `ANFITRIONES_PERMITIDOS`.
2. Ejecute `node herramientas/aplicar-config.mjs`, que actualiza la CSP de las páginas, `<title>` y `_headers`.
3. Ejecute `npm run verificar`, que comprueba el SHA-256 de Leaflet y que la configuración esté aplicada.
4. Publique la carpeta como sitio estático. En Cloudflare Pages no hace falta ningún paso de compilación y la carpeta de salida es la raíz. `_headers` aplica la CSP con `frame-ancestors`.
5. Prepare el **servidor de medios** según `INTEGRACION.md` (CORS y Range).

## Pruebas

```
npm test                 # unitarias (node --test)
npm run test:e2e         # E2E (Playwright + Chromium; requiere ffmpeg y python3)
VISOR_MUESTRA_REAL=<carpeta con metadata.json y traza.geojson> npm run test:e2e   # + capturas con datos reales
npm run muestra && npm run servidor   # demo local: http://127.0.0.1:8811/?id=demo-sintetico
```

Las muestras reales **no** se versionan: solo se usan localmente para capturas (`capturas/` está en `.gitignore`).

Documentos: `INTEGRACION.md`, `SEGURIDAD.md`, `LICENCIA.md`, `AVISOS-TERCEROS.md` y `AVANCE.md`.
