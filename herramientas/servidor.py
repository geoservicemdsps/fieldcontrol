#!/usr/bin/env python3
"""
Servidor LOCAL de pruebas (solo 127.0.0.1). No usar en producción.

Levanta dos orígenes distintos:
  - SITIO  (http://127.0.0.1:<puerto>)        sirve el repositorio y aplica las cabeceras de _headers.
  - MEDIOS (http://127.0.0.1:<puerto_medios>) simula el servidor de medios: Range (206), CORS hacia el sitio.
En el sitio, la base de medios de producción se sustituye por la de MEDIOS en .html/.js y en _headers,
para que la CSP y config.js apunten al servidor local (el código del visor no tiene modo de prueba).

Uso: python3 herramientas/servidor.py --sitio . --medios <carpeta con videos/<ID>/...> [--puerto 8811] [--puerto-medios 8812]
"""
import argparse
import os
import re
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RANGO = re.compile(r"^bytes=(\d*)-(\d*)$")
TIPOS = {".geojson": "application/geo+json", ".json": "application/json", ".js": "text/javascript",
         ".mjs": "text/javascript", ".mp4": "video/mp4", ".css": "text/css", ".jpg": "image/jpeg"}


def base_produccion(sitio):
    txt = open(os.path.join(sitio, "config.js"), encoding="utf-8").read()
    m = re.search(r"BASE_MEDIOS:\s*'(https://[^/']+)", txt)
    return m.group(1)


def leer_headers(sitio):
    out = []
    ruta = os.path.join(sitio, "_headers")
    if not os.path.exists(ruta):
        return out
    bloque = None
    for linea in open(ruta, encoding="utf-8"):
        if linea.startswith("#") or not linea.strip():
            continue
        if not linea.startswith(" "):
            bloque = linea.strip()
            continue
        if bloque == "/*" and ":" in linea:
            k, v = linea.strip().split(":", 1)
            if k.lower() == "strict-transport-security":
                continue
            out.append((k.strip(), v.strip()))
    return out


class Base(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, **TIPOS}

    def log_message(self, *a):
        pass

    def send_head(self):
        ruta = self.translate_path(self.path)
        rango = self.headers.get("Range")
        if not rango or os.path.isdir(ruta) or not os.path.isfile(ruta):
            return super().send_head()
        m = RANGO.match(rango.strip())
        tam = os.path.getsize(ruta)
        if not m or (m.group(1) == "" and m.group(2) == ""):
            self.send_error(416)
            return None
        if m.group(1) == "":
            ini, fin = max(0, tam - int(m.group(2))), tam - 1
        else:
            ini = int(m.group(1))
            fin = int(m.group(2)) if m.group(2) else tam - 1
        if ini >= tam or fin < ini:
            self.send_response(416)
            self.send_header("Content-Range", "bytes */%d" % tam)
            self.end_headers()
            return None
        fin = min(fin, tam - 1)
        f = open(ruta, "rb")
        f.seek(ini)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(ruta))
        self.send_header("Content-Range", "bytes %d-%d/%d" % (ini, fin, tam))
        self.send_header("Content-Length", str(fin - ini + 1))
        self.end_headers()
        self._resto = fin - ini + 1
        return f

    def copyfile(self, fuente, destino):
        resto = getattr(self, "_resto", None)
        if resto is None:
            return super().copyfile(fuente, destino)
        try:
            while resto > 0:
                b = fuente.read(min(65536, resto))
                if not b:
                    break
                destino.write(b)
                resto -= len(b)
        except (BrokenPipeError, ConnectionResetError):
            pass
        self._resto = None


class Medios(Base):
    origen_sitio = ""

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Access-Control-Allow-Origin", self.origen_sitio)
        self.send_header("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges")
        self.send_header("Vary", "Origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Range")
        self.end_headers()


class Sitio(Base):
    sustituciones = []
    cabeceras = []

    def end_headers(self):
        for k, v in self.cabeceras:
            self.send_header(k, v)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_head(self):
        ruta = self.translate_path(self.path)
        if os.path.isfile(ruta) and os.path.splitext(ruta)[1] in (".html", ".js") and "/vendor/" not in ruta:
            txt = open(ruta, encoding="utf-8").read()
            for a, b in self.sustituciones:
                txt = txt.replace(a, b)
            datos = txt.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(ruta) + "; charset=utf-8")
            self.send_header("Content-Length", str(len(datos)))
            self.end_headers()
            from io import BytesIO
            return BytesIO(datos)
        return super().send_head()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sitio", default=".")
    ap.add_argument("--medios", required=True)
    ap.add_argument("--puerto", type=int, default=8811)
    ap.add_argument("--puerto-medios", type=int, default=8812)
    a = ap.parse_args()
    sitio = os.path.abspath(a.sitio)
    origen_sitio = "http://127.0.0.1:%d" % a.puerto
    origen_medios = "http://127.0.0.1:%d" % a.puerto_medios
    prod = base_produccion(sitio)
    Sitio.sustituciones = [(prod, origen_medios)]
    Sitio.cabeceras = [(k, v.replace(prod, origen_medios)) for k, v in leer_headers(sitio)]
    Medios.origen_sitio = origen_sitio
    s1 = ThreadingHTTPServer(("127.0.0.1", a.puerto), partial(Sitio, directory=sitio))
    s2 = ThreadingHTTPServer(("127.0.0.1", a.puerto_medios), partial(Medios, directory=os.path.abspath(a.medios)))
    threading.Thread(target=s2.serve_forever, daemon=True).start()
    print("LISTO sitio=%s medios=%s" % (origen_sitio, origen_medios), flush=True)
    try:
        s1.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
