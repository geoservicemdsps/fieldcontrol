#!/usr/bin/env node
// Verifica el SHA-256 de las dependencias vendorizadas. Al actualizar una, cambie su hash aquí y en AVISOS-TERCEROS.md.
// Leaflet 1.9.4: hashes de package/dist/ del tarball npm leaflet-1.9.4.tgz
// (integrity sha512-nxS1ynzJOmOlHp+iL3FyWqK89GtNL8U8rvlMOsQdTTssxZwCXh8N2NB3GDQOL+YR3XnWyZAxwQixURb+FA74PA==).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Se aceptan dos hashes por archivo: el original (fin de línea CRLF del paquete npm) y el mismo
// contenido con fin de línea LF, porque subir los archivos por la web de GitHub normaliza CRLF→LF.
// El contenido es idéntico en ambos casos; cualquier otro cambio sigue rechazándose.
export const ESPERADOS = Object.freeze({
  'vendor/leaflet/leaflet.js': ['db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a'],
  'vendor/leaflet/leaflet.css': ['a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6', '337bfca5cabd03b39815b2700febe2b3b7edf55921c59cd49f88ecb328212303'],
  'vendor/leaflet/LICENSE': ['53e8dc25862014e4324741ca18fbe3611e11d42ef69f59f86ea8c5389647d4cb', 'bbc959aaef7488b38942e7f05cfd1244351f8bce54261951ea17dd7cf60f894b']
});
export function verificar(raiz = RAIZ) {
  const fallos = [];
  for (const [rel, h] of Object.entries(ESPERADOS)) {
    const p = path.join(raiz, rel);
    const real = fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'ausente';
    if (!h.includes(real)) fallos.push(rel + ': ' + real);
  }
  return fallos;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const f = verificar();
  if (f.length) { console.error('SHA-256 no coincide:\n  ' + f.join('\n  ')); process.exit(1); }
  console.log('Dependencias vendorizadas verificadas (' + Object.keys(ESPERADOS).length + ' archivos).');
}
