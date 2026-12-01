/*
 * grafico.js — Perfil de velocidad (km/h, línea) y altura relativa (m, área) bajo el mapa.
 * La curva se dibuja una sola vez (y al cambiar tamaño o tema); el cursor es un elemento DOM movido
 * con transform, a ≤ 15 Hz. Clic/arrastre o flechas = saltar el video.
 */
(function (raiz) {
  'use strict';
  const N = raiz.VisorNucleo;

  function cssVar(el, n) { return getComputedStyle(el).getPropertyValue(n).trim(); }

  /**
   * opts: { raiz (elemento role=slider), lienzo, canvas, cursor, hover, valor, leyHueco,
   *         P (traza preparada), rango [ini, fin], alSaltar(t), textoValor(t) }
   */
  function crearGrafico(opts) {
    const el = opts.raiz, lienzo = opts.lienzo, cv = opts.canvas, cur = opts.cursor, hov = opts.hover;
    const P = opts.P, tr = P.tr;
    let ini = opts.rango[0], fin = opts.rango[1];
    const D = { w: 0, h: 0, dpr: 1 };
    let tActual = ini, arrastrando = false, hoverT = null, pendiente = 0;
    const M = { izq: 34, der: 40, arr: 6, aba: 16 };

    const kmh = tr.spd ? Float64Array.from(tr.spd, (v) => v * 3.6) : null;
    const tramosHueco = N.tramos(P).huecos;
    if (opts.leyHueco) opts.leyHueco.hidden = tramosHueco.length === 0;

    const x = (t) => M.izq + (t - ini) / (fin - ini) * (D.w - M.izq - M.der);
    const tx = (px) => ini + (px - M.izq) / (D.w - M.izq - M.der) * (fin - ini);

    function medir() {
      const r = lienzo.getBoundingClientRect();
      D.dpr = Math.min(3, window.devicePixelRatio || 1);
      D.w = Math.max(1, Math.round(r.width)); D.h = Math.max(1, Math.round(r.height));
      cv.width = Math.round(D.w * D.dpr); cv.height = Math.round(D.h * D.dpr);
    }

    function dibujar() {
      medir();
      const g = cv.getContext('2d');
      g.setTransform(D.dpr, 0, 0, D.dpr, 0, 0);
      g.clearRect(0, 0, D.w, D.h);
      const col = { rej: cssVar(el, '--rejilla'), txt: cssVar(el, '--text-2'), alt: cssVar(el, '--alt'), altL: cssVar(el, '--alt-linea'), vel: cssVar(el, '--vel'), hueco: cssVar(el, '--hueco'), fuente: cssVar(el, '--fuente') };
      const y0 = M.arr, y1 = D.h - M.aba, alto = y1 - y0;
      const ancho = Math.max(1, Math.floor(D.w - M.izq - M.der));
      g.font = '10.5px ' + col.fuente;
      g.textBaseline = 'middle';
      // escalas
      const aMin = Math.min(0, Math.floor(N.minimo(tr.alt) / 10) * 10 || 0);
      const aMax = N.topeEje(N.maximo(tr.alt), 20, 20);
      const sMax = N.topeEje(N.maximo(kmh), 10, 10);
      const ya = (a) => y1 - (a - aMin) / (aMax - aMin) * alto;
      const ys = (s) => y1 - Math.min(s, sMax) / sMax * alto;
      // rejilla y etiquetas de altura (izquierda) y velocidad (derecha)
      g.strokeStyle = col.rej; g.lineWidth = 1;
      const pa = aMax - aMin > 150 ? 50 : aMax - aMin > 60 ? 20 : 10;
      g.fillStyle = col.altL; g.textAlign = 'right';
      for (let a = Math.ceil(aMin / pa) * pa; a <= aMax; a += pa) {
        const y = Math.round(ya(a)) + 0.5;
        g.beginPath(); g.moveTo(M.izq, y); g.lineTo(D.w - M.der, y); g.stroke();
        if (tr.alt) g.fillText(String(a), M.izq - 5, y);
      }
      if (kmh) {
        g.fillStyle = col.vel; g.textAlign = 'left';
        const ps = sMax > 60 ? 20 : 10;
        for (let s = 0; s <= sMax; s += ps) g.fillText(String(s), D.w - M.der + 5, ys(s));
      }
      // eje de tiempo (relativo al inicio del rango)
      g.fillStyle = col.txt; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      const dur = fin - ini, pasos = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
      const objetivo = dur / Math.max(2, Math.floor(ancho / 70));
      const paso = pasos.find((p) => p >= objetivo) || 3600;
      for (let t = 0; t <= dur + 1e-6; t += paso) {
        const px = Math.round(x(ini + t)) + 0.5;
        g.beginPath(); g.moveTo(px, y0); g.lineTo(px, y1); g.strokeStyle = col.rej; g.stroke();
        g.fillText(N.mmss(t), Math.min(Math.max(px, M.izq + 12), D.w - M.der - 12), D.h - 3);
      }
      // huecos GPS
      g.fillStyle = col.hueco;
      for (const h of tramosHueco) { const xa = x(tr.t[h[0]]), xb = x(tr.t[h[1]]); g.fillRect(xa, y0, Math.max(2, xb - xa), alto); }
      // área de altura
      if (tr.alt) {
        const s = N.muestrearSerie(tr.t, tr.alt, ini, fin, ancho);
        g.beginPath(); let abierto = false, ult = 0;
        for (let i = 0; i < ancho; i++) { if (Number.isNaN(s[i])) continue; const px = M.izq + i; if (!abierto) { g.moveTo(px, y1); abierto = true; } g.lineTo(px, ya(s[i])); ult = px; }
        if (abierto) { g.lineTo(ult, y1); g.closePath(); g.fillStyle = col.alt; g.fill(); }
        trazar(g, s, ya, col.altL, 1.3);
      }
      if (kmh) trazar(g, N.muestrearSerie(tr.t, kmh, ini, fin, ancho), ys, col.vel, 1.8);
      if (!tr.alt && !kmh) { g.fillStyle = col.txt; g.textAlign = 'center'; g.fillText('Sin datos de velocidad ni altura', D.w / 2, D.h / 2); }
      mover(tActual, true);
    }
    function trazar(g, s, fy, color, grosor) {
      g.beginPath(); let abierto = false;
      for (let i = 0; i < s.length; i++) {
        if (Number.isNaN(s[i])) { abierto = false; continue; }
        const px = M.izq + i;
        if (!abierto) { g.moveTo(px, fy(s[i])); abierto = true; } else g.lineTo(px, fy(s[i]));
      }
      g.strokeStyle = color; g.lineWidth = grosor; g.lineJoin = 'round'; g.stroke();
    }

    const moverLimitado = N.limitarFrecuencia(() => aplicarCursor(), 15);
    function aplicarCursor() {
      if (!D.w) return;
      const t = Math.min(fin, Math.max(ini, tActual));
      cur.hidden = false;
      cur.style.transform = 'translateX(' + x(t).toFixed(1) + 'px)';
      el.setAttribute('aria-valuenow', String(Math.round(t - ini)));
      el.setAttribute('aria-valuetext', N.mmss(t - ini) + ' de ' + N.mmss(fin - ini));
      if (hoverT === null && opts.valor) opts.valor.textContent = opts.textoValor(t);
    }
    function mover(t, forzar) { tActual = t; moverLimitado(forzar === true); }

    function tDesdeEvento(e) {
      const r = lienzo.getBoundingClientRect();
      return Math.min(fin, Math.max(ini, tx(e.clientX - r.left)));
    }
    const saltarLimitado = N.limitarFrecuencia(() => opts.alSaltar(pendiente), 15);
    lienzo.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      arrastrando = true; lienzo.setPointerCapture(e.pointerId);
      pendiente = tDesdeEvento(e); opts.alSaltar(pendiente); saltarLimitado(true);
    });
    lienzo.addEventListener('pointermove', (e) => {
      const t = tDesdeEvento(e);
      if (arrastrando) { pendiente = t; saltarLimitado(); return; }
      hoverT = t;
      hov.hidden = false; hov.style.transform = 'translateX(' + x(t).toFixed(1) + 'px)';
      if (opts.valor) opts.valor.textContent = opts.textoValor(t);
    });
    function soltar(e) { if (!arrastrando) return; arrastrando = false; pendiente = tDesdeEvento(e); opts.alSaltar(pendiente); }
    lienzo.addEventListener('pointerup', soltar);
    lienzo.addEventListener('pointercancel', () => { arrastrando = false; });
    lienzo.addEventListener('pointerleave', () => { hoverT = null; hov.hidden = true; aplicarCursor(); });
    el.addEventListener('keydown', (e) => {
      let d = null;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') d = e.shiftKey ? -1 : -5;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') d = e.shiftKey ? 1 : 5;
      else if (e.key === 'Home') { opts.alSaltar(ini); e.preventDefault(); e.stopPropagation(); return; }
      else if (e.key === 'End') { opts.alSaltar(fin); e.preventDefault(); e.stopPropagation(); return; }
      if (d === null) return;
      e.preventDefault(); e.stopPropagation();
      opts.alSaltar(Math.min(fin, Math.max(ini, tActual + d)));
    });

    let rafRedim = 0;
    const ro = new ResizeObserver(() => { cancelAnimationFrame(rafRedim); rafRedim = requestAnimationFrame(dibujar); });
    ro.observe(lienzo);
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', String(Math.round(fin - ini)));

    return {
      dibujar,
      mover,
      fijarRango(a, b) { ini = a; fin = b; el.setAttribute('aria-valuemax', String(Math.round(fin - ini))); dibujar(); },
      redibujos: 0
    };
  }

  raiz.VisorGrafico = Object.freeze({ crearGrafico });
})(self);
