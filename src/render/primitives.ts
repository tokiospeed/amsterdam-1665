import { C0, C1, C2 } from '../core/iso';
import type { Vec2 } from '../core/vec';

export interface Projector {
  k: number;
  ox: number;
  oy: number;
  width: number;
  height: number;
}

export function makeProjector(
  fx: number,
  fy: number,
  zoom: number,
  width: number,
  height: number,
): Projector {
  return {
    k: zoom,
    ox: width / 2 - (fx + fy) * C0 * zoom,
    oy: height / 2 - (fx - fy) * C1 * zoom,
    width,
    height,
  };
}

export function px(p: Projector, x: number, y: number, out: Vec2): void {
  out.x = (x + y) * C0 * p.k + p.ox;
  out.y = (x - y) * C1 * p.k + p.oy;
}

export function pxz(p: Projector, x: number, y: number, z: number, out: Vec2): void {
  out.x = (x + y) * C0 * p.k + p.ox;
  out.y = (x - y) * C1 * p.k - z * C2 * p.k + p.oy;
}

/** Horizontal-only projection (ground plane). */
export function pxg(p: Projector, x: number, y: number, out: Vec2): void {
  out.x = (x + y) * C0 * p.k + p.ox;
  out.y = (x - y) * C1 * p.k + p.oy;
}

/**
 * Build an affine transform that maps facade-local metres (u along the wall,
 * v up the wall) into screen space.  The isometric projection is affine, so
 * this is exact — window openings sit precisely on the wall they belong to.
 */
export interface FacadeFrame {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  width: number;
  height: number;
  /** pixels per metre along u */
  ux: number;
  uy: number;
  /** pixels per metre along v (negative = upward) */
  vx: number;
  vy: number;
}

const _p0: Vec2 = { x: 0, y: 0 };
const _p1: Vec2 = { x: 0, y: 0 };

export function facadeFrame(
  p: Projector,
  ox: number,
  oy: number,
  oz: number,
  ux: number,
  uy: number,
  uz: number,
  wallHeight: number,
  out: FacadeFrame,
): void {
  pxz(p, ox, oy, oz, _p0);
  pxz(p, ox + ux, oy + uy, oz + uz, _p1);
  const sux = _p1.x - _p0.x;
  const suy = _p1.y - _p0.y;
  // up vector: world +Z projects to screen (0, -C2*k)
  const svx = 0;
  const svy = -C2 * p.k;
  const ulen = Math.hypot(ux, uy, uz) || 1;
  out.a = sux / ulen;
  out.b = suy / ulen;
  out.c = svx;
  out.d = svy;
  out.e = _p0.x;
  out.f = _p0.y;
  out.width = ulen;
  out.height = wallHeight;
  out.ux = Math.hypot(sux, suy) / ulen;
  out.uy = 0;
  out.vx = svx;
  out.vy = svy;
}

/** Apply a facade frame as the current canvas transform. */
export function applyFacade(ctx: CanvasRenderingContext2D, f: FacadeFrame): void {
  ctx.setTransform(f.a, f.b, f.c, f.d, f.e, f.f);
}

/** Project a world-space point into the current facade frame (u,v metres). */
export function facadeLocal(
  p: Projector,
  f: FacadeFrame,
  x: number,
  y: number,
  z: number,
  out: Vec2,
): void {
  // invert the 2x2 matrix [a c; b d]
  const det = f.a * f.d - f.b * f.c;
  if (Math.abs(det) < 1e-9) {
    out.x = 0;
    out.y = 0;
    return;
  }
  pxz(p, x, y, z, _p0);
  const dx = _p0.x - f.e;
  const dy = _p0.y - f.f;
  out.x = (dx * f.d - dy * f.c) / det;
  out.y = (dy * f.a - dx * f.b) / det;
}

/** Screen-space vertical-only vector for one metre of world height. */
export const SCREEN_Z = C2;

export function pathPolygon(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

export function pathPolyline(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

/** Stroke a polyline with a constant pixel width regardless of zoom. */
export function strokePolyline(
  ctx: CanvasRenderingContext2D,
  pts: Vec2[],
  widthPx: number,
  colour: string,
): void {
  if (pts.length < 2) return;
  ctx.strokeStyle = colour;
  ctx.lineWidth = widthPx;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

/** Sample a polyline into a ribbon polygon of the given width (world units). */
export function ribbon(
  pts: Vec2[],
  width: number,
  out: Vec2[],
): Vec2[] {
  out.length = 0;
  const hw = width / 2;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    out.push({ x: pts[i].x - ty * hw, y: pts[i].y + tx * hw });
  }
  for (let i = n - 1; i >= 0; i--) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    out.push({ x: pts[i].x + ty * hw, y: pts[i].y - tx * hw });
  }
  return out;
}

/** Rounded-corner path helper. */
export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/** Create an offscreen canvas for pattern/texture work. */
export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.floor(w));
  c.height = Math.max(1, Math.floor(h));
  return c;
}
