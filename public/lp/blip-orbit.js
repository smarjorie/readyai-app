/* AI Paid Manager powered by Blip · fundo de órbitas de partículas (mesma linguagem visual do login da Blip).
   Uso: <canvas data-blip-orbit></canvas> dentro de um bloco com position:relative.
   Opções em data-*: data-tone="dark" (padrão, pontos azuis) ou "light" (pontos brancos, para fundo azul).
   Desenha uma vez e redesenha quando o tamanho muda; não anima, então não pesa na bateria. */
(function () {
  "use strict";
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  function draw(cv) {
    var box = cv.getBoundingClientRect();
    var W = Math.max(1, Math.round(box.width)), H = Math.max(1, Math.round(box.height));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = W * dpr; cv.height = H * dpr;
    var ctx = cv.getContext("2d"); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    var light = cv.getAttribute("data-tone") === "light" || document.documentElement.getAttribute("data-theme") === "light" && cv.classList.contains("orbit") && !!cv.closest(".hero");
    var rgb = light ? "255,255,255" : "70,150,255";
    var core = light ? "255,255,255" : "190,220,255";
    var rand = rng(7);
    var S = Math.max(W, H);
    var dens = parseFloat(cv.getAttribute("data-density") || "1") || 1;
    var cx, cy, rings;
    if (cv.getAttribute("data-layout") === "horizon") {
      // "planeta" nascendo embaixo do texto: o topo do arco fica em data-top (fração da altura)
      var top = parseFloat(cv.getAttribute("data-top") || ".6"), R = Math.max(W * 0.78, 700);
      cx = W * 0.5; cy = H * top + R;
      rings = [
        { r: R, band: R * 0.16, n: 7000, edge: 1, a0: Math.PI, a1: Math.PI * 2 },
        { r: R * 0.8, band: R * 0.14, n: 3200, edge: 0.5, a0: Math.PI, a1: Math.PI * 2 }
      ];
    } else {
      // centro fora da tela, embaixo à direita: os arcos atravessam a área como no login da Blip
      cx = W * 1.02; cy = H * 1.18;
      rings = [
        { r: S * 0.98, band: S * 0.15, n: 9000, edge: 1, a0: Math.PI * 0.98, a1: Math.PI * 1.62 },
        { r: S * 0.66, band: S * 0.20, n: 5200, edge: 0.7, a0: Math.PI * 0.96, a1: Math.PI * 1.66 }
      ];
    }
    var area = (W * H) / (1440 * 900);
    rings.forEach(function (g) {
      // brilho contínuo na borda externa do arco
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, g.r, g.a0, g.a1);
      ctx.strokeStyle = "rgba(" + rgb + "," + (0.55 * g.edge) + ")";
      ctx.lineWidth = 2; ctx.shadowColor = "rgba(" + rgb + ",.9)"; ctx.shadowBlur = 18; ctx.stroke();
      ctx.restore();
      var n = Math.round(g.n * dens * Math.min(1.2, Math.max(0.35, area)));
      for (var i = 0; i < n; i++) {
        var t = Math.pow(rand(), 2.8);           // mais pontos perto da borda
        var r = g.r - t * g.band;
        var a = g.a0 + rand() * (g.a1 - g.a0);
        var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (x < -4 || y < -4 || x > W + 4 || y > H + 4) continue;
        var al = Math.min(1, (1 - t) * (0.45 + rand() * 0.75)) * (0.6 + 0.4 * g.edge);
        var sz = 0.5 + rand() * (t < 0.08 ? 1.5 : 1.1);
        ctx.fillStyle = "rgba(" + rgb + "," + (al * 0.35).toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(x, y, sz * 2.4, 0, 6.2832); ctx.fill();
        ctx.fillStyle = "rgba(" + core + "," + al.toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(x, y, sz, 0, 6.2832); ctx.fill();
      }
    });
  }

  function mount(cv) {
    if (!cv || cv.__orbit) return; cv.__orbit = true;
    var raf = 0, redraw = function () { cancelAnimationFrame(raf); raf = requestAnimationFrame(function () { draw(cv); }); };
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(cv); else window.addEventListener("resize", redraw);
    draw(cv);
  }
  window.BlipOrbit = { mount: mount, draw: draw };
  // o site troca de tema mudando data-theme no <html>: redesenha com a cor certa
  if (window.MutationObserver) new MutationObserver(function () { var l = document.querySelectorAll("canvas[data-blip-orbit]"); for (var i = 0; i < l.length; i++) draw(l[i]); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  function init() { var l = document.querySelectorAll("canvas[data-blip-orbit]"); for (var i = 0; i < l.length; i++) mount(l[i]); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
