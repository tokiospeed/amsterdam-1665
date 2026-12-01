import type { Waterway } from './types';

/**
 * A spatial index of open water.
 *
 * Nothing may stand in the water: no house in a canal, no warehouse in
 * the IJ, no barn in a polder ditch.  Every generator asks the index
 * before it places a footprint, so the city's grain always follows the
 * waterways instead of fighting them.
 */

const CELL = 120;

export interface WaterSeg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** half the width of the channel */
  hw: number;
}

function key(gx: number, gy: number): number {
  return (gx + 8192) * 65536 + (gy + 8192);
}

export function distToSegment(px: number, py: number, s: WaterSeg): number {
  const dx = s.x1 - s.x0;
  const dy = s.y1 - s.y0;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-9) return Math.hypot(px - s.x0, py - s.y0);
  let t = ((px - s.x0) * dx + (py - s.y0) * dy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (s.x0 + dx * t), py - (s.y0 + dy * t));
}

export class WaterIndex {
  private cells = new Map<number, WaterSeg[]>();

  add(w: Waterway): void {
    const hw = w.width / 2;
    for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i];
      const b = w.pts[i + 1];
      const s: WaterSeg = { x0: a.x, y0: a.y, x1: b.x, y1: b.y, hw };
      const minx = Math.min(a.x, b.x) - hw;
      const maxx = Math.max(a.x, b.x) + hw;
      const miny = Math.min(a.y, b.y) - hw;
      const maxy = Math.max(a.y, b.y) + hw;
      const gx0 = Math.floor(minx / CELL);
      const gx1 = Math.floor(maxx / CELL);
      const gy0 = Math.floor(miny / CELL);
      const gy1 = Math.floor(maxy / CELL);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const k = key(gx, gy);
          let arr = this.cells.get(k);
          if (!arr) {
            arr = [];
            this.cells.set(k, arr);
          }
          arr.push(s);
        }
      }
    }
  }

  /** True when the point lies in open water (or within `r` of it). */
  hits(x: number, y: number, r = 0): boolean {
    const gx0 = Math.floor((x - r) / CELL);
    const gx1 = Math.floor((x + r) / CELL);
    const gy0 = Math.floor((y - r) / CELL);
    const gy1 = Math.floor((y + r) / CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const arr = this.cells.get(key(gx, gy));
        if (!arr) continue;
        for (const s of arr) {
          if (distToSegment(x, y, s) < s.hw + r) return true;
        }
      }
    }
    return false;
  }

  /**
   * True when any corner of a rotated rectangle lies in open water.
   * `rot` is the building's rotation in the world plane.
   */
  footprintHits(
    x: number,
    y: number,
    w: number,
    d: number,
    rot: number,
    pad = 0,
  ): boolean {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const hw = w / 2 + pad;
    const hd = d / 2 + pad;
    for (let i = 0; i < 4; i++) {
      const lx = i === 0 || i === 3 ? -hw : hw;
      const ly = i < 2 ? -hd : hd;
      const wx = x + lx * c - ly * s;
      const wy = y + lx * s + ly * c;
      if (this.hits(wx, wy)) return true;
    }
    return false;
  }
}
