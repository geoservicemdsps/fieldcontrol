#!/usr/bin/env bash
# Genera un video SINTÉTICO de prueba (no es un vuelo real) y su póster.
# Uso: bash herramientas/generar-video.sh [salida.mp4] [segundos]
# Requisitos: ffmpeg con libx264 y drawtext; fuente DejaVu.
set -euo pipefail
SAL=${1:-muestras/videos/demo-sintetico/video.mp4}
DUR=${2:-60}
FM=/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf
mkdir -p "$(dirname "$SAL")"
ffmpeg -y -hide_banner -loglevel error \
  -f lavfi -i "testsrc2=size=640x360:rate=30:duration=${DUR}" \
  -vf "eq=saturation=0.35:brightness=-0.12,drawbox=x=0:y=0:w=iw:h=40:color=black@0.55:t=fill,drawtext=fontfile=${FM}:text='VIDEO SINTETICO DE PRUEBA':x=12:y=11:fontsize=18:fontcolor=0xffc21a,drawtext=fontfile=${FM}:text='T+ %{pts\:hms}':x=12:y=h-40:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.5,format=yuv420p" \
  -c:v libx264 -profile:v main -preset veryfast -crf 32 -g 30 -keyint_min 30 -sc_threshold 0 -an -movflags +faststart "$SAL"
ffmpeg -y -hide_banner -loglevel error -ss 2 -i "$SAL" -frames:v 1 -q:v 5 "$(dirname "$SAL")/poster.jpg"
ls -l "$SAL"
