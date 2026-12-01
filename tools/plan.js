/* Draw a top-down plan of the world for debugging the layout. */
(() => {
  const w = window.__amsterdam.world;
  const c = document.createElement('canvas');
  c.width = 1400;
  c.height = 900;
  c.style.cssText =
    'position:fixed;inset:0;z-index:999999;width:100vw;height:100vh;background:#1d211c';
  document.body.appendChild(c);
  for (const el of document.querySelectorAll('.ui, .intro, .hud, header, footer')) el.style.display = 'none';
  const x = c.getContext('2d');
  x.fillStyle = '#1d211c';
  x.fillRect(0, 0, 1400, 900);

  const cx = 0;
  const cy = 300;
  const scale = 0.42;
  const tx = (wx, wy) => [(wx - cx) * scale + 700, (wy - cy) * scale + 450];

  // water
  x.lineCap = 'round';
  x.lineJoin = 'round';
  x.strokeStyle = '#2f5a72';
  for (const wy of w.waterways) {
    x.beginPath();
    wy.pts.forEach((p, i) => {
      const [a, b] = tx(p.x, p.y);
      if (i) x.lineTo(a, b);
      else x.moveTo(a, b);
    });
    x.lineWidth = Math.max(1.5, wy.width * scale);
    x.stroke();
  }
  // roads
  x.strokeStyle = '#6a6a5c';
  x.lineWidth = 1;
  for (const r of w.roads) {
    x.beginPath();
    r.pts.forEach((p, i) => {
      const [a, b] = tx(p.x, p.y);
      if (i) x.lineTo(a, b);
      else x.moveTo(a, b);
    });
    x.stroke();
  }
  // buildings
  for (const b of w.buildings) {
    x.fillStyle = b.special ? '#ff3355' : b.district === 'canal' ? '#d8caa4' : '#b9ad91';
    const [a, bb] = tx(b.x, b.y);
    x.fillRect(
      a - (b.w * scale) / 2,
      bb - (b.d * scale) / 2,
      Math.max(1.4, b.w * scale),
      Math.max(1.4, b.d * scale),
    );
  }
  // labels
  x.fillStyle = '#fff';
  x.font = '13px monospace';
  const marks = [
    ['Dam', 15, 365],
    ['OudeKerk', -70, 480],
    ['Wester', -300, 430],
    ['Zuider', 205, 455],
    ['Noorder', -30, 276],
    ['VOC', 560, 560],
    ['IJ', 0, 760],
  ];
  for (const [n, mx, my] of marks) {
    const [a, b] = tx(mx, my);
    x.fillText(n, a + 4, b - 4);
  }
  return 'plan drawn';
})();
