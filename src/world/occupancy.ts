/**
 * A spatial index of building footprints.
 *
 * Houses were built wall to wall, but never *through* one another.  A
 * dense medieval quarter generated at random will happily drop a shop
 * inside a warehouse unless something keeps score, so every footprint
 * is tested against the ones already standing before it is accepted.
 *
 * The test is the separating-axis theorem on two oriented rectangles.
 * Two footprints that merely touch are neighbours; two that share a
 * meaningful depth are a planning error.
 */

const CELL = 60;

export interface Footprint {
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
}

function key(gx: number, gy: number): number {
  return (gx + 8192) * 65536 + (gy + 8192);
}

interface Rect {
  x: number;
  y: number;
  hw: number;
  hd: number;
  c: number;
  s: number;
}

function toRect(f: Footprint): Rect {
  return {
    x: f.x,
    y: f.y,
    hw: f.w / 2,
    hd: f.d / 2,
    c: Math.cos(f.rot),
    s: Math.sin(f.rot),
  };
}

/** Extent of a rectangle along a unit axis. */
function project(r: Rect, ax: number, ay: number): [number, number] {
  const ux = r.c;
  const uy = r.s;
  const vx = -r.s;
  const vy = r.c;
  const ru = Math.abs(ux * ax + uy * ay) * r.hw;
  const rv = Math.abs(vx * ax + vy * ay) * r.hd;
  const mid = r.x * ax + r.y * ay;
  const half = ru + rv;
  return [mid - half, mid + half];
}

/** The depth of the deepest overlap between two oriented rectangles. */
export function overlapDepth(a: Rect, b: Rect): number {
  const axes: [number, number][] = [
    [a.c, a.s],
    [-a.s, a.c],
    [b.c, b.s],
    [-b.s, b.c],
  ];
  let minOv = Infinity;
  for (const [ax, ay] of axes) {
    const pa = project(a, ax, ay);
    const pb = project(b, ax, ay);
    const ov = Math.min(pa[1], pb[1]) - Math.max(pa[0], pb[0]);
    if (ov <= 0) return 0;
    if (ov < minOv) minOv = ov;
  }
  return minOv;
}

/** True when two footprints share more than `tol` metres of depth. */
export function footprintsOverlap(a: Footprint, b: Footprint, tol = 0): boolean {
  return overlapDepth(toRect(a), toRect(b)) > tol;
}

export class Occupancy {
  private cells = new Map<number, number[]>();
  private rects: Rect[] = [];
  private ids: number[] = [];

  /**
   * True when the footprint may be built: it neither stands in another
   * building nor cuts through it.  `tol` is the depth of overlap that is
   * tolerated — a little lets party walls meet without leaving gaps.
   */
  fits(f: Footprint, tol = 1.1): boolean {
    const r = toRect(f);
    const rad = Math.hypot(f.w, f.d) * 0.5;
    const gx0 = Math.floor((f.x - rad) / CELL);
    const gx1 = Math.floor((f.x + rad) / CELL);
    const gy0 = Math.floor((f.y - rad) / CELL);
    const gy1 = Math.floor((f.y + rad) / CELL);
    const seen = new Set<number>();
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const arr = this.cells.get(key(gx, gy));
        if (!arr) continue;
        for (const idx of arr) {
          if (seen.has(idx)) continue;
          seen.add(idx);
          if (overlapDepth(r, this.rects[idx]) > tol) return false;
        }
      }
    }
    return true;
  }

  /**
   * The ids of the buildings that a new footprint would clash with.
   * A landmark uses this to clear its ground: whatever was standing in
   * the way is taken down rather than left standing inside it.
   */
  clashes(f: Footprint, tol = 1.1): number[] {
    const r = toRect(f);
    const rad = Math.hypot(f.w, f.d) * 0.5;
    const gx0 = Math.floor((f.x - rad) / CELL);
    const gx1 = Math.floor((f.x + rad) / CELL);
    const gy0 = Math.floor((f.y - rad) / CELL);
    const gy1 = Math.floor((f.y + rad) / CELL);
    const seen = new Set<number>();
    const out: number[] = [];
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const arr = this.cells.get(key(gx, gy));
        if (!arr) continue;
        for (const idx of arr) {
          if (seen.has(idx)) continue;
          seen.add(idx);
          if (overlapDepth(r, this.rects[idx]) > tol) out.push(this.ids[idx]);
        }
      }
    }
    return out;
  }

  /** Record a footprint so that later buildings keep clear of it. */
  add(f: Footprint, id = -1): void {
    const r = toRect(f);
    const idx = this.rects.length;
    this.rects.push(r);
    this.ids.push(id);
    const rad = Math.hypot(f.w, f.d) * 0.5;
    const gx0 = Math.floor((f.x - rad) / CELL);
    const gx1 = Math.floor((f.x + rad) / CELL);
    const gy0 = Math.floor((f.y - rad) / CELL);
    const gy1 = Math.floor((f.y + rad) / CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const k = key(gx, gy);
        let arr = this.cells.get(k);
        if (!arr) {
          arr = [];
          this.cells.set(k, arr);
        }
        arr.push(idx);
      }
    }
  }

  /** Empty the index, so that it can be rebuilt from a list of buildings. */
  reset(): void {
    this.cells.clear();
    this.rects.length = 0;
    this.ids.length = 0;
  }
}
