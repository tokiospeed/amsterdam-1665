import type { Vec2 } from '../core/vec';
import type { Building, WindowStyle } from '../world/types';
import {
  Builder,
  facadeFrameOf,
  framePoint,
  makeLocal,
  pX,
  pY,
  shadeFor,
  type BuildingGeom,
  type DoorInst,
  type PFrame,
  type WindowInst,
} from './building';

/* ------------------------------------------------------------------ *
 * Bespoke architecture
 *
 * The landmarks of the city cannot be described by the generic
 * house program: a church needs a tower with a crown, the City Hall
 * needs a colossal order and a pediment, and the East India House
 * needs a courtyard.  Each is built here as real construction.
 * ------------------------------------------------------------------ */

const VIEW_X = 0.7071067811865476;
const VIEW_Y = -0.7071067811865476;

/** A box in world space, drawn as its visible faces plus the top. */
function box(
  bd: Builder,
  c: (lx: number, ly: number) => Vec2,
  lx0: number,
  ly0: number,
  lx1: number,
  ly1: number,
  z0: number,
  z1: number,
  mat: Parameters<Builder['quad']>[4],
  topMat: Parameters<Builder['quad']>[4] = mat,
  sideShade?: number,
): void {
  const p = [
    c(lx0, ly0),
    c(lx1, ly0),
    c(lx1, ly1),
    c(lx0, ly1),
  ];
  for (let i = 0; i < 4; i++) {
    const a = p[i];
    const b = p[(i + 1) % 4];
    const nx = b.y - a.y;
    const ny = -(b.x - a.x);
    const l = Math.hypot(nx, ny) || 1;
    if ((nx / l) * VIEW_X + (ny / l) * VIEW_Y <= -0.02) continue;
    const s = sideShade ?? shadeFor(nx / l, ny / l, 0);
    bd.quad(
      { x: a.x, y: a.y, z: z0 },
      { x: b.x, y: b.y, z: z0 },
      { x: b.x, y: b.y, z: z1 },
      { x: a.x, y: a.y, z: z1 },
      mat,
      s,
    );
  }
  bd.poly(
    [
      { x: p[0].x, y: p[0].y, z: z1 },
      { x: p[1].x, y: p[1].y, z: z1 },
      { x: p[2].x, y: p[2].y, z: z1 },
      { x: p[3].x, y: p[3].y, z: z1 },
    ],
    topMat,
    shadeFor(0, 0, 1),
  );
}

/** A horizontal slab (cornice, string course) slightly proud of a wall. */
function slab(
  bd: Builder,
  c: (lx: number, ly: number) => Vec2,
  lx0: number,
  ly0: number,
  lx1: number,
  ly1: number,
  z: number,
  h: number,
  mat: Parameters<Builder['quad']>[4],
): void {
  box(bd, c, lx0, ly0, lx1, ly1, z, z + h, mat, mat);
}

/**
 * The courses of the masonry, drawn on a wall.
 *
 * Brick without courses is a flat panel of colour, and the City Hall is
 * brick from its base to its cornice.  The joints are gathered into one
 * path, as they are in the ordinary houses, so the hall costs about as
 * much to draw as a terrace of small houses does.
 */
function masonry(
  bd: Builder,
  origin: Vec2,
  uDir: Vec2,
  width: number,
  z0: number,
  z1: number,
  joint: number,
): void {
  const f = facadeFrameOf(origin, uDir, z1);
  const course = 0.34;
  const bond = 1.05;
  const key = `m${joint}`;
  const p0: Vec2 = { x: 0, y: 0 };
  const p1: Vec2 = { x: 0, y: 0 };
  for (let v = course; v < z1 - z0 - 0.1; v += course) {
    framePoint(f, 0, z0 + v, p0);
    framePoint(f, width, z0 + v, p1);
    bd.strokeProjected([p0, p1], 'mortar', 0.035, joint, key);
  }
  let row = 0;
  for (let v = course; v < z1 - z0 - 0.1; v += course, row++) {
    const off = row % 2 === 0 ? 0 : bond / 2;
    for (let u = off + bond; u < width - 0.05; u += bond) {
      framePoint(f, u, z0 + v, p1);
      framePoint(f, u, z0 + v + course * 0.92, p0);
      bd.strokeProjected([p0, p1], 'mortar', 0.035, joint, key);
    }
  }
}

/** A cone or spire rising from a polygon ring. */
function cone(
  bd: Builder,
  c: (lx: number, ly: number) => Vec2,
  pts: [number, number][],
  z0: number,
  z1: number,
  mat: Parameters<Builder['quad']>[4],
  apexX = 0,
  apexY = 0,
): void {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const pa = c(a[0], a[1]);
    const pb = c(b[0], b[1]);
    const apex = c(apexX, apexY);
    bd.poly(
      [
        { x: pa.x, y: pa.y, z: z0 },
        { x: pb.x, y: pb.y, z: z0 },
        { x: apex.x, y: apex.y, z: z1 },
      ],
      mat,
    );
  }
}

/** A ring of points describing a regular polygon. */
function ring(r: number, n: number, offset = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + offset;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/** A shallow dome built from stacked rings. */
function dome(
  bd: Builder,
  c: (lx: number, ly: number) => Vec2,
  r: number,
  z0: number,
  h: number,
  mat: Parameters<Builder['quad']>[4],
  rings = 4,
  segs = 8,
  ox = 0,
  oy = 0,
): void {
  const levels: { z: number; r: number }[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    levels.push({ z: z0 + h * Math.sin((t * Math.PI) / 2), r: r * Math.cos((t * Math.PI) / 2) });
  }
  for (let i = 0; i < rings; i++) {
    const a = levels[i];
    const b = levels[i + 1];
    const pa = ring(a.r, segs, Math.PI / 8);
    const pb = ring(b.r, segs, Math.PI / 8);
    for (let k = 0; k < segs; k++) {
      const p0 = c(pa[k][0] + ox, pa[k][1] + oy);
      const p1 = c(pa[(k + 1) % segs][0] + ox, pa[(k + 1) % segs][1] + oy);
      const p2 = c(pb[(k + 1) % segs][0] + ox, pb[(k + 1) % segs][1] + oy);
      const p3 = c(pb[k][0] + ox, pb[k][1] + oy);
      bd.poly(
        [
          { x: p0.x, y: p0.y, z: a.z },
          { x: p1.x, y: p1.y, z: a.z },
          { x: p2.x, y: p2.y, z: b.z },
          { x: p3.x, y: p3.y, z: b.z },
        ],
        mat,
      );
    }
  }
  const top = c(ox, oy);
  bd.poly(
    [
      { x: top.x, y: top.y, z: z0 + h },
      ...ring(levels[rings].r, segs, Math.PI / 8).map((p) => {
        const q = c(p[0] + ox, p[1] + oy);
        return { x: q.x, y: q.y, z: levels[rings].z };
      }),
    ],
    mat,
  );
}

/** Add a window to a facade frame. */
function win(
  bd: Builder,
  f: PFrame,
  u: number,
  v: number,
  w: number,
  h: number,
  style: WindowStyle,
  lit = false,
): void {
  const inst: WindowInst = { f, u, v, w, h, style, lit, shutters: false };
  bd.windows.push(inst);
}

/** Add a door to a facade frame. */
function door(
  bd: Builder,
  f: PFrame,
  u: number,
  v: number,
  w: number,
  h: number,
  arched = true,
  double = false,
): void {
  const inst: DoorInst = {
    f,
    u,
    v,
    w,
    h,
    arched,
    loading: false,
    double,
  };
  bd.doors.push(inst);
}

/* ------------------------------------------------------------------ *
 * Churches
 * ------------------------------------------------------------------ */

interface ChurchSpec {
  /** tower plan width */
  tw: number;
  /** tower height to the eaves of its crown */
  th: number;
  /** crown treatment */
  crown: 'spire' | 'lantern' | 'dome' | 'low';
  /** nave eave height */
  eave: number;
  /** buttress depth */
  buttress: number;
}

const CHURCHES: Record<string, ChurchSpec> = {
  oudeKerk: { tw: 22, th: 40, crown: 'low', eave: 17, buttress: 2.4 },
  westerkerk: { tw: 23, th: 46, crown: 'spire', eave: 19, buttress: 2.8 },
  zuiderkerk: { tw: 20, th: 56, crown: 'lantern', eave: 18, buttress: 2.2 },
  noorderkerk: { tw: 19, th: 46, crown: 'low', eave: 16, buttress: 2.0 },
};

function buildChurch(b: Building, spec: ChurchSpec): BuildingGeom {
  const bd = new Builder();
  const toWorld = makeLocal(b.rot, b.x, b.y);
  const c = (lx: number, ly: number): Vec2 => toWorld(lx, ly);
  const hw = b.w / 2;
  const hd = b.d / 2;
  const eave = spec.eave;
  const ov = 0.8;

  // --- nave walls -------------------------------------------------
  box(bd, c, -hw, -hd, hw, hd, 0, eave, 'brickAlt', 'brickAlt');

  // --- buttresses -------------------------------------------------
  const nB = Math.max(3, Math.round(b.d / 18));
  for (let i = 0; i < nB; i++) {
    const ly = -hd + ((i + 0.5) / nB) * b.d;
    for (const side of [-1, 1] as const) {
      const bx = side * (hw + spec.buttress / 2);
      box(bd, c, bx - spec.buttress / 2, ly - 1.5, bx + spec.buttress / 2, ly + 1.5, 0, eave * 0.92, 'brick', 'stone');
      // the weathered set-off at the top of each buttress
      slab(
        bd,
        c,
        bx - spec.buttress / 2 - 0.35,
        ly - 1.85,
        bx + spec.buttress / 2 + 0.35,
        ly + 1.85,
        eave * 0.92,
        0.7,
        'stone',
      );
    }
  }

  // --- steep nave roof --------------------------------------------
  const halfSpan = hw + ov;
  const pitch = 0.92;
  const rise = Math.tan(pitch) * halfSpan;
  const roofZ = eave + rise;
  for (const side of [-1, 1] as const) {
    const e0 = c(side * halfSpan, -hd - ov);
    const e1 = c(side * halfSpan, hd + ov);
    const r0 = c(0, -hd - ov);
    const r1 = c(0, hd + ov);
    const nx = side * Math.cos(b.rot);
    const ny = side * Math.sin(b.rot);
    bd.poly(
      [
        { x: r0.x, y: r0.y, z: roofZ },
        { x: r1.x, y: r1.y, z: roofZ },
        { x: e1.x, y: e1.y, z: eave },
        { x: e0.x, y: e0.y, z: eave },
      ],
      'roof',
      shadeFor(nx * 0.62, ny * 0.62, 0.62),
    );
  }
  // ridge crest
  {
    const r0 = c(0, -hd - ov);
    const r1 = c(0, hd + ov);
    bd.quad(
      { x: r0.x, y: r0.y, z: roofZ },
      { x: r1.x, y: r1.y, z: roofZ },
      { x: r1.x, y: r1.y, z: roofZ + 0.35 },
      { x: r0.x, y: r0.y, z: roofZ + 0.35 },
      'lead',
      Math.min(5, shadeFor(0, 0, 1) + 1),
    );
  }
  // gable ends of the nave
  for (const side of [-1, 1] as const) {
    const a = c(-hw, side * hd);
    const bb = c(hw, side * hd);
    const top = c(0, side * hd);
    bd.poly(
      [
        { x: a.x, y: a.y, z: eave },
        { x: bb.x, y: bb.y, z: eave },
        { x: top.x, y: top.y, z: roofZ },
      ],
      'brickAlt',
      shadeFor(side * Math.sin(b.rot) * 0.7, -side * Math.cos(b.rot) * 0.7, 0),
    );
  }

  // --- tall arched nave windows -----------------------------------
  const ux = { x: Math.cos(b.rot), y: Math.sin(b.rot) };
  for (const side of [-1, 1] as const) {
    const origin = side === -1 ? c(-hw, -hd) : c(hw, hd);
    const f = facadeFrameOf(origin, side === -1 ? ux : { x: -ux.x, y: -ux.y }, eave);
    const nWin = Math.max(2, Math.round(b.d / 22));
    for (let i = 0; i < nWin; i++) {
      const u = ((i + 0.5) / nWin) * b.d;
      win(bd, f, u - 2.4, eave * 0.42, 4.8, eave * 0.42, 'arched', i % 3 === 0);
    }
  }

  // --- west tower --------------------------------------------------
  const tw = spec.tw;
  const th = spec.th;
  const tcy = -hd + tw * 0.35;
  const tcx = 0;
  box(bd, c, tcx - tw / 2, tcy - tw / 2, tcx + tw / 2, tcy + tw / 2, 0, th, 'brickAlt', 'brickAlt');

  // stone quoins at the corners
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      const qx = tcx + sx * (tw / 2 - 0.9);
      const qy = tcy + sy * (tw / 2 - 0.9);
      box(bd, c, qx - 0.9, qy - 0.9, qx + 0.9, qy + 0.9, 0, th * 0.86, 'stone', 'stone');
    }
  }

  // belfry stage: darker stone with louvred openings
  const belfryZ = th * 0.68;
  box(
    bd,
    c,
    tcx - tw / 2 + 0.35,
    tcy - tw / 2 + 0.35,
    tcx + tw / 2 - 0.35,
    tcy + tw / 2 - 0.35,
    belfryZ,
    th,
    'stone',
    'stone',
  );
  // louvres
  for (const side of [-1, 1] as const) {
    const origin =
      side === -1
        ? c(tcx - tw / 2 + 0.3, tcy - tw / 2 + 0.3)
        : c(tcx + tw / 2 - 0.3, tcy + tw / 2 - 0.3);
    const f = facadeFrameOf(
      origin,
      side === -1 ? { x: 0, y: 1 } : { x: 0, y: -1 },
      th,
    );
    for (const u of [tw * 0.28, tw * 0.72]) {
      win(bd, f, u - 2.1, belfryZ + 3.2, 4.2, 7.4, 'loading', false);
    }
  }
  // clock face on the tower's south front
  {
    const origin = c(tcx - tw / 2 + 0.2, tcy - tw / 2 - 0.05);
    const f = facadeFrameOf(origin, { x: 1, y: 0 }, th);
    win(bd, f, tw / 2 - 3.4, th * 0.5, 6.8, 6.8, 'round', false);
  }

  // --- crown --------------------------------------------------------
  /* The crown stands on the tower, and the tower stands at the west end
   * of the church: the rings of the spire are carried round to the
   * tower, or the spire would float over the middle of the nave.
   */
  const tpts = (r: number, n: number, off = 0): [number, number][] =>
    ring(r, n, off).map(([x, y]) => [x + tcx, y + tcy] as [number, number]);
  if (spec.crown === 'spire') {
    const r = tw * 0.36;
    // a stone cornice under the spire, and the slender lead cone above
    slab(bd, c, tcx - tw / 2 - 0.5, tcy - tw / 2 - 0.5, tcx + tw / 2 + 0.5, tcy + tw / 2 + 0.5, th - 1.1, 1.1, 'stone');
    cone(bd, c, tpts(r, 8, Math.PI / 8), th, th + tw * 1.8, 'lead');
    // a small lantern at the foot of the spire
    box(bd, c, tcx - 2.2, tcy - 2.2, tcx + 2.2, tcy + 2.2, th - 1, th + 2.6, 'lead', 'lead');
    // the ball and cross at the apex
    const apex = c(tcx, tcy);
    bd.poly(
      [
        { x: apex.x, y: apex.y, z: th + tw * 1.8 },
        { x: apex.x, y: apex.y, z: th + tw * 1.8 + 1.8 },
        { x: apex.x + 0.9, y: apex.y, z: th + tw * 1.8 + 1.2 },
      ],
      'bronze',
    );
  } else if (spec.crown === 'lantern') {
    const r = tw * 0.46;
    // an octagonal lantern drum with a cap
    box(bd, c, tcx - r, tcy - r, tcx + r, tcy + r, th, th + 7, 'brickAlt', 'stone');
    cone(bd, c, tpts(r, 8, Math.PI / 8), th + 7, th + 15, 'lead');
    const apex = c(tcx, tcy);
    bd.stroke(
      [
        { x: apex.x, y: apex.y, z: th + 15 },
        { x: apex.x, y: apex.y, z: th + 18.2 },
      ],
      'lead',
      0.22,
      4,
    );
  } else if (spec.crown === 'dome') {
    dome(bd, c, tw * 0.46, th, tw * 0.8, 'bronze', 4, 8, tcx, tcy);
  } else {
    const r = tw * 0.5;
    cone(bd, c, tpts(r, 4, Math.PI / 4), th, th + tw * 0.55, 'lead');
    // a little lantern
    box(bd, c, tcx - 2, tcy - 2, tcx + 2, tcy + 2, th + tw * 0.55 - 1, th + tw * 0.55 + 3.4, 'lead', 'lead');
  }

  // --- west front --------------------------------------------------
  {
    const origin = c(-hw, -hd);
    const f = facadeFrameOf(origin, ux, eave);
    door(bd, f, b.w / 2 - 3.6, 0, 7.2, 9.5, true, true);
    win(bd, f, b.w / 2 - 11, eave * 0.55, 5.2, 8.5, 'arched', false);
    win(bd, f, b.w / 2 + 6, eave * 0.55, 5.2, 8.5, 'arched', false);
  }

  return finishGeom(b, bd, eave + rise);
}

/* ------------------------------------------------------------------ *
 * The City Hall on the Dam
 * ------------------------------------------------------------------ */

function buildTownHall(b: Building): BuildingGeom {
  const bd = new Builder();
  const toWorld = makeLocal(b.rot, b.x, b.y);
  const c = (lx: number, ly: number): Vec2 => toWorld(lx, ly);
  const hw = b.w / 2;
  const hd = b.d / 2;

  const base = 3.4;
  const orderTop = 12.2;
  const cornice = 15.2;

  // rusticated stone base
  box(bd, c, -hw - 0.5, -hd - 0.5, hw + 0.5, hd + 0.5, 0, base, 'stone', 'stone');

  // brick upper storeys
  box(bd, c, -hw, -hd, hw, hd, base, cornice, 'brick', 'roof');

  /* The brickwork of the hall.  The front is ninety-six metres of
   * wall; without the courses of the masonry it would read as a strip
   * of flat colour between the pilasters.
   */
  {
    const front = c(-hw, -hd);
    masonry(bd, front, { x: Math.cos(b.rot), y: Math.sin(b.rot) }, b.w, base, cornice, 2);
    const side = c(hw, -hd);
    masonry(bd, side, { x: -Math.sin(b.rot), y: Math.cos(b.rot) }, b.d, base, cornice, 1);
  }

  // colossal pilasters across the front
  const nPil = 9;
  for (let i = 0; i < nPil; i++) {
    const u = (i + 0.5) / nPil;
    const px = -hw + u * b.w;
    const pw = b.w / nPil / 2.1;
    // the shaft of the pilaster, in pale stone against the brick
    box(bd, c, px - pw / 2, -hd - 0.7, px + pw / 2, -hd + 0.4, base, orderTop, 'trim', 'trim');
    // the plinth at its foot
    box(bd, c, px - pw / 2 - 0.35, -hd - 0.9, px + pw / 2 + 0.35, -hd + 0.4, base, base + 1.1, 'stoneDark', 'stoneDark');
    // capital
    slab(bd, c, px - pw / 2 - 0.3, -hd - 1.0, px + pw / 2 + 0.3, -hd + 0.4, orderTop, 0.7, 'trim');
  }
  // pilasters on the flanks
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < 3; i++) {
      const py = -hd + ((i + 0.5) / 3) * b.d;
      const pw = 1.5;
      const lx = side * (hw + 0.45);
      box(bd, c, lx - 0.4, py - pw / 2, lx + 0.4, py + pw / 2, base, orderTop, 'trim', 'trim');
    }
  }

  // entablature and main cornice
  slab(bd, c, -hw - 0.8, -hd - 0.9, hw + 0.8, hd + 0.5, orderTop, 0.8, 'trim');
  slab(bd, c, -hw - 1.3, -hd - 1.4, hw + 1.3, hd + 0.7, cornice - 1.1, 1.1, 'trim');

  // inscription band along the front
  {
    const origin = c(-hw, -hd - 1.0);
    const f = facadeFrameOf(origin, { x: Math.cos(b.rot), y: Math.sin(b.rot) }, cornice);
    win(bd, f, b.w * 0.2, orderTop + 0.9, b.w * 0.6, 1.3, 'small', false);
  }

  /* The lead roof: a shallow hipped roof with a long ridge, the way
   * the City Hall was covered in 1665.  It is deliberately low: the
   * building was made to be read as a wall of stone crowned by light
   * timber, not as a house with a roof on it.
   */
  const roofRise = 4.9;
  const roofZ = cornice + roofRise;
  hipRoof(bd, c, -hw - 0.4, -hd - 0.4, hw + 0.4, hd + 0.4, cornice, roofRise, 'lead');

  // pediment over the centre
  {
    /* The pediment covers the central bay, not the whole front: a
     * triangle as wide as the building would be a gable, and the point
     * of a pediment is that it crowns one bay.
     */
    const pedW = b.w * 0.34;
    const pedH = 12.4;
    const y = -hd - 1.1;
    const l = c(-pedW / 2, y);
    const rr = c(pedW / 2, y);
    const apex = c(0, y);
    bd.poly(
      [
        { x: l.x, y: l.y, z: cornice },
        { x: rr.x, y: rr.y, z: cornice },
        { x: apex.x, y: apex.y, z: cornice + pedH },
      ],
      'trim',
      shadeFor(Math.sin(b.rot) * 0.7, -Math.cos(b.rot) * 0.7, 0),
    );
    // the sculpture group in the tympanum
    const sc = c(0, y - 0.4);
    bd.poly(
      [
        { x: sc.x - 4.6, y: sc.y, z: cornice + 0.8 },
        { x: sc.x + 4.6, y: sc.y, z: cornice + 0.8 },
        { x: sc.x + 3.2, y: sc.y, z: cornice + 4.2 },
        { x: sc.x - 3.2, y: sc.y, z: cornice + 4.2 },
      ],
      'stoneDark',
      3,
    );
    bd.poly(
      [
        { x: sc.x - 1.5, y: sc.y, z: cornice + 4.2 },
        { x: sc.x + 1.5, y: sc.y, z: cornice + 4.2 },
        { x: sc.x, y: sc.y, z: cornice + 6.2 },
      ],
      'stoneDark',
      4,
    );
    // raking cornices
    for (const s of [-1, 1] as const) {
      const a = c(s * pedW / 2, y);
      const bb = c(0, y);
      bd.quad(
        { x: a.x, y: a.y, z: cornice - 0.1 },
        { x: bb.x, y: bb.y, z: cornice + pedH + 0.45 },
        { x: bb.x, y: bb.y, z: cornice + pedH + 0.05 },
        { x: a.x, y: a.y, z: cornice - 0.4 },
        'trim',
        Math.min(5, shadeFor(0, 0, 1) + 1),
      );
    }
    // and the horizontal cornice that the pediment stands on
    bd.quad(
      { x: l.x, y: l.y, z: cornice - 0.5 },
      { x: rr.x, y: rr.y, z: cornice - 0.5 },
      { x: rr.x, y: rr.y, z: cornice - 1.2 },
      { x: l.x, y: l.y, z: cornice - 1.2 },
      'trim',
      Math.min(5, shadeFor(0, 0, 1) + 1),
    );
  }

  // windows between the pilasters
  {
    const origin = c(-hw, -hd - 0.2);
    const f = facadeFrameOf(origin, { x: Math.cos(b.rot), y: Math.sin(b.rot) }, cornice);
    for (let i = 0; i < nPil; i++) {
      const u = ((i + 0.5) / nPil) * b.w;
      win(bd, f, u - 2.2, base + 2.2, 4.4, 6.4, 'arched', i % 4 === 1);
    }
    door(bd, f, b.w / 2 - 4.5, 0, 9, 8.5, true, true);
  }
  // ground-floor windows on the flanks
  for (const side of [-1, 1] as const) {
    const origin = side === -1 ? c(-hw - 0.2, hd) : c(hw + 0.2, -hd);
    const f = facadeFrameOf(
      origin,
      side === -1 ? { x: 0, y: -1 } : { x: 0, y: 1 },
      cornice,
    );
    for (let i = 0; i < 3; i++) {
      const u = ((i + 0.5) / 3) * b.d;
      win(bd, f, u - 2.1, base + 2.4, 4.2, 6.2, 'sash', i === 1);
    }
  }

  /* The cupola on the ridge — the crowning lantern of the town hall.
   * It is built last of all, so that the roof cannot swallow it: the
   * lantern stands above the lead, and the eye must be able to find it
   * against the sky.  A stone drum, a cornice, an octagonal lead cap,
   * a ball and a vane.
   */
  {
    const cw = 11.0;
    const cd = 9.5;
    const base = roofZ + 0.2;
    // the drum
    box(bd, c, -cw / 2, -cd / 2, cw / 2, cd / 2, base, base + 5.0, 'stone', 'stone');
    // a dark opening in each face of the drum
    for (const [dx, dy, ux, uy] of [
      [0, -cd / 2 - 0.06, 1, 0],
      [cw / 2 + 0.06, 0, 0, 1],
    ] as const) {
      const o = c(dx, dy);
      const f = facadeFrameOf(o, { x: ux, y: uy }, base + 5.0);
      win(bd, f, cw * 0.28, base + 1.1, cw * 0.44, 2.7, 'arched', false);
    }
    // the cornice under the cap
    slab(bd, c, -cw / 2 - 0.7, -cd / 2 - 0.7, cw / 2 + 0.7, cd / 2 + 0.7, base + 5.0, 0.7, 'trim');
    // the octagonal lead cap
    const ring: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      ring.push([Math.cos(a) * (cw / 2 + 0.7), Math.sin(a) * (cd / 2 + 0.7)]);
    }
    cone(bd, c, ring, base + 5.7, base + 11.6, 'lead');
    // the ball and the vane
    const sp = c(0, 0);
    bd.poly(
      [
        { x: sp.x, y: sp.y, z: base + 11.6 },
        { x: c(1.2, 0).x, y: c(1.2, 0).y, z: base + 12.7 },
        { x: sp.x, y: sp.y, z: base + 13.8 },
        { x: c(-1.2, 0).x, y: c(-1.2, 0).y, z: base + 12.7 },
      ],
      'bronze',
      shadeFor(0, 0, 1),
    );
    bd.stroke(
      [
        { x: sp.x, y: sp.y, z: base + 13.6 },
        { x: sp.x, y: sp.y, z: base + 17.4 },
      ],
      'lead',
      0.22,
      4,
    );
    // the cock that sits on the vane
    bd.stroke(
      [
        { x: sp.x, y: sp.y, z: base + 16.6 },
        { x: sp.x + 2.0, y: sp.y, z: base + 16.2 },
      ],
      'bronze',
      0.2,
      3,
    );
  }

  return finishGeom(b, bd, cornice);
}

/** A hipped roof over a rectangular block, with a ridge along the long side. */
function hipRoof(
  bd: Builder,
  c: (lx: number, ly: number) => Vec2,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  rise: number,
  mat: Parameters<Builder['quad']>[4],
): void {
  const ov = 0.5;
  const ax = x0 - ov;
  const ay = y0 - ov;
  const bx = x1 + ov;
  const by = y1 + ov;
  const long = bx - ax >= by - ay;
  const ridgeZ = z + rise;

  const corner = (lx: number, ly: number) => {
    const p = c(lx, ly);
    return { x: p.x, y: p.y, z };
  };
  const A = corner(ax, ay);
  const B = corner(bx, ay);
  const C = corner(bx, by);
  const D = corner(ax, by);

  if (long) {
    const hy = (ay + by) / 2;
    const r0 = corner(ax + (bx - ax) * 0.28, hy);
    const r1 = corner(bx - (bx - ax) * 0.28, hy);
    r0.z = ridgeZ;
    r1.z = ridgeZ;
    // the two long slopes
    bd.poly([A, B, r1, r0], mat, shadeFor(0, -0.5, 0.7));
    bd.poly([D, C, r1, r0], mat, shadeFor(0, 0.5, 0.7));
    // the two hips
    bd.poly([B, C, r1], mat, shadeFor(0.7, 0, 0.7));
    bd.poly([D, A, r0], mat, shadeFor(-0.7, 0, 0.7));
    // ridge cap
    bd.quad(r0, r1, { x: r1.x, y: r1.y, z: ridgeZ + 0.22 }, { x: r0.x, y: r0.y, z: ridgeZ + 0.22 }, mat);
  } else {
    const hx = (ax + bx) / 2;
    const r0 = corner(hx, ay + (by - ay) * 0.28);
    const r1 = corner(hx, by - (by - ay) * 0.28);
    r0.z = ridgeZ;
    r1.z = ridgeZ;
    bd.poly([A, B, r1, r0], mat, shadeFor(0, -0.5, 0.7));
    bd.poly([D, C, r1, r0], mat, shadeFor(0, 0.5, 0.7));
    bd.poly([B, C, r1], mat, shadeFor(0.7, 0, 0.7));
    bd.poly([D, A, r0], mat, shadeFor(-0.7, 0, 0.7));
    bd.quad(r0, r1, { x: r1.x, y: r1.y, z: ridgeZ + 0.22 }, { x: r0.x, y: r0.y, z: ridgeZ + 0.22 }, mat);
  }
}

/* ------------------------------------------------------------------ *
 * The East India House
 * ------------------------------------------------------------------ */

function buildVocHouse(b: Building): BuildingGeom {
  const bd = new Builder();
  const toWorld = makeLocal(b.rot, b.x, b.y);
  const c = (lx: number, ly: number): Vec2 => toWorld(lx, ly);
  const hw = b.w / 2;
  const hd = b.d / 2;
  const eave = 14.2;
  const wing = 13;

  // the four wings of a courtyard block
  const cx0 = -hw + wing;
  const cx1 = hw - wing;
  const cy0 = -hd + wing;
  const cy1 = hd - wing;

  // south and north wings run the full width; east and west close the court
  const blocks: [number, number, number, number][] = [
    [-hw, cy0, hw, cy1],
    [-hw, cy1, hw, hd],
    [-hw, cy0, cx0, cy1],
    [cx1, cy0, hw, cy1],
  ];

  // the walls of each wing
  for (const [x0, y0, x1, y1] of blocks) {
    box(bd, c, x0, y0, x1, y1, 0, eave, 'brickAlt', 'roof');
  }
  // the courtyard floor, seen through the open court
  box(bd, c, cx0, cy0, cx1, cy1, 0.04, 0.14, 'stone', 'stone');

  // a stone cornice running round the whole block, laid before the roofs
  // so that it reads as a band on the walls and not a lid on the house
  slab(bd, c, -hw - 0.7, -hd - 0.7, hw + 0.7, hd + 0.7, eave - 0.9, 0.9, 'trim');

  // hipped roofs over the wings
  for (const [x0, y0, x1, y1] of blocks) {
    hipRoof(bd, c, x0, y0, x1, y1, eave, 3.6, 'roof');
  }

  // rusticated stone base along the street front
  box(bd, c, -hw - 0.4, -hd - 0.4, hw + 0.4, -hd + 0.6, 0, 2.6, 'stone', 'stone');

  // colossal pilasters across the front
  const nPil = 9;
  for (let i = 0; i < nPil; i++) {
    const u = (i + 0.5) / nPil;
    const px = -hw + u * b.w;
    const pw = b.w / nPil / 2.1;
    box(bd, c, px - pw / 2, -hd - 0.85, px + pw / 2, -hd + 0.5, 2.6, eave - 2.4, 'stone', 'stone');
    // capital
    slab(bd, c, px - pw / 2 - 0.3, -hd - 1.1, px + pw / 2 + 0.3, -hd + 0.5, eave - 2.4, 0.6, 'trim');
  }
  // entablature above the order
  slab(bd, c, -hw - 1.0, -hd - 1.2, hw + 1.0, -hd + 0.5, eave - 1.8, 1.0, 'trim');

  // a pediment over the centre bay
  {
    const pedW = b.w * 0.36;
    const pedH = 4.4;
    const y = -hd - 1.2;
    const l = c(-pedW / 2, y);
    const rr = c(pedW / 2, y);
    const apex = c(0, y);
    bd.poly(
      [
        { x: l.x, y: l.y, z: eave },
        { x: rr.x, y: rr.y, z: eave },
        { x: apex.x, y: apex.y, z: eave + pedH },
      ],
      'stone',
      shadeFor(Math.sin(b.rot) * 0.7, -Math.cos(b.rot) * 0.7, 0),
    );
    for (const s of [-1, 1] as const) {
      const a = c((s * pedW) / 2, y);
      const bb = c(0, y);
      bd.quad(
        { x: a.x, y: a.y, z: eave - 0.15 },
        { x: bb.x, y: bb.y, z: eave + pedH + 0.3 },
        { x: bb.x, y: bb.y, z: eave + pedH },
        { x: a.x, y: a.y, z: eave - 0.45 },
        'trim',
        Math.min(5, shadeFor(0, 0, 1) + 1),
      );
    }
  }

  // windows between the pilasters
  {
    const origin = c(-hw, -hd - 0.3);
    const f = facadeFrameOf(origin, { x: Math.cos(b.rot), y: Math.sin(b.rot) }, eave);
    for (let i = 0; i < nPil; i++) {
      const u = ((i + 0.5) / nPil) * b.w;
      win(bd, f, u - 2.1, 5.2, 4.2, 5.4, 'arched', i % 3 === 0);
    }
    door(bd, f, b.w / 2 - 3.6, 0, 7.2, 8.2, true, true);
  }
  // windows on the courtyard front
  {
    const origin = c(-hw, cy1 - 0.2);
    const f = facadeFrameOf(origin, { x: Math.cos(b.rot), y: Math.sin(b.rot) }, eave);
    for (let i = 0; i < 6; i++) {
      const u = ((i + 0.5) / 6) * b.w;
      win(bd, f, u - 1.9, 4.6, 3.8, 4.6, 'sash', i % 2 === 0);
    }
  }

  return finishGeom(b, bd, eave + 3.6);
}

/* ------------------------------------------------------------------ *
 * Free-standing towers
 * ------------------------------------------------------------------ */

function buildTower(b: Building): BuildingGeom {
  const bd = new Builder();
  const toWorld = makeLocal(b.rot, b.x, b.y);
  const c = (lx: number, ly: number): Vec2 => toWorld(lx, ly);
  const hw = b.w / 2;
  const hd = b.d / 2;
  const h = b.eaveH;

  // battered shaft
  box(bd, c, -hw, -hd, hw, hd, 0, h * 0.5, 'stone', 'stone');
  box(bd, c, -hw * 0.9, -hd * 0.9, hw * 0.9, hd * 0.9, h * 0.5, h * 0.86, 'brickAlt', 'brickAlt');

  // belfry openings
  for (const side of [-1, 1] as const) {
    const origin =
      side === -1 ? c(-hw * 0.9, -hd * 0.9) : c(hw * 0.9, hd * 0.9);
    const f = facadeFrameOf(
      origin,
      side === -1 ? { x: 0, y: 1 } : { x: 0, y: -1 },
      h,
    );
    for (const u of [b.w * 0.28, b.w * 0.72]) {
      win(bd, f, u - b.w * 0.18, h * 0.56, b.w * 0.36, h * 0.2, 'loading', false);
    }
  }

  // cornice and a leaded pyramid
  slab(bd, c, -hw * 1.1, -hd * 1.1, hw * 1.1, hd * 1.1, h * 0.86, 0.8, 'trim');
  const pts = ring(Math.max(hw, hd) * 1.05, 4, Math.PI / 4);
  cone(bd, c, pts, h * 0.86 + 0.8, h * 0.86 + 0.8 + hw * 1.5, 'lead');

  return finishGeom(b, bd, h * 0.86 + 0.8 + hw * 1.5);
}

/* ------------------------------------------------------------------ */

function finishGeom(b: Building, bd: Builder, height: number): BuildingGeom {
  const toWorld = makeLocal(b.rot, b.x, b.y);
  const hw = b.w / 2;
  const hd = b.d / 2;
  const foot = [toWorld(-hw, -hd), toWorld(hw, -hd), toWorld(hw, hd), toWorld(-hw, hd)];
  const shadow = new Float32Array(16);
  for (let i = 0; i < 4; i++) {
    const a = foot[i];
    shadow[i * 4] = pX(a.x, a.y);
    shadow[i * 4 + 1] = pY(a.x, a.y, 0);
    shadow[i * 4 + 2] = pX(a.x, a.y);
    shadow[i * 4 + 3] = pY(a.x, a.y, 0);
  }
  return {
    polys: bd.polys,
    windows: bd.windows,
    doors: bd.doors,
    strokes: bd.strokes,
    shadow,
    radius: Math.hypot(b.w, b.d) * 0.6 + height,
    cx: pX(b.x, b.y),
    cy: pY(b.x, b.y, 0),
    depth: b.depth,
    special: b.special,
    massH: height,
  };
}

/* ------------------------------------------------------------------ */

/** Build the bespoke geometry for a landmark, or null for a generic one. */
export function buildSpecialGeom(b: Building): BuildingGeom | null {
  switch (b.special) {
    case 'oudeKerk':
    case 'westerkerk':
    case 'zuiderkerk':
    case 'noorderkerk':
      return buildChurch(b, CHURCHES[b.special]);
    case 'townhall':
      return buildTownHall(b);
    case 'voc':
      return buildVocHouse(b);
    default:
      if (b.type === 'tower') return buildTower(b);
      return null;
  }
}
