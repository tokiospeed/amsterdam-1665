import type { DoorInst, WindowInst } from './building';
import { framePoint } from './building';
import type { Vec2 } from '../core/vec';

const _a: Vec2 = { x: 0, y: 0 };
const _b: Vec2 = { x: 0, y: 0 };
const _c: Vec2 = { x: 0, y: 0 };
const _d: Vec2 = { x: 0, y: 0 };

export interface FacadeStyle {
  /** colours resolved from the material table */
  glass: string;
  glassLit: string;
  frame: string;
  frameDark: string;
  stone: string;
  stoneDark: string;
  timber: string;
  paint: string;
  brick: string;
  shadow: string;
  /** 0..1 how strongly sunlight strikes this facade */
  lit: number;
}

function poly(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

/**
 * A window is not a rectangle painted on a wall.  It is a hole with a
 * reveal, a frame, muntins, glass at different depths and a projecting
 * sill — and it is drawn in facade-local metres so all of that stays
 * in true proportion.
 */
export function drawWindow(
  ctx: CanvasRenderingContext2D,
  win: WindowInst,
  st: FacadeStyle,
  zoom: number,
): void {
  const f = win.f;
  const u = win.u;
  const v = win.v;
  const w = win.w;
  const h = win.h;

  // local -> projected (we work directly in projected space via the frame)
  const P = (uu: number, vv: number, out: Vec2) => framePoint(f, uu, vv, out);

  /* reveal: the recessed opening reads as a dark border */
  const reveal = Math.min(0.09, w * 0.16);
  P(u, v, _a);
  P(u + w, v, _b);
  P(u + w, v + h, _c);
  P(u, v + h, _d);
  poly(ctx, [_a, _b, _c, _d]);
  ctx.fillStyle = st.shadow;
  ctx.globalAlpha = 0.42;
  ctx.fill();
  ctx.globalAlpha = 1;

  /* glass */
  const gi = reveal;
  P(u + gi, v + gi, _a);
  P(u + w - gi, v + gi, _b);
  P(u + w - gi, v + h - gi, _c);
  P(u + gi, v + h - gi, _d);
  poly(ctx, [_a, _b, _c, _d]);
  const g = ctx.createLinearGradient(_a.x, _a.y, _c.x, _c.y);
  if (win.lit) {
    g.addColorStop(0, st.glassLit);
    g.addColorStop(0.55, st.glassLit);
    g.addColorStop(1, st.frameDark);
  } else {
    g.addColorStop(0, st.glass);
    g.addColorStop(0.5, st.frameDark);
    g.addColorStop(1, st.shadow);
  }
  ctx.fillStyle = g;
  ctx.fill();

  /* muntins */
  const thin = Math.max(0.035, w * 0.045);
  ctx.strokeStyle = st.frame;
  ctx.lineWidth = thin;
  ctx.lineCap = 'butt';
  if (win.style === 'round' || win.style === 'diamond') {
    ctx.beginPath();
    ctx.moveTo((_a.x + _b.x) / 2, (_a.y + _b.y) / 2);
    ctx.lineTo((_c.x + _d.x) / 2, (_c.y + _d.y) / 2);
    ctx.moveTo((_b.x + _c.x) / 2, (_b.y + _c.y) / 2);
    ctx.lineTo((_d.x + _a.x) / 2, (_d.y + _a.y) / 2);
    ctx.stroke();
  } else {
    // vertical + horizontal divisions
    const cols = w > 1.15 ? 3 : 2;
    const rows = win.style === 'arched' ? 4 : h > 1.6 ? 3 : 2;
    for (let i = 1; i < cols; i++) {
      const uu = u + gi + ((w - gi * 2) * i) / cols;
      P(uu, v + gi, _a);
      P(uu, v + h - gi, _b);
      ctx.beginPath();
      ctx.moveTo(_a.x, _a.y);
      ctx.lineTo(_b.x, _b.y);
      ctx.stroke();
    }
    for (let i = 1; i < rows; i++) {
      const vv = v + gi + ((h - gi * 2) * i) / rows;
      P(u + gi, vv, _a);
      P(u + w - gi, vv, _b);
      ctx.beginPath();
      ctx.moveTo(_a.x, _a.y);
      ctx.lineTo(_b.x, _b.y);
      ctx.stroke();
    }
  }

  /* frame outline */
  P(u, v, _a);
  P(u + w, v, _b);
  P(u + w, v + h, _c);
  P(u, v + h, _d);
  poly(ctx, [_a, _b, _c, _d]);
  ctx.strokeStyle = st.frame;
  ctx.lineWidth = Math.max(0.05, w * 0.075);
  ctx.stroke();

  /* stone lintel + sill */
  if (zoom > 1.4) {
    const lintel = 0.14;
    P(u - 0.09, v + h, _a);
    P(u + w + 0.09, v + h, _b);
    P(u + w + 0.09, v + h + lintel, _c);
    P(u - 0.09, v + h + lintel, _d);
    poly(ctx, [_a, _b, _c, _d]);
    ctx.fillStyle = st.stone;
    ctx.fill();

    const sill = 0.13;
    P(u - 0.13, v - sill, _a);
    P(u + w + 0.13, v - sill, _b);
    P(u + w + 0.09, v, _c);
    P(u - 0.09, v, _d);
    poly(ctx, [_a, _b, _c, _d]);
    ctx.fillStyle = st.stone;
    ctx.fill();
    ctx.fillStyle = st.stoneDark;
    P(u - 0.13, v - sill - 0.05, _a);
    P(u + w + 0.13, v - sill - 0.05, _b);
    P(u + w + 0.13, v - sill, _c);
    P(u - 0.13, v - sill, _d);
    poly(ctx, [_a, _b, _c, _d]);
    ctx.fill();
  }

  /* shutters */
  if (win.shutters) {
    const sw = w * 0.42;
    const open = 0.55;
    ctx.fillStyle = st.paint;
    // left shutter
    P(u - sw * open, v, _a);
    P(u, v, _b);
    P(u, v + h, _c);
    P(u - sw * open, v + h, _d);
    poly(ctx, [_a, _b, _c, _d]);
    ctx.fill();
    // right shutter
    P(u + w, v, _a);
    P(u + w + sw * open, v, _b);
    P(u + w + sw * open, v + h, _c);
    P(u + w, v + h, _d);
    poly(ctx, [_a, _b, _c, _d]);
    ctx.fill();
  }
}

/** Doors: panelled timber in a stone surround, often with a stoop. */
export function drawDoor(
  ctx: CanvasRenderingContext2D,
  door: DoorInst,
  st: FacadeStyle,
  zoom: number,
): void {
  const f = door.f;
  const u = door.u;
  const v = door.v;
  const w = door.w;
  const h = door.h;
  const P = (uu: number, vv: number, out: Vec2) => framePoint(f, uu, vv, out);

  // recessed opening
  P(u, v, _a);
  P(u + w, v, _b);
  P(u + w, v + h, _c);
  P(u, v + h, _d);
  poly(ctx, [_a, _b, _c, _d]);
  ctx.fillStyle = st.shadow;
  ctx.globalAlpha = 0.6;
  ctx.fill();
  ctx.globalAlpha = 1;

  // the door leaf itself, set back
  const inset = 0.07;
  P(u + inset, v, _a);
  P(u + w - inset, v, _b);
  P(u + w - inset, v + h - inset, _c);
  P(u + inset, v + h - inset, _d);
  poly(ctx, [_a, _b, _c, _d]);
  ctx.fillStyle = st.paint;
  ctx.fill();

  // panels
  if (zoom > 1.0) {
    ctx.strokeStyle = st.frameDark;
    ctx.lineWidth = 0.045;
    const rows = door.loading ? 3 : door.double ? 4 : 3;
    for (let i = 1; i < rows; i++) {
      const vv = v + ((h - inset) * i) / rows;
      P(u + inset * 2, vv, _a);
      P(u + w - inset * 2, vv, _b);
      ctx.beginPath();
      ctx.moveTo(_a.x, _a.y);
      ctx.lineTo(_b.x, _b.y);
      ctx.stroke();
    }
    if (door.double) {
      const uu = u + w / 2;
      P(uu, v, _a);
      P(uu, v + h - inset, _b);
      ctx.beginPath();
      ctx.moveTo(_a.x, _a.y);
      ctx.lineTo(_b.x, _b.y);
      ctx.stroke();
    }
  }

  // stone surround
  if (zoom > 0.85) {
    ctx.strokeStyle = st.stone;
    ctx.lineWidth = 0.13;
    P(u - 0.07, v, _a);
    P(u + w + 0.07, v, _b);
    P(u + w + 0.07, v + h, _c);
    P(u - 0.07, v + h, _d);
    poly(ctx, [_a, _b, _c, _d]);
    ctx.stroke();
  }

  // stoop
  if (zoom > 1.1 && !door.loading) {
    ctx.fillStyle = st.stoneDark;
    const steps = 2;
    for (let i = 0; i < steps; i++) {
      const d = 0.1 + i * 0.12;
      P(u - 0.18 - i * 0.08, v - d, _a);
      P(u + w + 0.18 + i * 0.08, v - d, _b);
      P(u + w + 0.18 + i * 0.08, v, _c);
      P(u - 0.18 - i * 0.08, v, _d);
      poly(ctx, [_a, _b, _c, _d]);
      ctx.fill();
    }
  }
}

/**
 * The masonry of a house is carried in the building's own geometry, as
 * a set of hair-thin joints that are gathered into one path and struck
 * with a single call.  It used to be drawn here, one line at a time,
 * which cost more than the whole city.
 */
