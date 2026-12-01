import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../src/render/scene.ts', import.meta.url).pathname;
const src = readFileSync(file, 'utf8');
const lines = src.split('\n');

// drawWater runs from its signature to the line before the reflections map.
const start = lines.findIndex((l) => l.startsWith('  private drawWater('));
const end = lines.findIndex((l) => l.startsWith('  private reflections = new Map<'));
if (start < 0 || end < 0) throw new Error('anchors not found');

const replacement = `  private drawWater(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
    zoom: number,
    time: number,
    tint: string,
    weatherTint: string,
    wetness: number,
  ): void {
    const ctx = this.ctx;

    /* The shape of a channel never changes, so its outline, its banks
     * and its wet line are worked out once and kept.  Rebuilding them
     * every frame meant thousands of square roots and a fresh set of
     * path objects for no reason at all.
     */
    const visible: Waterway[] = [];
    for (const wy of w.waterways) {
      if (wy.pts.length < 2) continue;
      if (this.opts.phase >= 0 && waterPhaseOf(wy.district) > this.opts.phase) continue;
      let cx = 0;
      let cy = 0;
      for (const p of wy.pts) {
        cx += p.x;
        cy += p.y;
      }
      cx /= wy.pts.length;
      cy /= wy.pts.length;
      if (Math.hypot(cx - camX, cy - camY) > viewRadius + 700) continue;
      let onScreen = false;
      for (const p of wy.pts) {
        if (this.inView(p.x, p.y, wy.width)) {
          onScreen = true;
          break;
        }
      }
      if (!onScreen) continue;
      visible.push(wy);
    }
    if (!visible.length) return;

    /* ---- the bodies of the water ----
     * Dutch canal water is a dark mirror: the sky lies in a narrow sheen
     * across the middle, the banks fall into shadow, and the surface
     * carries fine wind ripples.  A broad gradient would read as a
     * swimming pool, so the tones stay close together.
     */
    for (const wy of visible) {
      const geo = this.waterGeo(wy);
      const g = ctx.createLinearGradient(0, geo.minY, 0, geo.maxY);
      g.addColorStop(0, tint);
      g.addColorStop(0.38, tint);
      g.addColorStop(0.5, weatherTint);
      g.addColorStop(0.62, tint);
      g.addColorStop(1, tint);
      ctx.fillStyle = g;
      ctx.fill(geo.ribbon);
    }

    /* One clip for all of the water rather than one for each channel:
     * twenty-seven separate clip masks cost more than the water itself.
     */
    const union = new Path2D();
    for (const wy of visible) union.addPath(this.waterGeo(wy).ribbon);
    ctx.save();
    ctx.clip(union);

    for (const wy of visible) {
      const geo = this.waterGeo(wy);
      const n = wy.pts.length;

      // a narrow band of reflected sky lying across the surface
      const sheen = ctx.createLinearGradient(0, geo.minY, 0, geo.maxY);
      sheen.addColorStop(0, 'rgba(18,26,32,0.36)');
      sheen.addColorStop(0.24, 'rgba(198,214,224,0.10)');
      sheen.addColorStop(0.46, 'rgba(198,214,224,0.03)');
      sheen.addColorStop(0.72, 'rgba(16,24,30,0.3)');
      sheen.addColorStop(1, 'rgba(14,20,26,0.5)');
      ctx.fillStyle = sheen;
      ctx.fill(geo.ribbon);

      // reflections of the quays: soft dark bands hugging each bank
      ctx.strokeStyle = 'rgba(26,32,36,0.34)';
      ctx.lineWidth = Math.max(1.5, wy.width * 0.2);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke(geo.bank);

      /* The buildings on the far bank fall into the water.  A canal in
       * this light is mostly a mirror of the houses opposite: their
       * walls and roofs hang below the quay as soft vertical smears,
       * broken by the ripples.  Without them the water reads as a pale
       * ribbon of paint rather than as a surface.
       *
       * The reflection is anchored at the water's edge rather than at
       * the foot of the wall, which is where a painter would put it and
       * where the eye expects to find it.
       */
      const items = this.reflections.get(wy);
      const maxRefl = zoom > 1.7 ? 26 : zoom > 0.95 ? 12 : 6;
      if (items && zoom > 0.42 && wy.width > 8) {
        const r = this.waterHalfWidth(wy);
        for (let k = 0; k < items.length && k < maxRefl; k++) {
          const it = items[k];
          const b = it.b;
          const cos = Math.cos(b.rot);
          const sin = Math.sin(b.rot);
          const bw = b.w / 2;
          const hd = b.d / 2;
          // the wall that faces the water
          const faceY = it.nx * cos + it.ny * sin > 0 ? hd : -hd;
          const wx0 = b.x - bw * cos - faceY * sin;
          const wy0 = b.y - bw * sin + faceY * cos;
          const wx1 = b.x + bw * cos - faceY * sin;
          const wy1 = b.y + bw * sin + faceY * cos;
          // slide the reflection out to the water's edge
          const shift = Math.max(0, it.d - r * 0.86);
          const p0x = wx0 - it.nx * shift;
          const p0y = wy0 - it.ny * shift;
          const p1x = wx1 - it.nx * shift;
          const p1y = wy1 - it.ny * shift;
          const a0 = { x: (p0x + p0y) * C0, y: (p0x - p0y) * C1 };
          const a1 = { x: (p1x + p1y) * C0, y: (p1x - p1y) * C1 };
          const drop = (b.eaveH + (b.gableH ?? 0)) * C2 * 1.15;
          if (drop < 1) continue;

          const col = this.shadeHex(this.slotFor(b, 'roof'), 2);
          // the smear of the roof fades downward; the gradient is the
          // same every frame, so it is made once and kept
          const g2 = this.reflectionGradient(b.id, col, a0.y, drop);
          ctx.save();
          ctx.globalAlpha = 0.26;
          ctx.fillStyle = g2;
          ctx.beginPath();
          ctx.moveTo(a0.x, a0.y);
          ctx.lineTo(a1.x, a1.y);
          ctx.lineTo(a1.x, a1.y + drop);
          ctx.lineTo(a0.x, a0.y + drop);
          ctx.closePath();
          ctx.fill();
          // a brighter core, as if a lit wall lay under the water
          ctx.globalAlpha = 0.14;
          ctx.fillStyle = this.shadeHex(this.slotFor(b, 'brick'), 2);
          const inset = 0.28;
          ctx.beginPath();
          ctx.moveTo(a0.x + (a1.x - a0.x) * inset, a0.y + (a1.y - a0.y) * inset);
          ctx.lineTo(a1.x - (a1.x - a0.x) * inset, a1.y - (a1.y - a0.y) * inset);
          ctx.lineTo(a1.x - (a1.x - a0.x) * inset, a1.y - (a1.y - a0.y) * inset + drop * 0.4);
          ctx.lineTo(a0.x + (a1.x - a0.x) * inset, a0.y + (a1.y - a0.y) * inset + drop * 0.4);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      /* Reflected cloud.  Broad soft patches drift across the surface —
       * the thing that makes a painted sheet of water read as water
       * rather than as a slab of blue.  The patches are gathered into
       * one path for each of the two tones, so the whole channel costs
       * two fills rather than twenty-two.
       */
      if (wy.width > 30) {
        const cloudCount = zoom > 1.2 ? 22 : 12;
        const seed = wy.id * 0.618;
        const lightPath = new Path2D();
        const darkPath = new Path2D();
        for (let k = 0; k < cloudCount; k++) {
          const t = (k * 0.618 + seed) % 1;
          const idx = Math.min(n - 1, Math.floor(t * (n - 1)));
          const p = wy.pts[idx];
          const q = wy.pts[Math.min(n - 1, idx + 1)];
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const l = Math.hypot(dx, dy) || 1;
          const tx = dx / l;
          const ty = dy / l;
          const nx = -ty;
          const ny = tx;
          const off = ((((k * 37 + wy.id * 13) % 100) / 100) - 0.5) * wy.width * 0.72;
          const drift = Math.sin(time * 0.05 + k * 1.7) * 10;
          const wx = p.x + tx * drift + nx * off;
          const wyv = p.y + ty * drift + ny * off;
          const px = (wx + wyv) * C0;
          const py = (wx - wyv) * C1;
          // the ellipse lies along the channel
          const ang = Math.atan2((tx - ty) * C1, (tx + ty) * C0);
          const rx = Math.max(1, wy.width * 0.3 * C0 * (0.55 + ((k * 29) % 50) / 100));
          const ry = Math.max(0.6, wy.width * 0.09 * C1 * (0.6 + ((k * 17) % 60) / 100));
          const dark = (k * 11 + wy.id) % 3 === 0;
          const path = dark ? darkPath : lightPath;
          path.moveTo(px + rx, py);
          path.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
        }
        ctx.globalAlpha = 0.062;
        ctx.fillStyle = '#d3e2e8';
        ctx.fill(lightPath);
        ctx.globalAlpha = 0.076;
        ctx.fillStyle = '#1d272d';
        ctx.fill(darkPath);
        ctx.globalAlpha = 1;
      }

      // The wet line where the water meets the stone quay
      ctx.strokeStyle = 'rgba(198,206,204,0.16)';
      ctx.lineWidth = Math.max(1, wy.width * 0.035);
      ctx.stroke(geo.wet);

      // animated highlights along the surface: short glints that drift
      // with the wind, not scratches drawn across the water
      if (zoom > 0.5) {
        ctx.globalAlpha = 0.05 + wetness * 0.08;
        ctx.strokeStyle = '#e4eef2';
        ctx.lineWidth = Math.max(0.4, 0.8 / zoom);
        ctx.lineCap = 'round';
        const spacing = 11;
        const glints = new Path2D();
        for (let i = 0; i < n; i += 2) {
          const p = wy.pts[i];
          const prev = wy.pts[Math.max(0, i - 1)];
          const next = wy.pts[Math.min(n - 1, i + 1)];
          let tx = next.x - prev.x;
          let ty = next.y - prev.y;
          const l = Math.hypot(tx, ty) || 1;
          tx /= l;
          ty /= l;
          const phase = (time * 0.45 + i * 0.7) % spacing;
          const off = (phase / spacing - 0.5) * wy.width * 0.62;
          const bx = p.x - ty * off;
          const by = p.y + tx * off;
          // a short dash lying along the channel
          const len = 3.2 + ((i * 13) % 5);
          const seg = 3;
          for (let k = 0; k <= seg; k++) {
            const t = k / seg;
            const sx = bx + tx * (t - 0.5) * len;
            const sy = by + ty * (t - 0.5) * len;
            const px = (sx + sy) * C0;
            const py = (sx - sy) * C1;
            if (k === 0) glints.moveTo(px, py);
            else glints.lineTo(px, py);
          }
        }
        ctx.stroke(glints);
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  /* The outline of a channel, its banks and its wet line — worked out
   * once and kept.  These never move.
   */
  private waterGeos = new Map<number, WaterGeo>();

  private waterGeo(wy: Waterway): WaterGeo {
    let geo = this.waterGeos.get(wy.id);
    if (geo) return geo;

    const hw = wy.width / 2;
    const n = wy.pts.length;
    const ribbon = new Path2D();
    const bank = new Path2D();
    const wet = new Path2D();
    let minY = Infinity;
    let maxY = -Infinity;

    const edge = (inset: number): { px: number; py: number }[] => {
      const out: { px: number; py: number }[] = [];
      for (let i = 0; i < n; i++) {
        const prev = wy.pts[Math.max(0, i - 1)];
        const next = wy.pts[Math.min(n - 1, i + 1)];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        const l = Math.hypot(tx, ty) || 1;
        tx /= l;
        ty /= l;
        const ox = wy.pts[i].x - ty * (hw - inset);
        const oy = wy.pts[i].y + tx * (hw - inset);
        out.push({ px: (ox + oy) * C0, py: (ox - oy) * C1 });
      }
      return out;
    };

    for (let i = 0; i < n; i++) {
      const prev = wy.pts[Math.max(0, i - 1)];
      const next = wy.pts[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      const px = (wy.pts[i].x - ty * hw + wy.pts[i].y + tx * hw) * C0;
      const py = (wy.pts[i].x - ty * hw - (wy.pts[i].y + tx * hw)) * C1;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (i === 0) ribbon.moveTo(px, py);
      else ribbon.lineTo(px, py);
    }
    for (let i = n - 1; i >= 0; i--) {
      const prev = wy.pts[Math.max(0, i - 1)];
      const next = wy.pts[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      const px = (wy.pts[i].x + ty * hw + wy.pts[i].y - tx * hw) * C0;
      const py = (wy.pts[i].x + ty * hw - (wy.pts[i].y - tx * hw)) * C1;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      ribbon.lineTo(px, py);
    }
    ribbon.closePath();

    const bankPts = edge(0.8);
    for (let i = 0; i < n; i++) {
      if (i === 0) bank.moveTo(bankPts[i].px, bankPts[i].py);
      else bank.lineTo(bankPts[i].px, bankPts[i].py);
    }
    const wetPts = edge(0.6);
    for (let i = 0; i < n; i++) {
      if (i === 0) wet.moveTo(wetPts[i].px, wetPts[i].py);
      else wet.lineTo(wetPts[i].px, wetPts[i].py);
    }

    geo = { ribbon, bank, wet, minY, maxY };
    this.waterGeos.set(wy.id, geo);
    return geo;
  }

  /* The downward smear of a reflected roof.  The same every frame, so
   * it is made once.  Canvas gradients are read in the user space of
   * the moment they are painted, so a gradient made under one camera
   * and used under another still falls in the right place.
   */
  private reflGradients = new Map<number, CanvasGradient>();

  private reflectionGradient(
    id: number,
    col: string,
    y: number,
    drop: number,
  ): CanvasGradient {
    let g = this.reflGradients.get(id);
    if (!g) {
      g = this.ctx.createLinearGradient(0, y, 0, y + drop);
      g.addColorStop(0, col);
      g.addColorStop(0.18, col);
      g.addColorStop(0.55, rgba(col, 0.45));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      this.reflGradients.set(id, g);
    }
    return g;
  }
`;

lines.splice(start, end - start, replacement);
writeFileSync(file, lines.join('\n'));
console.log(`replaced drawWater: lines ${start + 1}..${end}`);
