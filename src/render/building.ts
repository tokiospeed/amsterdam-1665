import { C0, C1, C2 } from '../core/iso';
import type { Vec2 } from '../core/vec';
import type { Building, GableKind, WindowStyle } from '../world/types';

/* ------------------------------------------------------------------ *
 * Building geometry is authored directly in "projected space":
 *
 *   PX = (x + y) * C0
 *   PY = (x - y) * C1 - z * C2
 *
 * Screen position is then simply  P * zoom + offset, which means the
 * whole scene can be drawn under one canvas transform and every
 * building's geometry is computed once and reused for the session.
 * ------------------------------------------------------------------ */

export type MatId =
  | 'brick'
  | 'brickAlt'
  | 'roof'
  | 'roofAlt'
  | 'trim'
  | 'stone'
  | 'stoneDark'
  | 'glass'
  | 'timber'
  | 'thatch'
  | 'lead'
  | 'bronze'
  | 'paint'
  | 'mortar';

export interface Poly {
  /** projected-space vertices, flat [x0,y0,x1,y1,...] */
  v: Float32Array;
  m: MatId;
  /** shade step 0..5 */
  s: number;
}

export interface PFrame {
  /** x' = a*u + c*v + e ; y' = b*u + d*v + f */
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  /** wall width in metres */
  w: number;
  h: number;
}

export interface WindowInst {
  f: PFrame;
  u: number;
  v: number;
  w: number;
  h: number;
  style: WindowStyle;
  lit: boolean;
  shutters: boolean;
}

export interface DoorInst {
  f: PFrame;
  u: number;
  v: number;
  w: number;
  h: number;
  arched: boolean;
  loading: boolean;
  double: boolean;
}

export interface StrokeInst {
  /** projected-space polyline */
  v: Float32Array;
  m: MatId;
  /** line width in projected metres */
  w: number;
  s: number;
  /**
   * When set, strokes sharing a key are gathered into one path and
   * drawn with a single call.  The masonry of a house is hundreds of
   * hair-thin joints; drawn one at a time they would cost more than the
   * whole building.
   */
  batch?: string;
}

export interface BuildingGeom {
  polys: Poly[];
  windows: WindowInst[];
  doors: DoorInst[];
  strokes: StrokeInst[];
  /** footprint corners for ground shadow, projected space */
  shadow: Float32Array | null;
  /** approximate screen radius for culling */
  radius: number;
  /** ground-plane centre in projected space */
  cx: number;
  cy: number;
  depth: number;
  special?: string;
  /** for special buildings: normalised height of the main mass */
  massH: number;
}

/* ------------------------------------------------------------------ */

export const pX = (x: number, y: number) => (x + y) * C0;
export const pY = (x: number, y: number, z: number) => (x - y) * C1 - z * C2;

const SUN = (() => {
  const x = 0.34;
  const y = -0.72;
  const z = 0.6;
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
})();

/** Map a lambert term onto the six-step shading ladder. */
export function shadeFor(nx: number, ny: number, nz: number): number {
  const lam = nx * SUN.x + ny * SUN.y + nz * SUN.z;
  const light = 0.16 + 0.84 * Math.max(0, lam);
  let s = Math.round(light * 5);
  if (s < 0) s = 0;
  if (s > 5) s = 5;
  return s;
}

/** Direction from a surface toward the camera, in plan. */
const VIEW_X = 0.7071067811865476;
const VIEW_Y = -0.7071067811865476;

/* ------------------------------------------------------------------ *
 * Gable profiles
 *
 * These silhouettes are the single most recognisable feature of the
 * Amsterdam canal ring, so each is generated as a real curve rather
 * than a generic triangle.  The profile is described in (u, v) where
 * u runs across the gable and v rises above the eaves.
 * ------------------------------------------------------------------ */

interface GablePoint {
  u: number;
  v: number;
}

function bezier(
  p0: GablePoint,
  p1: GablePoint,
  p2: GablePoint,
  p3: GablePoint,
  steps: number,
): GablePoint[] {
  const out: GablePoint[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const a = mt * mt * mt;
    const b = 3 * mt * mt * t;
    const c = 3 * mt * t * t;
    const d = t * t * t;
    out.push({
      u: a * p0.u + b * p1.u + c * p2.u + d * p3.u,
      v: a * p0.v + b * p1.v + c * p2.v + d * p3.v,
    });
  }
  return out;
}

function mirrorProfile(half: GablePoint[], W: number, _H: number): GablePoint[] {
  const out: GablePoint[] = [];
  for (let i = half.length - 1; i >= 0; i--) {
    out.push({ u: W - half[i].u, v: half[i].v });
  }
  return out;
}

/** How far the decorative crown rises above the roof line. */
export function gableCrown(style: GableKind): number {
  switch (style) {
    case 'stepped':
      return 1.34;
    case 'neck':
      return 1.62;
    case 'bell':
      return 1.66;
    case 'spout':
      return 1.16;
    case 'classical':
      return 1.3;
    case 'flared':
      return 1.34;
    case 'sawtooth':
      return 1;
    default:
      return 1;
  }
}

/**
 * The stepped gable: a flight of little stair-steps rising to a raised
 * crown block in the centre.
 *
 * The profile must be a simple polygon — if it doubles back on itself
 * the canvas fill rule cancels the overlapping area and the gable is
 * left with holes in it.  So the steps climb to the outer edge of the
 * crown and the crown then rises on its own face.
 */
function steppedGable(W: number, H: number, steps: number): GablePoint[] {
  const half: GablePoint[] = [];
  const topW = Math.min(W * 0.17, (W * 0.5) / steps);
  const crownU = W / 2 - topW;
  const climb = crownU / steps;
  const rise = (H * 0.76) / steps;
  half.push({ u: 0, v: 0 });
  half.push({ u: 0, v: rise * 0.45 });
  let u = 0;
  let v = rise * 0.45;
  for (let i = 0; i < steps; i++) {
    u += climb;
    half.push({ u, v });
    v += rise;
    half.push({ u, v });
  }
  // the crown block, raised above the last step
  half.push({ u: crownU, v: H * 0.88 });
  half.push({ u: W / 2, v: H });
  const right = mirrorProfile(half, W, H);
  return half.concat(right);
}

function neckGable(W: number, H: number): GablePoint[] {
  const half: GablePoint[] = [];
  half.push({ u: 0, v: 0 });
  half.push({ u: 0, v: H * 0.08 });
  half.push(
    ...bezier(
      { u: 0, v: H * 0.08 },
      { u: W * 0.09, v: H * 0.4 },
      { u: W * 0.2, v: H * 0.46 },
      { u: W * 0.29, v: H * 0.58 },
      10,
    ),
  );
  half.push({ u: W * 0.32, v: H * 0.64 });
  half.push({ u: W * 0.32, v: H * 0.73 });
  half.push(
    ...bezier(
      { u: W * 0.32, v: H * 0.73 },
      { u: W * 0.37, v: H * 0.9 },
      { u: W * 0.44, v: H * 0.95 },
      { u: W * 0.5, v: H },
      10,
    ),
  );
  const right = mirrorProfile(half, W, H);
  return half.concat(right);
}

function bellGable(W: number, H: number): GablePoint[] {
  const half: GablePoint[] = [];
  half.push({ u: 0, v: 0 });
  half.push({ u: 0, v: H * 0.06 });
  half.push(
    ...bezier(
      { u: 0, v: H * 0.06 },
      { u: W * 0.1, v: H * 0.38 },
      { u: W * 0.19, v: H * 0.52 },
      { u: W * 0.29, v: H * 0.68 },
      12,
    ),
  );
  half.push(
    ...bezier(
      { u: W * 0.29, v: H * 0.68 },
      { u: W * 0.36, v: H * 0.88 },
      { u: W * 0.42, v: H * 0.98 },
      { u: W * 0.5, v: H },
      10,
    ),
  );
  const right = mirrorProfile(half, W, H);
  return half.concat(right);
}

function spoutGable(W: number, H: number): GablePoint[] {
  const half: GablePoint[] = [];
  const corn = H * 0.6;
  half.push({ u: 0, v: 0 });
  half.push({ u: 0, v: corn });
  half.push({ u: -W * 0.05, v: corn });
  half.push({ u: -W * 0.05, v: corn + H * 0.08 });
  half.push({ u: W * 0.3, v: corn + H * 0.08 });
  half.push({ u: W * 0.5, v: H });
  const right = mirrorProfile(half, W, H);
  return half.concat(right);
}

function classicalGable(W: number, H: number): GablePoint[] {
  const half: GablePoint[] = [];
  const corn = H * 0.72;
  half.push({ u: 0, v: 0 });
  half.push({ u: 0, v: corn });
  half.push({ u: -W * 0.055, v: corn });
  half.push({ u: -W * 0.055, v: corn + H * 0.08 });
  half.push({ u: -W * 0.032, v: corn + H * 0.08 });
  half.push({ u: W * 0.5, v: H });
  const right = mirrorProfile(half, W, H);
  return half.concat(right);
}

function flaredGable(W: number, H: number): GablePoint[] {
  const half: GablePoint[] = [];
  const corn = H * 0.62;
  half.push({ u: 0, v: 0 });
  half.push({ u: -W * 0.038, v: corn * 0.5 });
  half.push({ u: -W * 0.062, v: corn });
  half.push({ u: -W * 0.05, v: corn + H * 0.08 });
  half.push({ u: -W * 0.032, v: corn + H * 0.08 });
  half.push({ u: W * 0.5, v: H });
  const right = mirrorProfile(half, W, H);
  return half.concat(right);
}

function sawtoothGable(W: number, H: number): GablePoint[] {
  const pts: GablePoint[] = [];
  const n = Math.max(2, Math.round(W / 3.2));
  pts.push({ u: 0, v: 0 });
  const step = W / n;
  for (let i = 0; i < n; i++) {
    pts.push({ u: i * step, v: H });
    pts.push({ u: (i + 1) * step, v: H });
    pts.push({ u: (i + 1) * step, v: H * 0.18 });
  }
  pts.push({ u: W, v: H * 0.18 });
  return pts;
}

export function gableProfile(style: GableKind, W: number, H: number, seed: number): GablePoint[] {
  switch (style) {
    case 'stepped': {
      const steps = 3 + (seed % 3);
      return steppedGable(W, H, steps);
    }
    case 'neck':
      return neckGable(W, H);
    case 'bell':
      return bellGable(W, H);
    case 'spout':
      return spoutGable(W, H);
    case 'classical':
      return classicalGable(W, H);
    case 'flared':
      return flaredGable(W, H);
    case 'sawtooth':
      return sawtoothGable(W, H);
    default:
      return [
        { u: 0, v: 0 },
        { u: W * 0.5, v: H },
        { u: W, v: 0 },
      ];
  }
}

/* ------------------------------------------------------------------ *
 * Geometry builder
 * ------------------------------------------------------------------ */

interface P3 {
  x: number;
  y: number;
  z: number;
}

export class Builder {
  polys: Poly[] = [];
  windows: WindowInst[] = [];
  doors: DoorInst[] = [];
  strokes: StrokeInst[] = [];

  add(v: number[], m: MatId, s: number): void {
    this.polys.push({ v: new Float32Array(v), m, s });
  }

  /** A planar quad from four world points, shaded from its own normal. */
  quad(a: P3, b: P3, c: P3, d: P3, m: MatId, shadeOverride?: number): void {
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const uz = b.z - a.z;
    const vx = d.x - a.x;
    const vy = d.y - a.y;
    const vz = d.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const s = shadeOverride ?? shadeFor(nx, ny, nz);
    this.add(
      [
        pX(a.x, a.y), pY(a.x, a.y, a.z),
        pX(b.x, b.y), pY(b.x, b.y, b.z),
        pX(c.x, c.y), pY(c.x, c.y, c.z),
        pX(d.x, d.y), pY(d.x, d.y, d.z),
      ],
      m,
      s,
    );
  }

  /** A closed polygon from world points. */
  poly(pts: P3[], m: MatId, shadeOverride?: number): void {
    if (pts.length < 3) return;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      nx += (a.y - b.y) * (a.z + b.z);
      ny += (a.z - b.z) * (a.x + b.x);
      nz += (a.x - b.x) * (a.y + b.y);
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    const s = shadeOverride ?? shadeFor(nx / l, ny / l, nz / l);
    const arr: number[] = [];
    for (const p of pts) arr.push(pX(p.x, p.y), pY(p.x, p.y, p.z));
    this.add(arr, m, s);
  }

  stroke(pts: P3[], m: MatId, w: number, s: number): void {
    if (pts.length < 2) return;
    const arr: number[] = [];
    for (const p of pts) arr.push(pX(p.x, p.y), pY(p.x, p.y, p.z));
    this.strokes.push({ v: new Float32Array(arr), m, w, s });
  }

  /**
   * A polyline that is already in projected space.  Anything built on
   * a facade frame lives in projected coordinates, so it must not be
   * put through the projection a second time.
   */
  strokeProjected(pts: Vec2[], m: MatId, w: number, s: number, batch?: string): void {
    if (pts.length < 2) return;
    const arr: number[] = [];
    for (const p of pts) arr.push(p.x, p.y);
    const st: StrokeInst = { v: new Float32Array(arr), m, w, s };
    if (batch) st.batch = batch;
    this.strokes.push(st);
  }
}

/** Local -> world for a building rotated by `rot` about its centre. */
export function makeLocal(rot: number, cx: number, cy: number) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return (lx: number, ly: number): Vec2 => ({
    x: cx + lx * c - ly * s,
    y: cy + lx * s + ly * c,
  });
}

/** Facade basis in projected space for a wall of a rotated building. */
export function facadeFrameOf(origin: Vec2, uDir: Vec2, height: number): PFrame {
  const o = pX(origin.x, origin.y);
  const oy = pY(origin.x, origin.y, 0);
  const ux = pX(origin.x + uDir.x, origin.y + uDir.y) - o;
  const uy = pY(origin.x + uDir.x, origin.y + uDir.y, 0) - oy;
  return {
    a: ux,
    b: uy,
    c: 0,
    d: -C2,
    e: o,
    f: oy,
    w: Math.hypot(uDir.x, uDir.y),
    h: height,
  };
}

/** Convert facade-local (u,v) to projected space. */
export function framePoint(f: PFrame, u: number, v: number, out: Vec2): void {
  out.x = f.a * u + f.c * v + f.e;
  out.y = f.b * u + f.d * v + f.f;
}

/**
 * Local facade definitions.  Each facade has an origin at the bottom-left
 * (when viewed from outside), a unit direction along the wall, and an
 * outward normal.
 */
interface FacadeDef {
  origin: Vec2;
  u: Vec2;
  normal: Vec2;
  width: number;
}

function facadeDefs(b: Building): FacadeDef[] {
  const toWorld = makeLocal(b.rot, b.x, b.y);
  const hw = b.w / 2;
  const hd = b.d / 2;
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const ux = { x: c, y: s };
  const uy = { x: -s, y: c };
  const o = (lx: number, ly: number) => toWorld(lx, ly);
  return [
    {
      origin: o(-hw, -hd),
      u: ux,
      normal: { x: -uy.x, y: -uy.y },
      width: b.w,
    },
    {
      origin: o(hw, -hd),
      u: uy,
      normal: ux,
      width: b.d,
    },
    {
      origin: o(hw, hd),
      u: { x: -ux.x, y: -ux.y },
      normal: uy,
      width: b.w,
    },
    {
      origin: o(-hw, hd),
      u: { x: -uy.x, y: -uy.y },
      normal: { x: -ux.x, y: -ux.y },
      width: b.d,
    },
  ];
}

const _p: Vec2 = { x: 0, y: 0 };

function addPolyOnFrame(bd: Builder, f: PFrame, pts: { u: number; v: number }[], m: MatId, s: number): void {
  const arr: number[] = [];
  for (const pt of pts) {
    framePoint(f, pt.u, pt.v, _p);
    arr.push(_p.x, _p.y);
  }
  bd.add(arr, m, s);
}

/* ------------------------------------------------------------------ *
 * The generic builder
 * ------------------------------------------------------------------ */

export function buildBuildingGeom(b: Building, coarse = false, fine = false): BuildingGeom {
  const bd = new Builder();
  const toWorld = makeLocal(b.rot, b.x, b.y);
  const defs = facadeDefs(b);
  const hw = b.w / 2;
  const hd = b.d / 2;
  const corner = (lx: number, ly: number): Vec2 => toWorld(lx, ly);

  // Visible facades: normals facing the camera (south-east).
  const visible = defs.map(
    (d) => d.normal.x * VIEW_X + d.normal.y * VIEW_Y > -0.02,
  );

  const ridgeAxis = b.ridgeAxis;
  const ov = b.overhang;
  const eaveH = b.eaveH;

  // The span the roof must bridge, and the resulting ridge height.
  const span = ridgeAxis === 'y' ? b.w : b.d;
  const halfSpan = span / 2 + ov;
  const pitch = Math.max(0.42, Math.min(1.0, b.pitch));
  const roofRise = Math.tan(pitch) * halfSpan;
  const roofZ = eaveH + roofRise;
  const gableTop = b.gable === 'none' ? 0 : roofRise * gableCrown(b.gable);

  /* ---- plinth ---- */
  const plinth = 0.6;
  const pw = b.w + 0.3;
  const pd = b.d + 0.3;
  const pc = [
    corner(-pw / 2, -pd / 2),
    corner(pw / 2, -pd / 2),
    corner(pw / 2, pd / 2),
    corner(-pw / 2, pd / 2),
  ];
  if (!coarse) {
    for (let i = 0; i < 4; i++) {
      const a = pc[i];
      const bb = pc[(i + 1) % 4];
      const nx = bb.y - a.y;
      const ny = -(bb.x - a.x);
      const l = Math.hypot(nx, ny) || 1;
      if ((nx / l) * VIEW_X + (ny / l) * VIEW_Y <= -0.02) continue;
      const sh = shadeFor(nx / l, ny / l, 0);
      bd.quad(
        { x: a.x, y: a.y, z: 0 },
        { x: bb.x, y: bb.y, z: 0 },
        { x: bb.x, y: bb.y, z: plinth },
        { x: a.x, y: a.y, z: plinth },
        'stoneDark',
        Math.max(0, sh - 1),
      );
    }
  }

  /* ---- walls ---- */
  const wallMat: MatId = b.type === 'church' ? 'brickAlt' : 'brick';
  for (let i = 0; i < 4; i++) {
    if (!visible[i]) continue;
    const d = defs[i];
    const f = facadeFrameOf(d.origin, d.u, eaveH);
    // The two faces of a house catch the light differently, and that
    // difference is most of what makes a row of houses read as a row
    // of buildings rather than as a row of blocks.  It is kept even in
    // the simplified house.
    const sh = shadeFor(d.normal.x, d.normal.y, 0);
    const w = d.width;
    let m: MatId = wallMat;
    if (i === 0 && b.frontFinish === 'plaster') m = 'trim';
    if (i === 0 && b.frontFinish === 'stone') m = 'stone';
    bd.add(
      [
        f.e,
        f.f,
        f.e + f.a * w,
        f.f + f.b * w,
        f.e + f.a * w,
        f.f + f.b * w + f.d * eaveH,
        f.e,
        f.f + f.d * eaveH,
      ],
      m,
      sh,
    );

    /* The courses of the masonry.  A wall of Dutch brick is not a flat
     * panel of colour: it is thousands of small bricks, each one a
     * little different, and the mortar between them catches the light.
     * The courses are five times life size, so that they can be read at
     * all; the vertical joints are broken, as they are in a wall laid
     * by hand.
     */
    if (fine && m !== 'trim') {
      const course = 0.34;
      const bond = 1.05;
      /* The mortar is laid a shade below the brick it beds: a joint the
       * same lightness as the wall is a line of nothing at all, and the
       * courses are the only thing that tells a wall from a panel.
       */
      const joint = Math.min(5, Math.max(0, sh - 1));
      const key = `m${joint}`;
      for (let v = course; v < eaveH - 0.1; v += course) {
        const p0: Vec2 = { x: 0, y: 0 };
        const p1: Vec2 = { x: 0, y: 0 };
        framePoint(f, 0, v, p0);
        framePoint(f, w, v, p1);
        bd.strokeProjected([p0, p1], 'mortar', 0.035, joint, key);
      }
      let row = 0;
      for (let v = course; v < eaveH - 0.1; v += course, row++) {
        const off = row % 2 === 0 ? 0 : bond / 2;
        for (let u = off + bond; u < w - 0.05; u += bond) {
          const p0: Vec2 = { x: 0, y: 0 };
          const p1: Vec2 = { x: 0, y: 0 };
          framePoint(f, u, v, p0);
          framePoint(f, u, v + course * 0.92, p1);
          bd.strokeProjected([p0, p1], 'mortar', 0.035, joint, key);
        }
      }
    }
  }

  /* ---- roof ---- */
  const roofMat: MatId =
    b.type === 'farmhouse' || b.type === 'barn'
      ? 'thatch'
      : b.roof === 'flat'
        ? 'roofAlt'
        : 'roof';

  if (b.gable === 'sawtooth') {
    // industrial shed: sawtooth north-light roof
    const n = Math.max(2, Math.round(b.w / 3.2));
    const step = b.w / n;
    for (let i = 0; i < n; i++) {
      const lx0 = -hw + i * step;
      const lx1 = lx0 + step;
      const p0 = corner(lx0, -hd);
      const p1 = corner(lx1, -hd);
      const p2 = corner(lx1, hd);
      bd.quad(
        { x: p0.x, y: p0.y, z: eaveH },
        { x: p1.x, y: p1.y, z: eaveH },
        { x: p1.x, y: p1.y, z: eaveH + gableTop },
        { x: p0.x, y: p0.y, z: eaveH + gableTop * 0.18 },
        'trim',
        Math.min(5, shadeFor(0, 0, 1) + 1),
      );
      bd.quad(
        { x: p1.x, y: p1.y, z: eaveH },
        { x: p2.x, y: p2.y, z: eaveH },
        { x: p2.x, y: p2.y, z: eaveH + gableTop },
        { x: p1.x, y: p1.y, z: eaveH + gableTop },
        'roof',
        shadeFor(0.1, 0.3, 0.9),
      );
    }
  } else {
    // Build the two roof planes.  The plane whose normal points away from
    // the camera is hidden, so only the near slope is drawn.
    for (const side of [-1, 1] as const) {
      let o0: Vec2;
      let o1: Vec2;
      let e0: Vec2;
      let e1: Vec2;
      if (ridgeAxis === 'y') {
        o0 = corner(0, -hd - ov);
        o1 = corner(0, hd + ov);
        e0 = corner(side * (hw + ov), -hd - ov);
        e1 = corner(side * (hw + ov), hd + ov);
      } else {
        o0 = corner(-hw - ov, 0);
        o1 = corner(hw + ov, 0);
        e0 = corner(-hw - ov, side * (hd + ov));
        e1 = corner(hw + ov, side * (hd + ov));
      }
      // outward normal of the plane in plan
      const nx = ridgeAxis === 'y' ? side : 0;
      const ny = ridgeAxis === 'y' ? 0 : side;
      const cw = Math.cos(b.rot);
      const sw = Math.sin(b.rot);
      const wx = nx * cw - ny * sw;
      const wy = nx * sw + ny * cw;
      const facing = wx * VIEW_X + wy * VIEW_Y;

      bd.quad(
        { x: o0.x, y: o0.y, z: roofZ },
        { x: o1.x, y: o1.y, z: roofZ },
        { x: e1.x, y: e1.y, z: eaveH },
        { x: e0.x, y: e0.y, z: eaveH },
        roofMat,
        shadeFor(wx * 0.72, wy * 0.72, 0.55),
      );

      // Tile courses.  Dutch pantiles are laid in overlapping rows, so
      // the roof carries both horizontal courses and vertical pantile
      // joints — without them the roof reads as a painted lid.
      if (coarse) continue;
      const ridgeLen = Math.hypot(o1.x - o0.x, o1.y - o0.y);
      const tiles = Math.max(2, Math.round(ridgeLen / 1.25));
      const uxr = (o1.x - o0.x) / ridgeLen;
      const uyr = (o1.y - o0.y) / ridgeLen;
      const roofShade = Math.min(5, shadeFor(wx * 0.72, wy * 0.72, 0.55));
      for (let k = 1; k < tiles; k++) {
        const t = k / tiles;
        const a = { x: o0.x + (o1.x - o0.x) * t, y: o0.y + (o1.y - o0.y) * t };
        const bb = { x: e0.x + (e1.x - e0.x) * t, y: e0.y + (e1.y - e0.y) * t };
        bd.stroke(
          [
            { x: a.x, y: a.y, z: roofZ - 0.04 },
            { x: bb.x, y: bb.y, z: eaveH + 0.04 },
          ],
          'roofAlt',
          0.05,
          roofShade + 1,
        );
      }
      // horizontal courses running parallel to the eaves
      const courses = Math.max(2, Math.round((roofZ - eaveH) / 0.85));
      for (let k = 1; k < courses; k++) {
        const t = k / courses;
        const z = roofZ - (roofZ - eaveH) * t;
        const a = {
          x: o0.x + (e0.x - o0.x) * t,
          y: o0.y + (e0.y - o0.y) * t,
        };
        const bb = {
          x: o1.x + (e1.x - o1.x) * t,
          y: o1.y + (e1.y - o1.y) * t,
        };
        bd.stroke(
          [
            { x: a.x, y: a.y, z: z + 0.03 },
            { x: bb.x, y: bb.y, z: z + 0.03 },
          ],
          'roofAlt',
          0.07,
          roofShade + 1,
        );
      }
      void uxr;
      void uyr;
      void facing;
    }

    // ridge cap
    if (!coarse) {
      const r0 = ridgeAxis === 'y' ? corner(0, -hd - ov) : corner(-hw - ov, 0);
      const r1 = ridgeAxis === 'y' ? corner(0, hd + ov) : corner(hw + ov, 0);
      bd.quad(
        { x: r0.x, y: r0.y, z: roofZ },
        { x: r1.x, y: r1.y, z: roofZ },
        { x: r1.x, y: r1.y, z: roofZ + 0.24 },
        { x: r0.x, y: r0.y, z: roofZ + 0.24 },
        'roofAlt',
        Math.min(5, shadeFor(0, 0, 1) + 1),
      );
    }
  }

  /* ---- gable screens on the faces perpendicular to the ridge ----
   *
   * The gable wall stands at the end of the ridge, in front of the roof
   * slopes behind it.  It must therefore be laid down *after* the roof:
   * the decorative stepped, bell or neck silhouette is the whole point
   * of an Amsterdam canal house, and a plain painted lid above the
   * eaves would swallow it.
   */
  if (!coarse && b.gable !== 'none' && b.gable !== 'sawtooth') {
    const gableFaces: number[] = ridgeAxis === 'y' ? [0, 2] : [1, 3];
    for (const fi of gableFaces) {
      if (!visible[fi]) continue;
      const d = defs[fi];
      const f = facadeFrameOf(d.origin, d.u, eaveH);
      const prof = gableProfile(b.gable, d.width, gableTop, b.seed);
      const pts: { u: number; v: number }[] = prof.map((p) => ({ u: p.u, v: eaveH + p.v }));
      const sh = shadeFor(d.normal.x, d.normal.y, 0);
      let gm: MatId = wallMat;
      if (fi === 0 && b.frontFinish === 'plaster') gm = 'trim';
      if (fi === 0 && b.frontFinish === 'stone') gm = 'stone';
      addPolyOnFrame(bd, f, pts, gm, sh);

      // a stone or plaster band marking the gable's edge
      if (b.gable === 'classical' || b.gable === 'flared' || b.gable === 'spout' || b.gable === 'stepped') {
        const band: { u: number; v: number }[] = [
          { u: 0, v: eaveH - 0.34 },
          { u: d.width, v: eaveH - 0.34 },
          { u: d.width, v: eaveH + 0.14 },
          { u: 0, v: eaveH + 0.14 },
        ];
        addPolyOnFrame(bd, f, band, 'trim', Math.min(5, sh + 1));
      }

      // The outline of the gable, traced in stone.  This is the line
      // that makes a stepped or bell gable legible at a distance.
      // The frame already lives in projected space, so the outline is
      // traced there too — projecting it twice would fling the line
      // across the city.
      const edgePts: Vec2[] = prof.map((p) => {
        const out: Vec2 = { x: 0, y: 0 };
        framePoint(f, p.u, eaveH + p.v, out);
        return out;
      });
      bd.strokeProjected(edgePts, 'trim', 0.12, Math.min(5, sh + 2));

      // The eaves of the roof overhang the gable and throw a shadow
      // across its upper part.
      const edgeY = fi === 0 ? -(hd + ov) : hd + ov;
      const ridgeEnd = corner(0, edgeY);
      for (const side of [-1, 1] as const) {
        const eaveEnd = corner(side * (hw + ov), edgeY);
        bd.stroke(
          [
            { x: ridgeEnd.x, y: ridgeEnd.y, z: roofZ + 0.12 },
            { x: eaveEnd.x, y: eaveEnd.y, z: eaveH + 0.12 },
          ],
          'roofAlt',
          0.1,
          Math.max(0, sh - 1),
        );
      }
    }
  }

  /* ---- eaves cornice band ---- */
  for (let i = 0; !coarse && i < 4; i++) {
    if (!visible[i]) continue;
    const d = defs[i];
    const f = facadeFrameOf(d.origin, d.u, eaveH);
    const sh = shadeFor(d.normal.x, d.normal.y, 0);
    addPolyOnFrame(
      bd,
      f,
      [
        { u: 0, v: eaveH - 0.4 },
        { u: d.width, v: eaveH - 0.4 },
        { u: d.width, v: eaveH - 0.04 },
        { u: 0, v: eaveH - 0.04 },
      ],
      'trim',
      Math.min(5, sh + 1),
    );
  }

  /* ---- openings ---- */
  const rng = (() => {
    let t = b.seed + 1;
    return () => {
      t ^= t << 13;
      t ^= t >>> 17;
      t ^= t << 5;
      return ((t >>> 0) % 100000) / 100000;
    };
  })();

  const isMonument = b.type === 'townhall' || b.type === 'monument' || !!b.special;
  const facadeIndices = [0, 1, 2, 3];

  for (const fi of facadeIndices) {
    if (coarse) break;
    if (!visible[fi]) continue;
    const d = defs[fi];
    const f = facadeFrameOf(d.origin, d.u, eaveH);
    const isFront = fi === 0;
    const width = d.width;

    if (b.special) continue; // special buildings get bespoke detailing

    // ground floor: door or loading entrance
    const groundH = b.floorH;
    if (isFront || fi === 1) {
      const hasLoading = b.hoistBeam && isFront;
      if (hasLoading) {
        const dw = Math.min(width * 0.42, 4.2);
        bd.doors.push({
          f,
          u: (width - dw) / 2,
          v: 0,
          w: dw,
          h: groundH * 0.92,
          arched: false,
          loading: true,
          double: false,
        });
      } else {
        const dw = Math.min(1.5, width * 0.22);
        const du = width * (isFront ? 0.5 + rng() * 0.22 - 0.11 : 0.2 + rng() * 0.6);
        const du2 = isFront ? Math.max(0.5, Math.min(width - dw - 0.3, du)) : du;
        bd.doors.push({
          f,
          u: du2,
          v: 0,
          w: dw,
          h: groundH * 0.72,
          arched: rng() < 0.22,
          loading: false,
          double: rng() < 0.3,
        });
      }
    }

    // upper floors
    const upperFloors = Math.max(0, b.floors - 1);
    const bays = Math.max(1, Math.round(width / (isFront ? 5.2 : 6.4)));
    const bayW = width / bays;
    for (let fl = 0; fl < upperFloors; fl++) {
      const vBase = groundH + fl * b.floorH;
      const winH = Math.min(b.floorH * 0.56, 2.3);
      for (let bi = 0; bi < bays; bi++) {
        const u = bi * bayW + bayW * 0.5;
        const ww = Math.min(bayW * 0.46, 1.5);
        const vv = vBase + b.floorH * 0.32;
        const style: WindowStyle =
          fl === 0 && bi % 2 === 0 && rng() < 0.18 ? 'arched' : rng() < 0.12 ? 'round' : 'sash';
        bd.windows.push({
          f,
          u: u - ww / 2,
          v: vv,
          w: ww,
          h: winH,
          style,
          lit: rng() < 0.18,
          shutters: rng() < 0.24 && !isMonument,
        });
      }
    }

    // gable loft window
    if (b.gable !== 'none' && (fi === 0 || fi === 2)) {
      const gw = Math.min(width * 0.2, 1.4);
      const gh = Math.min(gableTop * 0.42, 1.9);
      bd.windows.push({
        f,
        u: width / 2 - gw / 2,
        v: eaveH + gableTop * 0.3,
        w: gw,
        h: gh,
        style: rng() < 0.5 ? 'round' : 'diamond',
        lit: rng() < 0.14,
        shutters: false,
      });
    }
  }

  /* ---- chimney ----
   * A chimney is a hand's width wide on the screen when the city is
   * seen from across the water, but it costs a fill for every face.
   * The simplified house has none.
   */
  if (b.chimney && !coarse) {
    const cxLocal = ridgeAxis === 'y' ? 0 : (rng() - 0.5) * b.w * 0.5;
    const cyLocal = ridgeAxis === 'y' ? (rng() - 0.5) * b.d * 0.5 : 0;
    const wch = 0.85;
    const dch = 0.7;
    const chH = 2.4 + rng() * 1.5;
    const chBase = roofZ - 0.5;
    const q = [
      corner(cxLocal - wch / 2, cyLocal - dch / 2),
      corner(cxLocal + wch / 2, cyLocal - dch / 2),
      corner(cxLocal + wch / 2, cyLocal + dch / 2),
      corner(cxLocal - wch / 2, cyLocal + dch / 2),
    ];
    for (let i = 0; i < 4; i++) {
      const a = q[i];
      const bb = q[(i + 1) % 4];
      const nx = bb.y - a.y;
      const ny = -(bb.x - a.x);
      const l = Math.hypot(nx, ny) || 1;
      if ((nx / l) * VIEW_X + (ny / l) * VIEW_Y <= -0.02) continue;
      const sh = shadeFor(nx / l, ny / l, 0);
      bd.quad(
        { x: a.x, y: a.y, z: chBase },
        { x: bb.x, y: bb.y, z: chBase },
        { x: bb.x, y: bb.y, z: chBase + chH },
        { x: a.x, y: a.y, z: chBase + chH },
        'brickAlt',
        sh,
      );
    }
    // chimney cap
    const cap = 0.24;
    for (let i = 0; i < 4; i++) {
      const a = q[i];
      const bb = q[(i + 1) % 4];
      const nx = bb.y - a.y;
      const ny = -(bb.x - a.x);
      const l = Math.hypot(nx, ny) || 1;
      if ((nx / l) * VIEW_X + (ny / l) * VIEW_Y <= -0.02) continue;
      const sh = shadeFor(nx / l, ny / l, 0);
      bd.quad(
        { x: a.x, y: a.y, z: chBase + chH },
        { x: bb.x, y: bb.y, z: chBase + chH },
        { x: bb.x, y: bb.y, z: chBase + chH + cap },
        { x: a.x, y: a.y, z: chBase + chH + cap },
        'stoneDark',
        Math.min(5, sh + 1),
      );
    }
  }

  /* ---- hoist beam ---- */
  if (b.hoistBeam && defs[0].width > 3 && !coarse) {
    const d = defs[0];
    const f = facadeFrameOf(d.origin, d.u, eaveH);
    const by = eaveH - 1.4;
    addPolyOnFrame(
      bd,
      f,
      [
        { u: 0.8, v: by },
        { u: 0.8 + 2.6, v: by },
        { u: 0.8 + 2.6, v: by + 0.26 },
        { u: 0.8, v: by + 0.26 },
      ],
      'timber',
      1,
    );
  }

  /* ---- ground shadow ---- */
  const foot = [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)];
  const shadow = new Float32Array(16);
  const sOffX = (-SUN.x / SUN.z) * (eaveH + roofRise) * 0.5;
  const sOffY = (-SUN.y / SUN.z) * (eaveH + roofRise) * 0.5;
  for (let i = 0; i < 4; i++) {
    const a = foot[i];
    const sx = a.x + sOffX;
    const sy = a.y + sOffY;
    shadow[i * 4] = pX(a.x, a.y);
    shadow[i * 4 + 1] = pY(a.x, a.y, 0);
    shadow[i * 4 + 2] = pX(sx, sy);
    shadow[i * 4 + 3] = pY(sx, sy, 0);
  }

  return {
    polys: bd.polys,
    windows: bd.windows,
    doors: bd.doors,
    strokes: bd.strokes,
    shadow,
    radius: Math.hypot(b.w, b.d) * 0.6 + eaveH + roofRise,
    cx: pX(b.x, b.y),
    cy: pY(b.x, b.y, 0),
    depth: b.depth,
    special: b.special,
    massH: eaveH + roofRise,
  };
}
