import type { Vec2 } from '../core/vec';

export const TAU = Math.PI * 2;

export function arcPoints(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  segments: number,
): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = a0 + (a1 - a0) * (i / segments);
    out.push({ x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r });
  }
  return out;
}

export function polylineLength(pts: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

/** Resample a polyline at roughly even spacing. */
export function resample(pts: Vec2[], spacing: number): Vec2[] {
  if (pts.length < 2) return pts.slice();
  const out: Vec2[] = [{ ...pts[0] }];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (seg < 1e-6) continue;
    let t = spacing - carry;
    while (t <= seg) {
      const f = t / seg;
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      t += spacing;
    }
    carry = seg - (t - spacing);
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > spacing * 0.35) out.push({ ...last });
  return out;
}

/** Offset a polyline sideways (positive = left of travel direction). */
export function offsetPolyline(pts: Vec2[], dist: number): Vec2[] {
  const out: Vec2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    // left normal
    const nx = -ty;
    const ny = tx;
    out.push({ x: pts[i].x + nx * dist, y: pts[i].y + ny * dist });
  }
  return out;
}

/** Sample a polyline at arc-length t, returning position and unit tangent. */
export function sampleAt(pts: Vec2[], t: number): { p: Vec2; tx: number; ty: number } {
  if (pts.length === 0) return { p: { x: 0, y: 0 }, tx: 1, ty: 0 };
  if (pts.length === 1) return { p: pts[0], tx: 1, ty: 0 };
  let remaining = t;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (remaining <= seg || i === pts.length - 1) {
      const f = seg > 1e-6 ? remaining / seg : 0;
      const tx = (b.x - a.x) / (seg || 1);
      const ty = (b.y - a.y) / (seg || 1);
      return { p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, tx, ty };
    }
    remaining -= seg;
  }
  const last = pts[pts.length - 1];
  return { p: last, tx: 1, ty: 0 };
}

/** Smooth a polyline with a simple 3-tap filter (keeps endpoints). */
export function smoothPolyline(pts: Vec2[], passes = 1): Vec2[] {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const out: Vec2[] = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      out.push({
        x: (cur[i - 1].x + cur[i].x * 2 + cur[i + 1].x) / 4,
        y: (cur[i - 1].y + cur[i].y * 2 + cur[i + 1].y) / 4,
      });
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

/** Catmull-Rom spline through control points. */
export function spline(ctrl: Vec2[], samplesPerSeg = 10): Vec2[] {
  if (ctrl.length < 2) return ctrl.slice();
  const out: Vec2[] = [];
  const get = (i: number) => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push({ ...ctrl[ctrl.length - 1] });
  return out;
}

/** Rectangle footprint from centre, width (along tangent) and depth. */
export function rectFootprint(
  cx: number,
  cy: number,
  rot: number,
  w: number,
  d: number,
): Vec2[] {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hw = w / 2;
  const hd = d / 2;
  const corners: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return corners.map(([lx, ly]) => ({ x: cx + lx * c - ly * s, y: cy + lx * s + ly * c }));
}

/** Axis-aligned rectangle. */
export function box(x: number, y: number, w: number, h: number): Vec2[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

export function polygonArea(pts: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  }
  return a / 2;
}

export function polygonCentroid(pts: Vec2[]): Vec2 {
  let cx = 0;
  let cy = 0;
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j].x * pts[i].y - pts[i].x * pts[j].y;
    a += f;
    cx += (pts[j].x + pts[i].x) * f;
    cy += (pts[j].y + pts[i].y) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-9) {
    let sx = 0;
    let sy = 0;
    for (const p of pts) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / pts.length, y: sy / pts.length };
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function boundsOf(pts: Vec2[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Even-odd point-in-polygon. */
export function pointInPolygon(px: number, py: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
