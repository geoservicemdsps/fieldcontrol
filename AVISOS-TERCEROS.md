# Avisos de terceros

## Leaflet 1.9.4

- Licencia: **BSD 2-Clause**. El texto completo está en `vendor/leaflet/LICENSE`.
- Copyright (c) 2010-2023, Vladimir Agafonkin; (c) 2010-2011, CloudMade.
- Origen: paquete npm `leaflet@1.9.4`. Integridad del tarball: `sha512-nxS1ynzJOmOlHp+iL3FyWqK89GtNL8U8rvlMOsQdTTssxZwCXh8N2NB3GDQOL+YR3XnWyZAxwQixURb+FA74PA==`.
- SHA-256 de los archivos incluidos, verificados con `herramientas/verificar-vendor.mjs`:

| Archivo | SHA-256 |
|---|---|
| `vendor/leaflet/leaflet.js` | `db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a` |
| `vendor/leaflet/leaflet.css` | `a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6` |
| `vendor/leaflet/LICENSE` | `53e8dc25862014e4324741ca18fbe3611e11d42ef69f59f86ea8c5389647d4cb` |

- El mapa muestra el enlace «Leaflet» en la atribución.

## Mapas base de Esri (servicios en línea, no incluidos en el repositorio)

- **World Street Map** (Calles). Atribución: «Sources: Esri, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), NOSTRA, © OpenStreetMap contributors, and the GIS User Community».
- **World Imagery** (Imagen). Atribución: «Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community».
- La atribución se muestra siempre en el mapa y cambia con el mapa base.
- **Nota:**
  - Antes de publicar el visor para uso público, el titular debe **revisar los términos de uso de los servicios de Esri** (ArcGIS Online / Esri Master License Agreement y los términos de cada servicio). Pueden exigir una cuenta, una clave de API o una licencia según el volumen y el tipo de uso.
  - Esri anunció el retiro de World Street Map. Conviene prever otra fuente para «Calles», que se cambia en `config.js` → `TESELAS`.
- Los datos de OpenStreetMap incluidos en World Street Map están bajo la licencia ODbL (© colaboradores de OpenStreetMap).

## Herramientas de desarrollo (no se distribuyen con el sitio)

- **Playwright** (Apache-2.0) y **Chromium** (BSD y otras): pruebas E2E.
- **FFmpeg** (LGPL/GPL según compilación): genera videos sintéticos de prueba.
- **Fuente DejaVu** (licencia libre de Bitstream Vera): texto del video sintético.
