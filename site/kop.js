'use strict';
/**
 * De kop van de website: een collectie die je echt doorscrolt, zoals het canvas in de app.
 * Beelden liggen vrij verspreid op een vlak dat zich herhaalt. Scrollen schuift je erdoorheen, slepen (met de muis) ook,
 * en als je niets doet drijft het zacht. Beelden achter de naam in het midden worden doorzichtig, zodat de tekst leesbaar blijft.
 */
(() => {
  const kop = document.querySelector('.kop'), wand = kop && kop.querySelector('.kop-wand'), midden = kop && kop.querySelector('.kop-midden'), menu = kop && kop.querySelector('.nav');
  if (!wand) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const hash = s => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return ((x >>> 0) % 10007) / 10007; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrapD = (d, n) => d - Math.round(d / n) * n;
  let items = [], tiles = [], Wd = 1, Hd = 1, gap = 0, live = new Map();
  let sx = 0, sy = 0, dx = 0, dy = 0, vx = 0, vy = 0, drift = 0, speed = 0, scrolled = 0, drag = null, quiet = 0;

  function layout() {
    const vw = wand.clientWidth, vh = wand.clientHeight; if (!vw || !items.length) return;
    const unit = clamp(Math.min(vw, vh) * 0.27, 120, 330); gap = unit * 0.16;
    const dims = items.map(it => { const f = 1 + (hash(it.n) - 0.5) * 0.6, ar = clamp(it.h / it.w, 0.55, 1.8), w = Math.sqrt((unit * f) ** 2 * 0.8 / ar); return { w, h: w * ar }; });
    const A = dims.reduce((s, d) => s + (d.w + gap) * (d.h + gap), 0) / 0.5;
    Wd = Math.max(Math.sqrt(A * vw / vh), vw * 1.2); Hd = Math.max(A / Wd, vh * 1.2);
    const n = items.length, cols = Math.max(1, Math.round(Math.sqrt(n * Wd / Hd))), rows = Math.ceil(n / cols), cw = Wd / cols, ch = Hd / rows;
    tiles = items.map((it, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      return { it, ...dims[i], x: (c + 0.5 + (r % 2 ? 0.25 : -0.25) + (hash(it.n + 'x') - 0.5) * 0.5) * cw, y: (r + 0.5 + (hash(it.n + 'y') - 0.5) * 0.5) * ch, ph: hash(it.n + 'p') * 6.28, k: i };
    });
    // overlappende beelden uit elkaar duwen
    for (let k = 0; k < 220; k++) {
      let moved = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = tiles[i], b = tiles[j], ddx = wrapD(b.x - a.x, Wd), ox = (a.w + b.w) / 2 + gap - Math.abs(ddx); if (ox <= 0) continue;
        const ddy = wrapD(b.y - a.y, Hd), oy = (a.h + b.h) / 2 + gap - Math.abs(ddy); if (oy <= 0) continue;
        if (ox < oy) { const s = ddx >= 0 ? 1 : -1; a.x -= s * ox * 0.51; b.x += s * ox * 0.51; } else { const s = ddy >= 0 ? 1 : -1; a.y -= s * oy * 0.51; b.y += s * oy * 0.51; }
        moved++;
      }
      if (!moved) break;
    }
    for (const node of live.values()) node.remove(); live.clear();
  }

  function frame(now) {
    const vw = wand.clientWidth, vh = wand.clientHeight, r = kop.getBoundingClientRect();
    // hoe ver je door de kop heen gescrold bent (0 bovenaan, 1 als hij wegschuift)
    const p = clamp(-r.top / Math.max(1, kop.offsetHeight - innerHeight), 0, 1);
    scrolled += (p * Hd * 0.85 - scrolled) * (calm.matches ? 1 : 0.12);
    kop.style.setProperty('--door', p.toFixed(3));
    if (r.bottom > 0) {
      if (!drag) { dx += vx; dy += vy; vx *= 0.93; vy *= 0.93; }
      const idle = !drag && now - quiet > 900 && !calm.matches;
      speed += ((idle ? 0.28 : 0) - speed) * 0.04; drift += speed;
      sx = dx + drift * 0.35; sy = dy + drift + scrolled;
      const used = new Set(), bob = calm.matches ? 0 : 3, w0 = wand.getBoundingClientRect(), m = midden.getBoundingClientRect(), pad = 28;
      // het vlak van de tekst in het midden (en de menubalk bovenin), gemeten ten opzichte van de wand
      const zones = [{ l: m.left - w0.left - pad, t: m.top - w0.top - pad, r: m.right - w0.left + pad, b: m.bottom - w0.top + pad }, { l: 0, t: 0, r: vw, b: menu ? menu.offsetHeight : 0 }];
      for (const t of tiles) {
        const bx = t.x - t.w / 2 - sx + Math.sin(now * 0.0003 + t.ph) * bob, by = t.y - t.h / 2 - sy + Math.cos(now * 0.00026 + t.ph) * bob;
        for (let i = Math.ceil((-t.w - bx) / Wd); bx + i * Wd < vw; i++) for (let j = Math.ceil((-t.h - by) / Hd); by + j * Hd < vh; j++) {
          const key = t.k + '|' + i + '|' + j; used.add(key);
          let node = live.get(key);
          if (!node) { node = new Image(); node.src = t.it.src; node.alt = ''; node.draggable = false; node.className = 'kop-beeld'; node.style.width = t.w + 'px'; node.style.height = t.h + 'px'; wand.append(node); live.set(key, node); }
          const x = bx + i * Wd, y = by + j * Hd;
          // hoe ver het beeld van de tekst (en het menu) af ligt; erachter wordt het bijna doorzichtig
          let near = Infinity;
          for (const z of zones) near = Math.min(near, Math.hypot(Math.max(0, z.l - (x + t.w), x - z.r), Math.max(0, z.t - (y + t.h), y - z.b)));
          const k = clamp(near / 150, 0, 1);
          node.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
          node.style.opacity = (0.07 + 0.93 * k * k * (3 - 2 * k)).toFixed(2);
        }
      }
      for (const [key, node] of live) if (!used.has(key)) { node.remove(); live.delete(key); }
    }
    requestAnimationFrame(frame);
  }

  // slepen met de muis; op een aanraakscherm scrolt de pagina gewoon
  wand.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, lx: 0, ly: 0 }; vx = vy = 0; wand.setPointerCapture(e.pointerId); kop.classList.add('sleept'); });
  wand.addEventListener('pointermove', e => { quiet = performance.now(); if (!drag) return; const mx = e.clientX - drag.x, my = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; dx -= mx; dy -= my; drag.lx = -mx; drag.ly = -my; });
  const up = () => { if (!drag) return; vx = clamp(drag.lx, -50, 50); vy = clamp(drag.ly, -50, 50); drag = null; quiet = performance.now(); kop.classList.remove('sleept'); };
  wand.addEventListener('pointerup', up); wand.addEventListener('pointercancel', up);
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layout, 150); });

  fetch('demo/voorbeelden/lijst.json').then(r => r.json()).then(names => Promise.all(names.map(n => new Promise(res => {
    const im = new Image(); im.onload = () => res({ n, w: im.naturalWidth, h: im.naturalHeight, src: im.src }); im.onerror = () => res(null); im.src = 'demo/voorbeelden/' + encodeURIComponent(n);
  })))).then(list => { items = list.filter(Boolean); layout(); kop.classList.add('klaar'); requestAnimationFrame(frame); }).catch(() => {});
})();
