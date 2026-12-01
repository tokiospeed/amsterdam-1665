import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../src/render/scene.ts', import.meta.url).pathname;
const src = readFileSync(file, 'utf8');
const lines = src.split('\n');

const start = lines.findIndex((l) => l.startsWith('  private drawFields('));
const end = lines.findIndex((l) => l.startsWith('  private drawRoads('));
if (start < 0 || end < 0) throw new Error('anchors not found');

const replacement = `  private drawFields(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
    zoom: number,
  ): void {
    const ctx = this.ctx;
    const fine = zoom > 0.72;
    const furrowed = zoom > 0.55;

    for (const f of w.fields) {
      let cx = 0;
      let cy = 0;
      for (const p of f.pts) {
        cx += p.x;
        cy += p.y;
      }
      cx /= f.pts.length;
      cy /= f.pts.length;
      if (Math.hypot(cx - camX, cy - camY) > viewRadius + 400) continue;

      const geo = this.fieldGeom(f);
      // a parcel is only worth drawing if any of it is on screen
      if (!this.inViewBox(geo.minX, geo.minY, geo.maxX, geo.maxY, 8)) continue;

      // the ground of the holding
      ctx.fillStyle = geo.base;
      ctx.fill(geo.path);

      // a second, slightly warmer wash gives the parcel depth
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = geo.alt;
      ctx.fill(geo.path);

      // sunlit or shaded ground, parcel by parcel
      ctx.globalAlpha = 0.06 + geo.tone * 0.16;
      ctx.fillStyle = geo.tone > 0.5 ? '#f0e2bb' : '#26332a';
      ctx.fill(geo.path);
      ctx.globalAlpha = 1;

      /* The paved core is not one flat colour: courtyards, worn patches,
       * gardens and repairs break it into a believable surface.  The
       * close work is dropped when the whole countryside is in view,
       * where it would be invisible anyway.
       *
       * The patches are gathered into one path for each of the tones
       * and the ones that would fall outside the holding are thrown
       * away when the holding is first drawn.  A clipping mask for
       * every parcel cost more than the parcels themselves.
       */
      if (fine && geo.speckles.length) {
        for (const s of geo.speckles) {
          ctx.globalAlpha = s.alpha;
          ctx.fillStyle = s.colour;
          ctx.fill(s.path);
        }
        ctx.globalAlpha = 1;
      }

      // furrows — the ploughed lines that make a field read as cultivated
      if (furrowed && geo.furrows) {
        ctx.strokeStyle = 'rgba(58, 50, 34, 0.14)';
        ctx.lineWidth = 1.1;
        ctx.stroke(geo.furrows);
      }

      if (geo.hedge) {
        // a hedge is a bank of foliage: a dark under-shadow, a body of
        // leaves and a sunlit crest
        ctx.strokeStyle = '#3d4c30';
        ctx.lineWidth = Math.max(1.4, 3.2 / Math.max(0.35, zoom));
        ctx.lineJoin = 'round';
        ctx.stroke(geo.hedge);
        ctx.strokeStyle = '#4e6139';
        ctx.lineWidth = Math.max(0.8, 1.9 / Math.max(0.35, zoom));
        ctx.stroke(geo.hedge);
        ctx.strokeStyle = '#6a7c4a';
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = Math.max(0.4, 0.8 / Math.max(0.35, zoom));
        ctx.stroke(geo.hedge);
        ctx.globalAlpha = 1;
      }
    }
  }

  /* The fixed shape of a parcel: its outline, its patches, its furrows
   * and its hedge.  None of it moves, so none of it is worked out
   * again when the camera does.
   */
  private fieldGeoms = new Map<number, FieldGeom>();

  private fieldGeom(f: Field): FieldGeom {
    let geo = this.fieldGeoms.get(f.id);
    if (geo) return geo;

    const path = new Path2D();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < f.pts.length; i++) {
      const p = f.pts[i];
      const px = (p.x + p.y) * C0;
      const py = (p.x - p.y) * C1;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (i === 0) path.moveTo(px, py);
      else path.lineTo(px, py);
    }
    path.closePath();

    const base = CROP_COLOUR[f.crop] ?? GROUND.meadow;
    const alt = CROP_TINT[f.crop] ?? base;
    const tone = ((f.id * 2654435761) >>> 0) % 1000 / 1000;

    /* The patches of a parcel, in five tones.  Those that would fall
     * outside the holding are left out, so that no clipping mask is
     * needed to keep them in.
     */
    const speckles: { path: Path2D; colour: string; alpha: number }[] = [];
    if (f.crop === 'urban' || f.crop === 'earth' || f.crop === 'garden' || f.crop === 'sand') {
      const tones = PATCH_TONES[f.crop] ?? PATCH_TONES.earth;
      const step = f.crop === 'urban' ? 10 : f.crop === 'earth' ? 13 : 16;
      const x0 = Math.min(...f.pts.map((p) => p.x));
      const x1 = Math.max(...f.pts.map((p) => p.x));
      const y0 = Math.min(...f.pts.map((p) => p.y));
      const y1 = Math.max(...f.pts.map((p) => p.y));
      let seed = 1;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const byTone = new Map<string, Path2D>();
      for (let gy = y0; gy < y1; gy += step) {
        for (let gx = x0; gx < x1; gx += step) {
          if (rnd() > 0.72) continue;
          const jx = (gx + (rnd() - 0.5) * step);
          const jy = (gy + (rnd() - 0.5) * step);
          if (!pointInField(f, jx, jy)) continue;
          const rx = step * (0.3 + rnd() * 0.5);
          const ry = step * (0.24 + rnd() * 0.42);
          const cpx = (jx + jy) * C0;
          const cpy = (jx - jy) * C1;
          const colour = tones[Math.floor(rnd() * tones.length)];
          let p2 = byTone.get(colour);
          if (!p2) {
            p2 = new Path2D();
            byTone.set(colour, p2);
          }
          p2.moveTo(cpx + rx * C0, cpy);
          p2.ellipse(cpx, cpy, rx * C0, ry * C1, 0, 0, Math.PI * 2);
        }
      }
      for (const [colour, p2] of byTone) {
        speckles.push({ path: p2, colour, alpha: 0.26 });
      }
    }

    /* The furrows, cut to the holding.  They are lines across the
     * parcel, so each one is trimmed to the part that lies within it
     * and the whole set becomes a single path.
     */
    let furrows: Path2D | null = null;
    if (f.crop !== 'urban' && f.crop !== 'earth' && f.crop !== 'garden' && f.crop !== 'sand') {
      const b = f.pts[0];
      const c = f.pts[1] ?? f.pts[0];
      const dx = c.x - b.x;
      const dy = c.y - b.y;
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      const nx = -ty;
      const ny = tx;
      const depth = Math.hypot(
        f.pts[2] ? f.pts[2].x - b.x : 0,
        f.pts[2] ? f.pts[2].y - b.y : 0,
      );
      const step = f.crop === 'wheat' || f.crop === 'hay' ? 11 : 18;
      const n = Math.ceil(depth / step);
      if (n > 0 && depth > 1) {
        const p = new Path2D();
        for (let k = 0; k <= n; k++) {
          const o = (k / n - 0.5) * depth;
          const ax = b.x + nx * o;
          const ay = b.y + ny * o;
          const bx = ax + tx * len * 1.1;
          const by = ay + ty * len * 1.1;
          const seg = clipToField(f, ax, ay, bx, by);
          if (!seg) continue;
          p.moveTo((seg[0] + seg[1]) * C0, (seg[0] - seg[1]) * C1);
          p.lineTo((seg[2] + seg[3]) * C0, (seg[2] - seg[3]) * C1);
        }
        furrows = p;
      }
    }

    let hedge: Path2D | null = null;
    if (f.hedge) {
      hedge = new Path2D();
      for (let i = 0; i < f.pts.length; i++) {
        const p = f.pts[i];
        const px = (p.x + p.y) * C0;
        const py = (p.x - p.y) * C1;
        if (i === 0) hedge.moveTo(px, py);
        else hedge.lineTo(px, py);
      }
      hedge.closePath();
    }

    geo = { path, minX, minY, maxX, maxY, base, alt, tone, speckles, furrows, hedge };
    this.fieldGeoms.set(f.id, geo);
    return geo;
  }

/** Is a point inside the outline of a parcel? */
function pointInField(f: Field, x: number, y: number): boolean {
  const pts = f.pts;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * The part of a line that lies within a parcel, found by walking along
 * the line and looking for where it enters and leaves.  The holding is
 * convex enough for this to give the right answer, and the furrows it
 * trims are only a hand's width wide.
 */
function clipToField(
  f: Field,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): [number, number, number, number] | null {
  const steps = 24;
  let first = -1;
  let last = -1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    if (pointInField(f, x, y)) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return null;
  const t0 = first / steps;
  const t1 = last / steps;
  return [
    ax + (bx - ax) * t0,
    ay + (by - ay) * t0,
    ax + (bx - ax) * t1,
    ay + (by - ay) * t1,
  ];
}
`;

lines.splice(start, end - start, replacement);
writeFileSync(file, lines.join('\n'));
console.log(`replaced drawFields: lines ${start + 1}..${end}`);
