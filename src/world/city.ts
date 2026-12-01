import { Rng } from '../core/math';
import { arcPoints, offsetPolyline, resample, smoothPolyline } from './layout';
import { PALETTES } from './materials';
import type {
  Bridge,
  Building,
  BuildingType,
  Crane,
  District,
  Field,
  Figure,
  GableKind,
  Landmark,
  Parcel,
  RoadPath,
  Ship,
  Stall,
  Tree,
  Vehicle,
  Waterway,
  Windmill,
} from './types';
import { WaterIndex } from './water';
import { Occupancy, footprintsOverlap } from './occupancy';
import type { Footprint } from './occupancy';

/* ------------------------------------------------------------------ *
 * Geographic frame
 *
 * World units are metres.  The Amsterdam core occupies roughly the
 * rectangle x[-1100, 900], y[-900, 1500].  North is +y; the IJ lies
 * along the northern edge and the Amstel enters from the south-east.
 * ------------------------------------------------------------------ */

/** Centre of the historic core (near the Dam / Oude Kerk). */
export const CORE = { x: 0, y: 0 };

/** The canal ring: concentric arcs opening towards the IJ in the north. */
export interface CanalDef {
  id: string;
  name: string;
  radius: number;
  /** arc start/end in radians */
  a0: number;
  a1: number;
  width: number;
  /** how far outside the arc the quay/buildings sit */
  offset: number;
  district: string;
}

/**
 * The horseshoe of canals.  Angles run counter-clockwise from the
 * north-west (124°) around the west, south and east and back to the
 * north-east (56°), so the ring opens to the IJ exactly as it did
 * after the 1652–1672 excavations.  The sixty-degree opening at the
 * north is the old town, the Dam and the basins of the Kolk.
 */
export const CANALS: CanalDef[] = [
  {
    id: 'prinsengracht',
    name: 'Prinsengracht',
    radius: 300,
    a0: Math.PI * 0.644,
    a1: Math.PI * 2.356,
    width: 22,
    offset: 13,
    district: 'canal',
  },
  {
    id: 'keizersgracht',
    name: 'Keizersgracht',
    radius: 420,
    a0: Math.PI * 0.655,
    a1: Math.PI * 2.345,
    width: 26,
    offset: 15,
    district: 'canal',
  },
  {
    id: 'herengracht',
    name: 'Herengracht',
    radius: 540,
    a0: Math.PI * 0.63,
    a1: Math.PI * 2.37,
    width: 28,
    offset: 16,
    district: 'canal',
  },
  {
    id: 'singel',
    name: 'Singel',
    radius: 665,
    a0: Math.PI * 0.66,
    a1: Math.PI * 2.34,
    width: 24,
    offset: 13,
    district: 'canal',
  },
];

/**
 * The fourteen radial lanes that link the concentric canals — the
 * streets that give the ring its spokes.
 */
export const RADIALS: number[] = Array.from(
  { length: 14 },
  (_, k) => CANALS[0].a0 + (k / 13) * (CANALS[0].a1 - CANALS[0].a0),
);

/**
 * Where a radial lane meets the water: the radius of the channel and
 * half the width of the gap the lane has to leave for it.
 */
function radialCuts(a: number): { r: number; half: number; width: number }[] {
  const cuts: { r: number; half: number; width: number }[] = [];
  for (const c of CANALS) {
    if (a < c.a0 - 0.03 || a > c.a1 + 0.03) continue;
    cuts.push({ r: c.radius, half: c.width / 2 + 4, width: c.width });
  }
  if (a >= BROUWERSGRACHT.a0 - 0.03 && a <= BROUWERSGRACHT.a1 + 0.03) {
    cuts.push({
      r: BROUWERSGRACHT.radius,
      half: BROUWERSGRACHT.width / 2 + 4,
      width: BROUWERSGRACHT.width,
    });
  }
  cuts.sort((p, q) => p.r - q.r);
  return cuts;
}

/**
 * The stretches of a radial lane that lie on dry land: the lane is cut
 * wherever it meets a canal, because there it is a bridge.
 */
function radialSegments(a: number): { r0: number; r1: number }[] {
  const inner = CANALS[0].radius - 26;
  const outer = CANALS[3].radius + 30;
  const segs: { r0: number; r1: number }[] = [];
  let cursor = inner;
  for (const cut of radialCuts(a)) {
    const lo = cut.r - cut.half;
    const hi = cut.r + cut.half;
    if (lo > cursor + 6) segs.push({ r0: cursor, r1: lo });
    cursor = Math.max(cursor, hi);
  }
  if (cursor < outer - 6) segs.push({ r0: cursor, r1: outer });
  return segs;
}

/**
 * How far a point lies from the nearest radial lane.  A plot that
 * would straddle a lane is left out of the terrace, so the lanes run
 * clear through the houses and reach the quay at proper openings.
 */
function radialClearance(x: number, y: number): number {
  const r = Math.hypot(x - CORE.x, y - CORE.y);
  if (r < CANALS[0].radius - 50 || r > CANALS[3].radius + 70) return Infinity;
  const a = Math.atan2(y - CORE.y, x - CORE.x);
  let best = Infinity;
  for (const ra of RADIALS) {
    let d = a - ra;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) > 0.1) continue;
    best = Math.min(best, Math.abs(Math.sin(d)) * r);
  }
  return best;
}

/** Brouwersgracht: a short west-side spur linking the outer ring. */
export const BROUWERSGRACHT = {
  radius: 598,
  a0: Math.PI * 0.7,
  a1: Math.PI * 1.14,
  width: 18,
  offset: 10,
};

export interface CityBlock {
  /** outer polygon of the block (world) */
  poly: { x: number; y: number }[];
  /** side facing the street, as an edge index */
  front: number;
  district: string;
}

interface BuildContext {
  buildings: Building[];
  waterways: Waterway[];
  roads: RoadPath[];
  parcels: Parcel[];
  fields: Field[];
  trees: Tree[];
  figures: Figure[];
  vehicles: Vehicle[];
  stalls: Stall[];
  ships: Ship[];
  mills: Windmill[];
  cranes: Crane[];
  bridges: Bridge[];
  landmarks: Landmark[];
  /** spatial index of open water — nothing may be built in it */
  waterIndex: WaterIndex;
  /** spatial index of standing buildings — nothing may overlap */
  occupancy: Occupancy;
  /** ground kept clear: squares, yards and the forecourts of landmarks */
  reserved: Footprint[];
  /** buildings taken down to make room for a landmark */
  evicted: Set<number>;
  id: number;
}

/** Register a waterway both in the world list and in the keep-out index. */
function addWater(ctx: BuildContext, w: Waterway): void {
  ctx.waterways.push(w);
  ctx.waterIndex.add(w);
}

/**
 * Take down the buildings that a landmark has displaced and rebuild the
 * index of what stands.  The City Hall is a special case: it is put up
 * last, and whatever the medieval quarter had built across its ground
 * is cleared away so that the hall stands in the open.
 */
function evictClashing(ctx: BuildContext): void {
  if (ctx.evicted.size === 0) return;
  ctx.buildings = ctx.buildings.filter((b) => !ctx.evicted.has(b.id));
  ctx.evicted.clear();
  ctx.occupancy.reset();
  for (const b of ctx.buildings) {
    ctx.occupancy.add({ x: b.x, y: b.y, w: b.w, d: b.d, rot: b.rot }, b.id);
  }
}

/* ------------------------------------------------------------------ */

function pickGable(rng: Rng, prestige: number): GableKind {
  const roll = rng.next();
  if (prestige > 0.72) {
    if (roll < 0.42) return 'classical';
    if (roll < 0.7) return 'flared';
    if (roll < 0.86) return 'neck';
    return 'bell';
  }
  if (roll < 0.3) return 'stepped';
  if (roll < 0.52) return 'neck';
  if (roll < 0.7) return 'bell';
  if (roll < 0.84) return 'spout';
  if (roll < 0.93) return 'flared';
  return 'classical';
}

function makeBuilding(
  ctx: BuildContext,
  opts: {
    x: number;
    y: number;
    rot: number;
    w: number;
    d: number;
    floors: number;
    floorH: number;
    type: BuildingType;
    district: string;
    prestige?: number;
    gable?: GableKind;
    ridgeAxis?: 'x' | 'y';
    pitch?: number;
    pal?: number;
    seed?: number;
    special?: Building['special'];
    wing?: Building['wing'];
    hoistBeam?: boolean;
    dormer?: boolean;
    chimney?: boolean;
    depthBias?: number;
    frontFinish?: Building['frontFinish'];
    /** landmarks ignore the water keep-out */
    essential?: boolean;
  },
): void {
  const rng = new Rng(opts.seed ?? (opts.x * 7919 + opts.y * 104729 + ctx.id * 31) | 0);
  const fp: Footprint = { x: opts.x, y: opts.y, w: opts.w, d: opts.d, rot: opts.rot };
  // Nothing stands in open water.  Landmarks are exempt because the
  // city would be wrong without them.
  if (!opts.essential && ctx.waterIndex.footprintHits(opts.x, opts.y, opts.w, opts.d, opts.rot)) {
    return;
  }
  /* Nor may one house stand inside another.  A footprint that clashes
   * with an existing building is refused; the gap it leaves reads as a
   * yard or a passage, which is exactly how the old quarters grew.
   */
  if (!opts.essential && !ctx.occupancy.fits(fp)) {
    return;
  }
  /* A square is a square: no house is built across the open ground of
   * the Dam, the yards or the forecourt of a landmark.  The market
   * place has to be wide enough to be seen as a market place.
   */
  if (!opts.essential) {
    for (const r of ctx.reserved) {
      if (footprintsOverlap(fp, r, 0.4)) return;
    }
  } else {
    /* A landmark claims its ground.  Whatever was standing in the way
     * is taken down, so that a house is never left inside the City Hall
     * and the front of the building is never hidden by a neighbour.
     */
    for (const id of ctx.occupancy.clashes(fp, 0.8)) ctx.evicted.add(id);
  }
  const floors = opts.floors;
  const floorH = opts.floorH;
  const eaveH = floors * floorH;
  const gable = opts.gable ?? pickGable(rng, opts.prestige ?? 0.3);
  // The ridge runs across the street so that the decorative gable faces
  // the street — the arrangement used throughout the canal ring.
  const ridgeAxis =
    opts.ridgeAxis ??
    (opts.type === 'barn' || opts.type === 'farmhouse' || opts.type === 'millHouse' || opts.type === 'shed'
      ? 'x'
      : 'y');
  const pitch = opts.pitch ?? rng.range(0.58, 0.86);
  const ridgeH =
    gable === 'classical' || gable === 'flared'
      ? rng.range(1.5, 2.6)
      : gable === 'none'
        ? 0
        : rng.range(2.0, 3.4);
  const palIdx = opts.pal ?? Math.floor(rng.next() * PALETTES.length);
  const mat = PALETTES[palIdx].set;

  const b: Building = {
    id: ctx.id++,
    type: opts.type,
    x: opts.x,
    y: opts.y,
    w: opts.w,
    d: opts.d,
    rot: opts.rot,
    eaveH,
    floors,
    floorH,
    bays: Math.max(1, Math.round(opts.w / rng.range(4.6, 6.4))),
    gable,
    gableH: ridgeH,
    roof: gable === 'none' ? 'flat' : 'gable',
    ridgeAxis,
    pitch,
    overhang: rng.range(0.25, 0.7),
    mat,
    seed: rng.int(0, 0xffff),
    district: opts.district,
    chimney: opts.chimney ?? (opts.type !== 'church' && rng.chance(0.55)),
    hoistBeam: opts.hoistBeam,
    dormer: opts.dormer,
    wing: opts.wing,
    special: opts.special,
    frontFinish: opts.frontFinish,
    depth: (opts.x - opts.y) * 0.4082 + (opts.depthBias ?? 0),
    radius: Math.hypot(opts.w, opts.d) * 0.5 + eaveH + ridgeH,
  };
  ctx.buildings.push(b);
  ctx.occupancy.add({ x: b.x, y: b.y, w: b.w, d: b.d, rot: b.rot }, b.id);
  if (opts.essential) evictClashing(ctx);
}

/* ------------------------------------------------------------------ *
 * Canal-side row construction
 * ------------------------------------------------------------------ */

/**
 * Builds the two facing rows of houses along a canal arc.  Each plot
 * gets its own width, height, gable and palette, so the silhouette
 * of the street changes continuously.
 */
function canalRow(
  ctx: BuildContext,
  pts: { x: number; y: number }[],
  side: 1 | -1,
  opts: {
    district: string;
    depth: number;
    prestige: number;
    minWidth: number;
    maxWidth: number;
    floorsMin: number;
    floorsMax: number;
    quay: number;
    gapChance?: number;
    seed: number;
  },
): void {
  const rng = new Rng(opts.seed);
  const line = resample(pts, 4);
  const total = line.length;
  let i = 0;
  let along = 0;
  while (i < total - 2) {
    const p = line[i];
    const nxt = line[i + 1];
    const dx = nxt.x - p.x;
    const dy = nxt.y - p.y;
    const l = Math.hypot(dx, dy) || 1;
    const tx = dx / l;
    const ty = dy / l;
    // outward normal of the arc (pointing away from ring centre)
    const nx = -ty * side;
    const ny = tx * side;

    const width = rng.range(opts.minWidth, opts.maxWidth);
    const setback = opts.quay + rng.range(0, 1.5);

    // A gap here reads as an alley, courtyard entrance or small yard.
    const isGap = rng.chance(opts.gapChance ?? 0.07);

    if (!isGap) {
      const floors = rng.int(opts.floorsMin, opts.floorsMax);
      const floorH = rng.range(3.0, 3.5);
      const cx = p.x + nx * (setback + opts.depth / 2);
      const cy = p.y + ny * (setback + opts.depth / 2);
      const rot = Math.atan2(-nx, ny);
      // A lane crossing here would run through the house, so the plot
      // is given up and the lane reaches the quay through the gap.
      if (radialClearance(cx, cy) < width / 2 + 3.2) {
        along += width + rng.range(0.15, 0.9);
        i += Math.max(1, Math.round(along / 4));
        along = 0;
        continue;
      }
      makeBuilding(ctx, {
        x: cx,
        y: cy,
        rot,
        w: width,
        d: opts.depth,
        floors,
        floorH,
        type: 'canalHouse',
        district: opts.district,
        prestige: opts.prestige,
        pal: Math.floor(rng.next() * PALETTES.length),
        // many Amsterdam houses were given a plastered or painted front
        frontFinish: rng.chance(0.2) ? 'plaster' : rng.chance(0.08) ? 'stone' : 'brick',
      });
    }

    along += width + rng.range(0.15, 0.9);
    i += Math.max(1, Math.round(along / 4));
    along = 0;
  }
}

/**
 * A run of narrow houses sharing party walls — a terrace.
 *
 * The medieval quarters were not scatterings of detached houses; they
 * were walls of narrow plots, four or six of them under one roof line,
 * broken now and then by a yard.  Drawing them as terraces gives the
 * streets a grain and keeps the skyline legible.
 *
 * `n` is the direction the houses grow away from the street; `f` is a
 * point on the street front.
 */
function terraceRow(
  ctx: BuildContext,
  rng: Rng,
  opts: {
    /** a point on the street front */
    fx: number;
    fy: number;
    /** unit normal: the direction the houses grow */
    nx: number;
    ny: number;
    /** number of plots */
    count: number;
    depth: number;
    minWidth: number;
    maxWidth: number;
    district: string;
    prestige: number;
    /** chance that a plot is left open as a yard */
    gapChance?: number;
    /** offset of the terrace along the street from `f` */
    start?: number;
  },
): number {
  const { nx, ny } = opts;
  // the width axis of the houses: rot is set so that the front faces
  // the street, and then the width runs along (ny, -nx)
  const ax = ny;
  const ay = -nx;
  let along = opts.start ?? 0;
  for (let k = 0; k < opts.count; k++) {
    const w = rng.range(opts.minWidth, opts.maxWidth);
    const alongNext = along + w;
    // the centre of this plot, pushed back from the street line
    const cx = opts.fx + ax * (along + w / 2) + nx * (opts.depth / 2);
    const cy = opts.fy + ay * (along + w / 2) + ny * (opts.depth / 2);
    along = alongNext;
    if (rng.chance(opts.gapChance ?? 0.08)) continue;
    makeBuilding(ctx, {
      x: cx,
      y: cy,
      rot: Math.atan2(-nx, ny),
      w,
      d: opts.depth,
      floors: rng.int(2, 4),
      floorH: rng.range(2.7, 3.25),
      type: 'canalHouse',
      district: opts.district,
      prestige: opts.prestige,
      pal: Math.floor(rng.next() * PALETTES.length),
      frontFinish: rng.chance(0.18) ? 'plaster' : 'brick',
    });
  }
  return along;
}

/** Scatters trees, people and small props along a street edge. */
function dressStreet(
  ctx: BuildContext,
  pts: { x: number; y: number }[],
  rng: Rng,
  district: string,
  opts: { treeChance?: number; people?: number; side?: 1 | -1; inset?: number } = {},
): void {
  const side = opts.side ?? 1;
  const inset = opts.inset ?? 6;
  const line = resample(pts, 11);
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    const nxt = line[Math.min(line.length - 1, i + 1)];
    const prv = line[Math.max(0, i - 1)];
    const dx = nxt.x - prv.x;
    const dy = nxt.y - prv.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * side;
    const ny = (dx / l) * side;
    if (rng.chance(opts.treeChance ?? 0.18)) {
      ctx.trees.push({
        id: ctx.id++,
        x: p.x + nx * inset + rng.jitter(1.2),
        y: p.y + ny * inset + rng.jitter(1.2),
        r: rng.range(2.2, 4.1),
        h: rng.range(6, 11),
        kind: rng.chance(0.45) ? 'elm' : rng.chance(0.5) ? 'willow' : 'poplar',
        district,
        seed: rng.int(0, 9999),
      });
    }
  }

  const count = opts.people ?? 0;
  for (let i = 0; i < count; i++) {
    const p = line[rng.int(0, line.length - 1)];
    ctx.figures.push({
      id: ctx.id++,
      x: p.x + rng.jitter(5),
      y: p.y + rng.jitter(5),
      rot: rng.range(0, Math.PI * 2),
      h: rng.range(1.55, 1.85),
      role: rng.pick([
        'merchant',
        'craftsman',
        'shopkeeper',
        'housewife',
        'traveller',
        'child',
        'official',
        'clergyman',
        'soldier',
      ]),
      phase: rng.range(0, Math.PI * 2),
      speed: rng.range(0.7, 1.25),
      district,
      carry: rng.chance(0.25) ? rng.pick(['basket', 'sack', 'crate']) : 'none',
    });
  }
}

/* ------------------------------------------------------------------ *
 * District generators
 * ------------------------------------------------------------------ */

/**
 * The ring is laid down in two passes: first the water and its quays,
 * then the houses.  Splitting it this way lets every other district
 * test its footprints against the canals before a single brick is put
 * down, so nothing is ever built in the water.
 */
function buildCanalRingWater(ctx: BuildContext): void {
  for (let ci = 0; ci < CANALS.length; ci++) {
    const c = CANALS[ci];
    const centre = arcPoints(CORE.x, CORE.y, c.radius, c.a0, c.a1, 180);
    const smooth = smoothPolyline(centre, 2);

    addWater(ctx, {
      id: ctx.id++,
      kind: 'canal',
      pts: smooth,
      width: c.width,
      district: c.district,
      name: c.name,
    });

    // quays
    ctx.roads.push({
      id: ctx.id++,
      pts: offsetPolyline(smooth, c.width / 2 + 1.6),
      width: 3.2,
      kind: 'quay',
      district: c.district,
    });
    ctx.roads.push({
      id: ctx.id++,
      pts: offsetPolyline(smooth, -(c.width / 2 + 1.6)),
      width: 3.2,
      kind: 'quay',
      district: c.district,
    });

    // street behind the outer row
    const backStreet = offsetPolyline(smooth, c.width / 2 + c.offset + 22);
    ctx.roads.push({
      id: ctx.id++,
      pts: backStreet,
      width: 7,
      kind: 'street',
      district: c.district,
    });
  }

  // Brouwersgracht spur
  const bg = smoothPolyline(
    arcPoints(CORE.x, CORE.y, BROUWERSGRACHT.radius, BROUWERSGRACHT.a0, BROUWERSGRACHT.a1, 60),
    1,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'canal',
    pts: bg,
    width: BROUWERSGRACHT.width,
    district: 'canal',
    name: 'Brouwersgracht',
  });

  // radial cross streets linking the concentric canals.  They are cut
  // wherever they meet the water: there the lane becomes a bridge.
  for (let k = 0; k < RADIALS.length; k++) {
    const a = RADIALS[k];
    for (const seg of radialSegments(a)) {
      const steps = Math.max(2, Math.round((seg.r1 - seg.r0) / 16));
      const pts: { x: number; y: number }[] = [];
      for (let t = 0; t <= steps; t++) {
        const r = seg.r0 + (seg.r1 - seg.r0) * (t / steps);
        pts.push({ x: CORE.x + Math.cos(a) * r, y: CORE.y + Math.sin(a) * r });
      }
      ctx.roads.push({ id: ctx.id++, pts, width: 5.5, kind: 'street', district: 'canal' });
    }
  }
}

function buildCanalRing(ctx: BuildContext): void {
  for (let ci = 0; ci < CANALS.length; ci++) {
    const c = CANALS[ci];
    const centre = arcPoints(CORE.x, CORE.y, c.radius, c.a0, c.a1, 180);
    const smooth = smoothPolyline(centre, 2);

    const outer = offsetPolyline(smooth, c.width / 2 + c.offset);
    const inner = offsetPolyline(smooth, -(c.width / 2 + c.offset));

    const prestige = ci >= 2 ? 0.68 : ci === 1 ? 0.5 : 0.34;

    // outer side (away from centre) — the grander, outer ring
    canalRow(ctx, outer, 1, {
      district: c.district,
      depth: 20 + ci * 1.5,
      prestige,
      minWidth: 5.4 + ci * 0.5,
      maxWidth: 8.4 + ci * 1.3,
      floorsMin: 3 + (ci >= 2 ? 1 : 0),
      floorsMax: 4 + (ci >= 2 ? 1 : 0),
      quay: 3.2,
      seed: 1000 + ci * 77,
    });
    canalRow(ctx, inner, -1, {
      district: c.district,
      depth: 19 + ci * 1.5,
      prestige: prestige * 0.9,
      minWidth: 5.0 + ci * 0.3,
      maxWidth: 7.6 + ci * 0.9,
      floorsMin: 3,
      floorsMax: 4 + (ci >= 2 ? 1 : 0),
      quay: 3.0,
      seed: 2000 + ci * 91,
    });

    const backStreet = offsetPolyline(smooth, c.width / 2 + c.offset + 22);
    dressStreet(ctx, backStreet, new Rng(5000 + ci * 31), c.district, {
      treeChance: 0.14,
      people: 26 - ci * 4,
      side: -1,
      inset: 3.4,
    });

    /* Behind the canal row lies the deep block: a back street, then the
     * yards, workshops and outbuildings of the houses whose fronts are
     * on the canal.  Amsterdam was built back-to-front, and these
     * modest structures are what give the ring its density — without
     * them the space between the canals reads as open ground.
     */
    const backLine = offsetPolyline(smooth, c.width / 2 + c.offset + 20 + 30);
    const brng = new Rng(5100 + ci * 67);
    const ptsBack = resample(backLine, 7);
    for (let i = 0; i < ptsBack.length - 1; i++) {
      const p = ptsBack[i];
      const n = ptsBack[i + 1];
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      const l = Math.hypot(dx, dy) || 1;
      const tx = dx / l;
      const ty = dy / l;
      const nx = -ty;
      const ny = tx;
      // The line runs along the back of the block; the outbuildings
      // face the lane, so the row is set a little off the line.
      const w = brng.range(4.5, 9.5);
      const d = brng.range(5.5, 10);
      const cx = p.x + nx * brng.range(2, 7) + tx * w * 0.5;
      const cy = p.y + ny * brng.range(2, 7) + ty * w * 0.5;
      if (brng.chance(0.22)) continue;
      const shed = brng.chance(0.55);
      makeBuilding(ctx, {
        x: cx,
        y: cy,
        rot: Math.atan2(-nx, ny),
        w,
        d,
        floors: shed ? 1 : brng.int(2, 3),
        floorH: brng.range(2.5, 3),
        type: shed ? 'shed' : 'canalHouse',
        district: c.district,
        prestige: 0.18,
        pal: Math.floor(brng.next() * PALETTES.length),
        frontFinish: 'brick',
      });
    }
  }

  // Brouwersgracht spur
  const bg = smoothPolyline(
    arcPoints(CORE.x, CORE.y, BROUWERSGRACHT.radius, BROUWERSGRACHT.a0, BROUWERSGRACHT.a1, 60),
    1,
  );
  canalRow(ctx, offsetPolyline(bg, BROUWERSGRACHT.width / 2 + BROUWERSGRACHT.offset), 1, {
    district: 'canal',
    depth: 19,
    prestige: 0.62,
    minWidth: 6.5,
    maxWidth: 10.5,
    floorsMin: 3,
    floorsMax: 4,
    quay: 3,
    seed: 4100,
  });
  canalRow(ctx, offsetPolyline(bg, -(BROUWERSGRACHT.width / 2 + BROUWERSGRACHT.offset)), -1, {
    district: 'canal',
    depth: 18,
    prestige: 0.5,
    minWidth: 5.4,
    maxWidth: 8.2,
    floorsMin: 3,
    floorsMax: 4,
    quay: 3,
    seed: 4150,
  });

  // the lanes between the canals: narrow stoepen with an elm or two
  for (let k = 0; k < RADIALS.length; k++) {
    const a = RADIALS[k];
    for (const seg of radialSegments(a)) {
      const steps = Math.max(2, Math.round((seg.r1 - seg.r0) / 16));
      const pts: { x: number; y: number }[] = [];
      for (let t = 0; t <= steps; t++) {
        const r = seg.r0 + (seg.r1 - seg.r0) * (t / steps);
        pts.push({ x: CORE.x + Math.cos(a) * r, y: CORE.y + Math.sin(a) * r });
      }
      dressStreet(ctx, pts, new Rng(6000 + k * 17), 'canal', {
        treeChance: 0.16,
        people: 6,
        inset: 3.2,
      });
    }
  }
}

/**
 * The rivers and inner canals of the old city
 *
 * The medieval core was a river town: the Amstel divided it, and the
 * Oudezijds and Nieuwezijds Kolk were its harbour basins.  These
 * waterways give the historic centre its characteristic, irregular
 * grain and keep the dense core from reading as an empty plain.
 */
function riverPath(
  controls: { x: number; y: number }[],
  samples = 24,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < controls.length - 1; i++) {
    const a = controls[i];
    const b = controls[i + 1];
    const steps = i === controls.length - 2 ? samples : samples - 1;
    for (let k = 0; k <= steps; k++) {
      const t = k / samples;
      // a gentle bow, so the river never reads as a ruled line
      const bow = Math.sin(t * Math.PI) * 18;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      out.push({
        x: a.x + dx * t - (dy / l) * bow,
        y: a.y + dy * t + (dx / l) * bow,
      });
    }
  }
  return out;
}

function buildInnerWaterways(ctx: BuildContext): void {
  const rng = new Rng(80808);

  /* ---- the Binnen-Amstel, from the Nieuwezijds Kolk down to the IJ ----
   * The river ran east of the Dam, not across it: the square was paved
   * from end to end, and the water lay along its eastern side.
   */
  const binnen = riverPath(
    [
      { x: 92, y: 452 },
      { x: 138, y: 560 },
      { x: 208, y: 662 },
      { x: 288, y: 762 },
      { x: 340, y: 852 },
    ],
    18,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'river',
    pts: binnen,
    width: 34,
    district: 'oldcity',
    name: 'Binnen-Amstel',
  });
  for (const side of [1, -1] as const) {
    canalRow(ctx, offsetPolyline(binnen, 34 / 2 + 4), side, {
      district: 'oldcity',
      depth: 17,
      prestige: 0.3,
      minWidth: 5,
      maxWidth: 8,
      floorsMin: 3,
      floorsMax: 4,
      quay: 3,
      seed: 5100 + side,
    });
    ctx.roads.push({
      id: ctx.id++,
      pts: offsetPolyline(binnen, side * (34 / 2 + 1.5)),
      width: 3,
      kind: 'quay',
      district: 'oldcity',
    });
  }
  // bridges over the Binnen-Amstel
  for (let i = 1; i < 5; i++) {
    const t = i / 5;
    const idx = Math.floor(t * (binnen.length - 1));
    const p = binnen[idx];
    const n = binnen[Math.min(binnen.length - 1, idx + 1)];
    ctx.bridges.push({
      id: ctx.id++,
      x: p.x,
      y: p.y,
      rot: Math.atan2(n.y - p.y, n.x - p.x),
      span: 38,
      width: 5,
      kind: 'arch',
      district: 'oldcity',
    });
  }

  /* ---- the Amstel, leaving the city to the south-east ----
   * It begins at the southern shore of the harbour, where the Binnen-
   * Amstel opens into the IJ.
   */
  const amstel = riverPath(
    [
      { x: 340, y: 880 },
      { x: 470, y: 960 },
      { x: 660, y: 1140 },
      { x: 900, y: 1320 },
      { x: 1180, y: 1470 },
      { x: 1700, y: 1740 },
      { x: 2400, y: 2100 },
      { x: 3100, y: 2400 },
    ],
    16,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'river',
    pts: amstel,
    width: 56,
    district: 'harbour',
    name: 'Amstel',
    /* it flows out of the harbour, and lies over it */
    layer: 20,
  });
  for (const side of [1, -1] as const) {
    ctx.roads.push({
      id: ctx.id++,
      pts: offsetPolyline(amstel, side * (56 / 2 + 5)),
      width: 5,
      kind: 'quay',
      district: 'harbour',
    });
  }

  /* ---- the Oudezijds Kolk: a harbour basin by the Oude Kerk ---- */
  const oud = riverPath(
    [
      { x: -215, y: 400 },
      { x: -185, y: 460 },
      { x: -150, y: 515 },
    ],
    10,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'harbor',
    pts: oud,
    width: 26,
    district: 'oldcity',
    name: 'Oudezijds Kolk',
  });
  for (const side of [1, -1] as const) {
    canalRow(ctx, offsetPolyline(oud, 26 / 2 + 3.5), side, {
      district: 'oldcity',
      depth: 15,
      prestige: 0.36,
      minWidth: 4.6,
      maxWidth: 7,
      floorsMin: 3,
      floorsMax: 5,
      quay: 2.4,
      seed: 5300 + side,
    });
  }

  /* ---- the Nieuwezijds Kolk, east of the Oude Kerk ---- */
  const nieuw = riverPath(
    [
      { x: 60, y: 400 },
      { x: 95, y: 455 },
      { x: 135, y: 515 },
    ],
    10,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'harbor',
    pts: nieuw,
    width: 24,
    district: 'oldcity',
    name: 'Nieuwezijds Kolk',
  });
  for (const side of [1, -1] as const) {
    canalRow(ctx, offsetPolyline(nieuw, 24 / 2 + 3.5), side, {
      district: 'oldcity',
      depth: 15,
      prestige: 0.42,
      minWidth: 4.8,
      maxWidth: 7.4,
      floorsMin: 3,
      floorsMax: 5,
      quay: 2.4,
      seed: 5400 + side,
    });
  }

  /* ---- Reguliersgracht: the small inner crescent ---- */
  const reg = smoothPolyline(
    arcPoints(CORE.x, CORE.y, 205, Math.PI * 0.66, Math.PI * 1.18, 48),
    1,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'canal',
    pts: reg,
    width: 13,
    district: 'canal',
    name: 'Reguliersgracht',
  });
  for (const side of [1, -1] as const) {
    canalRow(ctx, offsetPolyline(reg, 13 / 2 + 9), side, {
      district: 'canal',
      depth: 15,
      prestige: 0.5,
      minWidth: 4.8,
      maxWidth: 7,
      floorsMin: 3,
      floorsMax: 4,
      quay: 2.6,
      seed: 5500 + side,
    });
  }

  // barge-men working the inner waterways
  for (let i = 0; i < 7; i++) {
    const path = rng.chance(0.6) ? binnen : oud;
    const idx = rng.int(1, path.length - 2);
    const p = path[idx];
    const n = path[idx + 1];
    ctx.figures.push({
      id: ctx.id++,
      x: p.x + rng.jitter(4),
      y: p.y + rng.jitter(4),
      rot: Math.atan2(n.y - p.y, n.x - p.x),
      h: 1.72,
      role: 'sailor',
      district: 'oldcity',
      phase: rng.range(0, 6.28),
      speed: 0.8,
      carry: 'none',
    });
  }
}

/**
 * The medieval core that fills the inside of the canal ring.
 *
 * Historically the oldest part of the city sat within the Singel and
 * was far denser than the ring itself; without it the horseshoe reads
 * as an empty crescent.
 */
function buildInnerCity(ctx: BuildContext): void {
  const rng = new Rng(31415);

  /* The medieval core was a close-packed mass of narrow houses around a
   * knot of lanes.  Nine lanes radiate from the centre towards the
   * Prinsengracht, each drifting as it climbs so that the plan never
   * reads as a wheel, and two broken arcs tie them together.
   */
  const lanes: { x: number; y: number }[][] = [];
  const RADIAL = 9;
  for (let k = 0; k < RADIAL; k++) {
    const a = (k / RADIAL) * Math.PI * 2 + 0.31;
    const pts: { x: number; y: number }[] = [];
    for (let t = 0; t <= 9; t++) {
      const f = t / 9;
      const r = 16 + f * 228;
      const ang = a + Math.sin(f * 2.4 + k * 1.7) * 0.17;
      pts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r * 0.94 });
    }
    lanes.push(pts);
  }
  for (const [r0, a0, a1] of [
    [104, 0.25, 3.35],
    [188, 3.0, 6.15],
  ] as const) {
    const pts: { x: number; y: number }[] = [];
    for (let t = 0; t <= 26; t++) {
      const a = a0 + (a1 - a0) * (t / 26);
      const r = r0 + Math.sin(a * 2.6) * 15;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.94 });
    }
    lanes.push(pts);
  }

  for (const lane of lanes) {
    ctx.roads.push({ id: ctx.id++, pts: lane, width: 5, kind: 'cobble', district: 'oldcity' });

    // Houses fronting the lane in terraces.  Each side gets its own
    // run, so the street is lined with walls of narrow plots broken by
    // alleys and yards.
    const line = resample(lane, 2.6);
    let i = 0;
    while (i < line.length - 1) {
      const p = line[i];
      const n = line[Math.min(line.length - 1, i + 1)];
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      const l = Math.hypot(dx, dy) || 1;
      const tx = dx / l;
      const ty = dy / l;
      const nx = -ty;
      const ny = tx;
      const count = rng.int(3, 7);
      const depth = rng.range(10, 15);
      for (const side of [1, -1] as const) {
        const snx = nx * side;
        const sny = ny * side;
        terraceRow(ctx, rng, {
          fx: p.x + snx * rng.range(3.8, 5.0),
          fy: p.y + sny * rng.range(3.8, 5.0),
          nx: snx,
          ny: sny,
          count,
          depth,
          minWidth: 4.4,
          maxWidth: 7.0,
          district: 'oldcity',
          prestige: 0.16,
          start: rng.range(-2, 2),
        });
      }
      // advance past the terrace and an alley
      const run = count * rng.range(5.0, 6.2);
      i += Math.max(1, Math.round((run + rng.range(4.5, 9)) / 2.6));
    }

    dressStreet(ctx, lane, new Rng(31000 + lane.length), 'oldcity', {
      treeChance: 0.06,
      people: 9,
      inset: 3.2,
    });
  }

  /* The blocks between the lanes are not empty: behind the street
   * fronts lie the back houses of the yards, workshops and small
   * holdings.  These are laid tangentially, so they read as the back
   * wall of each block rather than as a second frontage.
   */
  for (let k = 0; k < RADIAL; k++) {
    const a0 = (k / RADIAL) * Math.PI * 2 + 0.31;
    const a1 = ((k + 1) / RADIAL) * Math.PI * 2 + 0.31;
    const mid = (a0 + a1) / 2;
    for (let r = 46; r < 232; r += rng.range(19, 27)) {
      const rows = rng.int(1, 2);
      for (let row = 0; row < rows; row++) {
        const rr = r + row * rng.range(13, 17);
        const ang = mid + rng.jitter(0.16);
        const cx = Math.cos(ang) * rr;
        const cy = Math.sin(ang) * rr * 0.94;
        // the back wall runs tangent to the block
        const nx = Math.cos(ang);
        const ny = Math.sin(ang);
        terraceRow(ctx, rng, {
          fx: cx,
          fy: cy,
          nx,
          ny,
          count: rng.int(3, 6),
          depth: rng.range(9, 14),
          minWidth: 4.6,
          maxWidth: 7.2,
          district: 'oldcity',
          prestige: 0.13,
          start: rng.range(-14, -3),
        });
      }
    }
  }
}

/**
 * The ground that is kept clear of houses.
 *
 * The Dam was the open market of the Republic: a paved square wide
 * enough for the stalls to stand in rows, with the City Hall looking
 * down upon it and nothing else in the way.  The forecourt in front of
 * the hall is kept clear for the same reason — the building has to be
 * seen whole, from its pediment down to its steps.
 */
function reserveGrounds(ctx: BuildContext): void {
  const rect = (x0: number, y0: number, x1: number, y1: number): Footprint => ({
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    w: x1 - x0,
    d: y1 - y0,
    rot: 0,
  });
  // the Dam itself
  ctx.reserved.push(rect(-138, 297, 148, 434));
  // the forecourt of the City Hall
  ctx.reserved.push(rect(-52, 430, 72, 447));
}

function buildDamSquare(ctx: BuildContext): void {
  const rng = new Rng(777);
  const sq = [
    { x: -120, y: 300 },
    { x: 120, y: 300 },
    { x: 150, y: 430 },
    { x: -140, y: 430 },
  ];
  ctx.roads.push({ id: ctx.id++, pts: sq, width: 0, kind: 'cobble', district: 'dam' });

  // City Hall — the dominant landmark, completed 1665.  It stands on
  // the north side of the Dam with its pediment and sculpture facing
  // south, into the square.
  makeBuilding(ctx, {
    x: 10,
    y: 456,
    rot: 0,
    w: 96,
    d: 34,
    floors: 3,
    floorH: 5.0,
    type: 'townhall',
    district: 'dam',
    gable: 'classical',
    pitch: 0.62,
    pal: 6,
    seed: 12001,
    special: 'townhall',
    essential: true,
    chimney: false,
  });

  // Nieuwe Kerk on the south side of the square
  makeBuilding(ctx, {
    x: -30,
    y: 276,
    rot: Math.PI,
    w: 62,
    d: 42,
    floors: 3,
    floorH: 5.2,
    type: 'church',
    district: 'dam',
    gable: 'none',
    pitch: 0.8,
    pal: 6,
    seed: 12002,
    special: 'noorderkerk',
    essential: true,
  });

  // Waag (weighing house)
  makeBuilding(ctx, {
    x: -78,
    y: 330,
    rot: 0,
    w: 18,
    d: 14,
    floors: 2,
    floorH: 3.6,
    type: 'monument',
    district: 'dam',
    gable: 'classical',
    pal: 7,
    seed: 12003,
    essential: true,
  });

  // Surrounding merchant houses
  const rows: { x: number; y: number; rot: number; n: number; gap: number }[] = [
    { x: -186, y: 330, rot: Math.PI / 2, n: 3, gap: 0 },
    { x: 186, y: 330, rot: -Math.PI / 2, n: 3, gap: 0 },
  ];
  for (const row of rows) {
    for (let i = 0; i < row.n; i++) {
      const w = rng.range(9, 15);
      const off = (i - (row.n - 1) / 2) * (w + 1.2);
      makeBuilding(ctx, {
        x: row.x + Math.cos(row.rot) * off,
        y: row.y + Math.sin(row.rot) * off,
        rot: row.rot + Math.PI,
        w,
        d: rng.range(15, 22),
        floors: rng.int(3, 4),
        floorH: rng.range(3.1, 3.4),
        type: 'mansion',
        district: 'dam',
        prestige: 0.6,
        seed: 12100 + i * 13 + row.x,
      });
    }
  }

  // Square activity
  for (let i = 0; i < 58; i++) {
    ctx.figures.push({
      id: ctx.id++,
      x: rng.range(-125, 135),
      y: rng.range(310, 425),
      rot: rng.range(0, Math.PI * 2),
      h: rng.range(1.55, 1.86),
      role: rng.pick([
        'merchant',
        'merchant',
        'shopkeeper',
        'housewife',
        'traveller',
        'official',
        'child',
        'craftsman',
        'soldier',
        'clergyman',
      ]),
      phase: rng.range(0, Math.PI * 2),
      speed: rng.range(0.6, 1.3),
      district: 'dam',
      carry: rng.chance(0.3) ? rng.pick(['basket', 'crate', 'sack']) : 'none',
    });
  }

  /* The Dam was the great open-air market of the Republic: rows of
   * trestle stalls under striped awnings, set out along the square
   * and down the Damrak.  The cloth was the loudest thing in the city
   * and it is what makes the square read as a market at a distance.
   */
  const stallRows: { x: number; y: number; rot: number; n: number; gap: number }[] = [
    { x: -104, y: 322, rot: 0, n: 6, gap: 8.6 },
    { x: 104, y: 322, rot: 0, n: 6, gap: 8.6 },
    { x: -104, y: 356, rot: 0, n: 6, gap: 8.6 },
    { x: 104, y: 356, rot: 0, n: 6, gap: 8.6 },
    { x: -104, y: 396, rot: 0, n: 6, gap: 8.6 },
    { x: 104, y: 396, rot: 0, n: 6, gap: 8.6 },
    { x: -6, y: 306, rot: Math.PI / 2, n: 4, gap: 8.0 },
    { x: 178, y: 360, rot: Math.PI / 2, n: 3, gap: 8.0 },
  ];
  for (const row of stallRows) {
    // the rows were set out by the market masters, but each stall was
    // put up where it suited the seller, so the line is never quite even
    let off = -((row.n - 1) / 2) * row.gap + rng.range(-2.2, 2.2);
    for (let i = 0; i < row.n; i++) {
      const a = row.rot + rng.jitter(0.26);
      const r = rng.range(0, 2.4);
      ctx.stalls.push({
        id: ctx.id++,
        x: row.x + Math.cos(a) * (off + r) + rng.jitter(1.1),
        y: row.y + Math.sin(a) * (off + r) + rng.jitter(1.1),
        rot: row.rot + rng.jitter(0.34),
        w: rng.range(2.7, 3.9),
        d: rng.range(1.8, 2.6),
        hue: rng.int(0, 3),
        district: 'dam',
      });
      off += row.gap + rng.range(-2.6, 2.2);
    }
  }

  // market stalls in the Nieuwmarkt, east of the Oude Kerk
  for (let i = 0; i < 12; i++) {
    ctx.stalls.push({
      id: ctx.id++,
      x: rng.range(-190, 110),
      y: rng.range(545, 575),
      rot: rng.range(-0.2, 0.2),
      w: rng.range(1.9, 2.7),
      d: rng.range(1.2, 1.8),
      hue: rng.int(0, 3),
      district: 'oldcity',
    });
  }
  for (let i = 0; i < 4; i++) {
    ctx.vehicles.push({
      id: ctx.id++,
      kind: rng.chance(0.5) ? 'cart' : 'wagon',
      x: rng.range(-110, 120),
      y: rng.range(315, 420),
      rot: rng.range(0, Math.PI * 2),
      district: 'dam',
      phase: rng.range(0, 6),
      speed: rng.range(0.4, 0.8),
    });
  }
  for (let i = 0; i < 12; i++) {
    ctx.trees.push({
      id: ctx.id++,
      x: rng.range(-135, 140),
      y: rng.range(305, 428),
      r: rng.range(2.4, 3.6),
      h: rng.range(6, 9),
      kind: 'elm',
      district: 'dam',
      seed: rng.int(0, 999),
    });
  }

  ctx.landmarks.push({
    id: 'dam',
    title: 'Dam Square',
    location: 'Amsterdam · civic centre',
    description:
      'The civic heart of the Republic since 1342, where the weigh-house still governed the measure of bread and butter. In 1665 the square was dominated by the new City Hall, the most imposing building the Dutch Republic had yet raised.',
    details:
      'Paved in brick, animated by market traders, hired carters and civic officials passing between the burgomasters’ houses and the Nieuwe Kerk.',
    x: 0,
    y: 365,
    zoom: 1.5,
    district: 'dam',
    radius: 120,
  });
  ctx.landmarks.push({
    id: 'cityhall',
    title: 'City Hall on the Dam',
    location: 'Amsterdam · Jacob van Campen, 1655–1665',
    description:
      'Completed in the very year of this reconstruction. Jacob van Campen’s austere classicism replaced the medieval civic hall with a temple of commerce: rusticated stone base, colossal pilasters and a sculptural pediment.',
    details:
      'The building fronted the square with a monumental entrance and a symmetrical classical composition — deliberately unlike the later royal alterations.',
    x: 0,
    y: 452,
    zoom: 2.4,
    district: 'dam',
    radius: 60,
  });
}

function buildOldCity(ctx: BuildContext): void {
  const rng = new Rng(4242);
  // Irregular medieval street network around the Oude Kerk
  const streets: { x: number; y: number }[][] = [
    [
      { x: -230, y: 120 },
      { x: -150, y: 240 },
      { x: -138, y: 297 },
    ],
    [
      { x: 180, y: 90 },
      { x: 120, y: 210 },
      { x: 118, y: 297 },
    ],
    [
      { x: -300, y: 430 },
      { x: -140, y: 470 },
      { x: 60, y: 470 },
      { x: 200, y: 430 },
    ],
    [
      { x: -190, y: 560 },
      { x: -70, y: 540 },
      { x: 60, y: 560 },
      { x: 170, y: 600 },
    ],
    [
      { x: -260, y: 240 },
      { x: -320, y: 340 },
      { x: -330, y: 450 },
    ],
    [
      { x: 110, y: 560 },
      { x: 190, y: 598 },
      { x: 250, y: 622 },
    ],
  ];

  for (const s of streets) {
    ctx.roads.push({ id: ctx.id++, pts: s, width: 6.5, kind: 'cobble', district: 'oldcity' });
    // houses both sides, tighter and more varied than the canal ring
    for (const side of [1, -1] as const) {
      const line = resample(s, 2.6);
      let i = 0;
      while (i < line.length - 1) {
        const p = line[i];
        const n = line[Math.min(line.length - 1, i + 1)];
        const dx = n.x - p.x;
        const dy = n.y - p.y;
        const l = Math.hypot(dx, dy) || 1;
        const tx = dx / l;
        const ty = dy / l;
        const nx = -ty * side;
        const ny = tx * side;
        const count = rng.int(3, 6);
        const depth = rng.range(11, 17);
        terraceRow(ctx, rng, {
          fx: p.x + nx * rng.range(4.0, 5.2),
          fy: p.y + ny * rng.range(4.0, 5.2),
          nx,
          ny,
          count,
          depth,
          minWidth: 4.8,
          maxWidth: 8.0,
          district: 'oldcity',
          prestige: 0.24,
          start: rng.range(-2, 2),
        });
        const run = count * rng.range(5.4, 6.8);
        i += Math.max(1, Math.round((run + rng.range(4, 8)) / 2.6));
      }
    }
    dressStreet(ctx, s, new Rng(9000 + s.length), 'oldcity', {
      treeChance: 0.07,
      people: 14,
      inset: 3.2,
    });
  }

  // Oude Kerk — brick gothic, the oldest building in the city
  makeBuilding(ctx, {
    x: -70,
    y: 480,
    rot: 0,
    w: 44,
    d: 74,
    floors: 3,
    floorH: 5.4,
    type: 'church',
    district: 'oldcity',
    gable: 'none',
    pitch: 0.86,
    pal: 1,
    seed: 13001,
    special: 'oudeKerk',
    essential: true,
    chimney: false,
  });

  // Nieuwmarkt & Waag already at the Dam; add a modest market square
  ctx.roads.push({
    id: ctx.id++,
    pts: [
      { x: -210, y: 560 },
      { x: -30, y: 545 },
      { x: 140, y: 570 },
    ],
    width: 0,
    kind: 'cobble',
    district: 'oldcity',
  });

  // Narrow, leaning houses with wooden upper storeys
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(55, 230);
    const x = -70 + Math.cos(a) * r;
    const y = 430 + Math.sin(a) * r * 0.8;
    if (Math.hypot(x + 70, y - 480) < 70) continue;
    const w = rng.range(5, 9);
    makeBuilding(ctx, {
      x,
      y,
      rot: rng.range(0, Math.PI * 2),
      w,
      d: rng.range(9, 15),
      floors: rng.int(2, 4),
      floorH: rng.range(2.7, 3.2),
      type: 'canalHouse',
      district: 'oldcity',
      prestige: 0.12,
      pal: Math.floor(rng.next() * PALETTES.length),
    });
  }

  ctx.landmarks.push({
    id: 'oudekerk',
    title: 'Oude Kerk',
    location: 'Amsterdam · founded 1213',
    description:
      'The oldest church in the city, its brick gothic body raised on an earlier Romanesque hall. Its broad gabled west end and heavy buttressed nave dominated the medieval skyline before the canal ring was dug.',
    details:
      'Around it clustered the old craft streets, a dense and irregular quarter of narrow houses and workshops.',
    x: -70,
    y: 480,
    zoom: 2.6,
    district: 'oldcity',
    radius: 55,
  });
}

function buildChurches(ctx: BuildContext): void {
  const rng = new Rng(31337);

  // Westerkerk — completed 1631, its tower dominates the western city
  makeBuilding(ctx, {
    x: -430,
    y: 430,
    rot: 0,
    w: 40,
    d: 66,
    floors: 3,
    floorH: 5.2,
    type: 'church',
    district: 'churches',
    gable: 'none',
    pitch: 0.82,
    pal: 5,
    seed: 14001,
    special: 'westerkerk',
    essential: true,
    chimney: false,
  });

  // Zuiderkerk — early 17th-century, octagonal lantern tower
  makeBuilding(ctx, {
    x: 205,
    y: 455,
    rot: 0,
    w: 38,
    d: 60,
    floors: 3,
    floorH: 5.0,
    type: 'church',
    district: 'churches',
    gable: 'none',
    pitch: 0.8,
    pal: 2,
    seed: 14002,
    special: 'zuiderkerk',
    essential: true,
    chimney: false,
  });

  // Noorderkerk — geometric, sober, north of the Dam
  makeBuilding(ctx, {
    x: -250,
    y: 610,
    rot: 0,
    w: 36,
    d: 56,
    floors: 3,
    floorH: 4.9,
    type: 'church',
    district: 'churches',
    gable: 'none',
    pitch: 0.78,
    pal: 5,
    seed: 14003,
    special: 'noorderkerk',
    essential: true,
    chimney: false,
  });

  // Houses around the church squares
  for (const [cx, cy, count] of [
    [-430, 350, 10],
    [205, 380, 9],
    [-250, 560, 9],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(55, 105);
      const w = rng.range(5.5, 9);
      makeBuilding(ctx, {
        x: cx + Math.cos(a) * r,
        y: cy + Math.sin(a) * r,
        rot: a + Math.PI / 2,
        w,
        d: rng.range(12, 18),
        floors: rng.int(3, 4),
        floorH: rng.range(3.0, 3.4),
        type: 'canalHouse',
        district: 'churches',
        prestige: 0.4,
        pal: Math.floor(rng.next() * PALETTES.length),
      });
    }
  }

  ctx.landmarks.push({
    id: 'westerkerk',
    title: 'Westerkerk',
    location: 'Amsterdam · completed 1631',
    description:
      'The great Protestant church of the western city, built by the city’s architects in a restrained Renaissance manner after the Calvinist restructuring of 1578.',
    details:
      'Its tall masonry tower, with its distinctive crown and clock, stood as the western anchor of the skyline for three centuries.',
    x: -430,
    y: 430,
    zoom: 2.2,
    district: 'churches',
    radius: 55,
  });
  ctx.landmarks.push({
    id: 'zuiderkerk',
    title: 'Zuiderkerk',
    location: 'Amsterdam · consecrated 1614',
    description:
      'One of the first purpose-built Protestant churches of the Dutch Republic, founded to serve the recently established Zuiderlieden congregation.',
    details:
      'The octagonal lantern tower over its crossing gave the south-eastern quarter a landmark of its own.',
    x: 205,
    y: 455,
    zoom: 2.2,
    district: 'churches',
    radius: 50,
  });
  ctx.landmarks.push({
    id: 'noorderkerk',
    title: 'Noorderkerk',
    location: 'Amsterdam · consecrated 1620',
    description:
      'Designed for the Noorderlieden, the congregation of northern craftsmen and merchants, with a sober geometric plan unusual for the city.',
    details:
      'Its clear brick volumes and small-scale openings contrast with the exuberance of the canal gables.',
    x: -250,
    y: 610,
    zoom: 2.2,
    district: 'churches',
    radius: 50,
  });
}

function buildJordaan(ctx: BuildContext): void {
  const rng = new Rng(8080);
  const x0 = -800;
  const x1 = -330;
  const y0 = 50;
  const y1 = 580;
  const stepX = 47;
  const stepY = 53;

  /* The Jordaan was laid out on the marsh in the sixteenth century:
   * a grid of narrow lanes, small blocks and narrower houses, with a
   * canal running through the middle of it and a quay on either side.
   * It was the densest quarter in the city and the poorest, and it has
   * to read as a mass of small roofs rather than as open land.
   */
  const vs: number[] = [];
  for (let x = x0; x <= x1; x += stepX) vs.push(x);
  const hs: number[] = [];
  for (let y = y0; y <= y1; y += stepY) hs.push(y);

  /* Every third lane east to west is water rather than paving. */
  const canalLanes = new Set<number>();
  for (let i = 2; i < hs.length; i += 3) canalLanes.add(i);

  const LANE = 3.2;
  const QUAY = 7;

  for (let i = 0; i < hs.length; i++) {
    if (canalLanes.has(i)) continue;
    const pts: { x: number; y: number }[] = [];
    // the lane stops at the edge of the quarter: a road that runs on
    // into the fields ends in a blunt grey cap
    for (let x = x0 - 6; x <= x1 + 6; x += 30) {
      pts.push({ x: x + rng.jitter(1.4), y: hs[i] + rng.jitter(1.8) });
    }
    ctx.roads.push({ id: ctx.id++, pts, width: 6, kind: 'cobble', district: 'jordaan' });
  }
  for (const x of vs) {
    const pts: { x: number; y: number }[] = [];
    for (let y = y0 - 6; y <= y1 + 6; y += 30) {
      pts.push({ x: x + rng.jitter(1.5), y: y + rng.jitter(1.4) });
    }
    ctx.roads.push({ id: ctx.id++, pts, width: 6, kind: 'cobble', district: 'jordaan' });
  }

  // the small canals threading the district
  for (const i of canalLanes) {
    const pts: { x: number; y: number }[] = [];
    const y = hs[i];
    // the canal begins inside the quarter, not out in the fields: a
    // channel that runs out into open land ends in a blunt slab of
    // water with no quay and no reason
    for (let x = x0 + 6; x <= x1 + 20; x += 25) {
      pts.push({ x, y: y + Math.sin(x * 0.02) * 6 });
    }
    addWater(ctx, {
      id: ctx.id++,
      kind: 'canal',
      pts,
      width: 12,
      district: 'jordaan',
    });
  }

  /* Every lane that meets a canal carries a little humpback bridge.
   * The Jordaan was crossed by foot as much as by cart, and a street
   * that stops at the water is a street that has been interrupted.
   */
  for (const i of canalLanes) {
    const y = hs[i];
    for (const x of vs) {
      if (x < x0 - 10 || x > x1 + 20) continue;
      ctx.bridges.push({
        id: ctx.id++,
        x: x + rng.jitter(1.2),
        y: y + Math.sin(x * 0.02) * 6,
        rot: Math.PI / 2,
        span: 20,
        width: 4.2,
        kind: rng.chance(0.55) ? 'plank' : 'arch',
        district: 'jordaan',
      });
    }
  }

  /* The houses.  Each block is ringed on all four sides: a narrow
   * frontage, two or three storeys, a shop or a workshop at the front
   * and a small court behind.  The lane is the frontage; the depth
   * runs back into the block.
   */
  for (let i = 0; i < hs.length - 1; i++) {
    for (let j = 0; j < vs.length - 1; j++) {
      const north = hs[i];
      const south = hs[i + 1];
      const west = vs[j];
      const east = vs[j + 1];

      const northSet = canalLanes.has(i) ? QUAY : LANE;
      const southSet = canalLanes.has(i + 1) ? QUAY : LANE;

      /* north side of the block: the houses face the lane */
      if (!canalLanes.has(i)) {
        let x = west + northSet + 1;
        const limit = east - northSet - 1;
        while (x < limit - 5) {
          const w = rng.range(5.5, 9.5);
          const d = rng.range(9, 13);
          makeBuilding(ctx, {
            x: x + w / 2,
            y: north + northSet + 1 + d / 2,
            rot: 0,
            w,
            d,
            floors: rng.int(2, 4),
            floorH: rng.range(2.8, 3.2),
            type: 'canalHouse',
            district: 'jordaan',
            prestige: 0.16,
            pal: Math.floor(rng.next() * PALETTES.length),
          });
          x += w + rng.range(0.1, 0.7);
        }
      }

      /* south side */
      {
        let x = west + southSet + 1;
        const limit = east - southSet - 1;
        while (x < limit - 5) {
          const w = rng.range(5.5, 9.5);
          const d = rng.range(9, 13);
          makeBuilding(ctx, {
            x: x + w / 2,
            y: south - southSet - 1 - d / 2,
            rot: Math.PI,
            w,
            d,
            floors: rng.int(2, 4),
            floorH: rng.range(2.8, 3.2),
            type: 'canalHouse',
            district: 'jordaan',
            prestige: 0.14,
            pal: Math.floor(rng.next() * PALETTES.length),
          });
          x += w + rng.range(0.1, 0.7);
        }
      }

      /* west side */
      {
        let y = north + northSet + 1;
        const limit = south - southSet - 1;
        while (y < limit - 5) {
          const w = rng.range(5.5, 9);
          const d = rng.range(9, 13);
          makeBuilding(ctx, {
            x: west + northSet + 1 + d / 2,
            y: y + w / 2,
            rot: -Math.PI / 2,
            w,
            d,
            floors: rng.int(2, 4),
            floorH: rng.range(2.8, 3.2),
            type: 'canalHouse',
            district: 'jordaan',
            prestige: 0.15,
            pal: Math.floor(rng.next() * PALETTES.length),
          });
          y += w + rng.range(0.1, 0.7);
        }
      }

      /* east side */
      {
        let y = north + northSet + 1;
        const limit = south - southSet - 1;
        while (y < limit - 5) {
          const w = rng.range(5.5, 9);
          const d = rng.range(9, 13);
          makeBuilding(ctx, {
            x: east - northSet - 1 - d / 2,
            y: y + w / 2,
            rot: Math.PI / 2,
            w,
            d,
            floors: rng.int(2, 4),
            floorH: rng.range(2.8, 3.2),
            type: 'canalHouse',
            district: 'jordaan',
            prestige: 0.15,
            pal: Math.floor(rng.next() * PALETTES.length),
          });
          y += w + rng.range(0.1, 0.7);
        }
      }
    }
  }

  // Workshop yards, small trees and workers
  for (let i = 0; i < 40; i++) {
    ctx.trees.push({
      id: ctx.id++,
      x: rng.range(x0 - 30, x1 + 20),
      y: rng.range(y0 - 20, y1 + 20),
      r: rng.range(2, 3.6),
      h: rng.range(5, 9),
      kind: rng.chance(0.5) ? 'willow' : 'elm',
      district: 'jordaan',
      seed: rng.int(0, 999),
    });
  }
  for (let i = 0; i < 44; i++) {
    ctx.figures.push({
      id: ctx.id++,
      x: rng.range(x0, x1),
      y: rng.range(y0, y1),
      rot: rng.range(0, Math.PI * 2),
      h: rng.range(1.5, 1.8),
      role: rng.pick(['craftsman', 'craftsman', 'housewife', 'shopkeeper', 'child', 'traveller']),
      phase: rng.range(0, Math.PI * 2),
      speed: rng.range(0.6, 1.2),
      district: 'jordaan',
      carry: rng.chance(0.3) ? 'basket' : 'none',
    });
  }

  ctx.landmarks.push({
    id: 'jordaan',
    title: 'Jordaan',
    location: 'Amsterdam · west of the canal ring',
    description:
      'The quarter of printers, coopers, weavers and other trades, laid out in the sixteenth century on former marshland between the Prinsengracht and the outer ring.',
    details:
      'Modest houses, small courts, workshops and a weekly market — a working district rather than the showpiece of the Herengracht.',
    x: -530,
    y: 320,
    zoom: 1.15,
    district: 'jordaan',
    radius: 200,
  });
}

/**
 * The IJ, the broad sheet of water along the northern edge of the
 * city.  It is laid down before any building is placed, so the whole
 * waterfront respects the waterline.
 *
 * The IJ runs on out of the map at both ends.  A harbour that stops in
 * the middle of a field leaves a blunt rectangle of water lying on the
 * grass; the open water of the IJ went on north-west towards the
 * North Sea and east into the IJpolders.
 */
function buildHarbourWater(ctx: BuildContext): void {
  addWater(ctx, {
    id: ctx.id++,
    kind: 'harbor',
    pts: [
      { x: -3400, y: 792 },
      { x: -2500, y: 766 },
      { x: -1700, y: 738 },
      { x: -1200, y: 724 },
      { x: -900, y: 720 },
      { x: -400, y: 760 },
      { x: 150, y: 785 },
      { x: 700, y: 760 },
      { x: 1150, y: 720 },
      { x: 1500, y: 680 },
      { x: 2200, y: 654 },
      { x: 2900, y: 626 },
      { x: 3400, y: 602 },
    ],
    width: 190,
    district: 'harbour',
    name: 'Het IJ',
    /* the IJ lies over the mouths of the rivers that run into it */
    layer: 10,
  });
}

function buildHarbour(ctx: BuildContext): void {
  const rng = new Rng(9090);

  // Quays and docks along the southern bank
  const waterfront = [
    { x: -880, y: 618 },
    { x: -430, y: 655 },
    { x: 120, y: 680 },
    { x: 660, y: 655 },
    { x: 1120, y: 618 },
  ];
  ctx.roads.push({ id: ctx.id++, pts: waterfront, width: 12, kind: 'quay', district: 'harbour' });

  // Warehouses along the waterfront, tall and gabled toward the water
  const line = resample(waterfront, 4);
  let i = 0;
  while (i < line.length - 2) {
    const p = line[i];
    const n = line[i + 1];
    const dx = n.x - p.x;
    const dy = n.y - p.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    const isWarehouse = rng.chance(0.55);
    // the great warehouses were broad and tall; the shops between them
    // were narrow and low
    const w = isWarehouse ? rng.range(13, 25) : rng.range(6.5, 11);
    const d = isWarehouse ? rng.range(20, 32) : rng.range(12, 18);
    const floors = isWarehouse ? rng.int(3, 6) : rng.int(2, 4);
    // every so often a yard or passage breaks the quay frontage
    if (rng.chance(0.14)) {
      i += Math.max(1, Math.round(rng.range(4, 9) / 4));
      continue;
    }
    makeBuilding(ctx, {
      // the warehouses stand behind the quay, their gables to the water
      x: p.x - nx * (10 + d / 2),
      y: p.y - ny * (10 + d / 2),
      rot: Math.atan2(-nx, ny),
      w,
      d,
      floors,
      floorH: rng.range(3.4, 4.0),
      type: isWarehouse ? 'warehouse' : 'canalHouse',
      district: 'harbour',
      prestige: isWarehouse ? 0.4 : 0.45,
      pal: isWarehouse
        ? rng.chance(0.45)
          ? 7
          : rng.chance(0.5)
            ? 1
            : 4
        : Math.floor(rng.next() * PALETTES.length),
      frontFinish: isWarehouse ? 'brick' : rng.chance(0.35) ? 'plaster' : 'brick',
      hoistBeam: isWarehouse,
      seed: 15000 + i * 7,
    });
    i += Math.max(1, Math.round((w + rng.range(0.4, 1.6)) / 4));
  }

  // Docks jutting into the IJ with cranes
  for (let d = 0; d < 5; d++) {
    const t = 0.12 + d * 0.19;
    const idx = Math.floor(t * (line.length - 1));
    const p = line[idx];
    const n = line[Math.min(line.length - 1, idx + 1)];
    const dx = n.x - p.x;
    const dy = n.y - p.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    const dockLen = rng.range(70, 110);
    const dock = [
      { x: p.x + nx * 6, y: p.y + ny * 6 },
      { x: p.x + nx * (6 + dockLen), y: p.y + ny * (6 + dockLen) },
    ];
    ctx.roads.push({ id: ctx.id++, pts: dock, width: 9, kind: 'quay', district: 'harbour' });
    ctx.cranes.push({
      id: ctx.id++,
      x: p.x + nx * (18 + dockLen * 0.75),
      y: p.y + ny * (18 + dockLen * 0.75),
      rot: Math.atan2(nx, ny),
      h: rng.range(13, 19),
      district: 'harbour',
      phase: rng.range(0, 6),
    });
  }

  // Moored merchant shipping
  const shipKinds = ['flute', 'flute', 'galjoot', 'galjoot', 'bark', 'spits'] as const;
  for (let s = 0; s < 11; s++) {
    const t = 0.05 + rng.next() * 0.9;
    const idx = Math.floor(t * (line.length - 1));
    const p = line[idx];
    const n = line[Math.min(line.length - 1, idx + 1)];
    const dx = n.x - p.x;
    const dy = n.y - p.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    const off = rng.range(28, 68);
    ctx.ships.push({
      id: ctx.id++,
      x: p.x + nx * off,
      y: p.y + ny * off,
      rot: Math.atan2(dx, dy) + rng.jitter(0.16),
      length: rng.range(26, 52),
      beam: rng.range(6.5, 11),
      masts: rng.chance(0.5) ? 3 : 2,
      kind: rng.pick(shipKinds),
      district: 'harbour',
      sail: rng.next(),
      phase: rng.range(0, 6),
      speed: 0,
    });
  }

  // Dock workers and cargo
  for (let i = 0; i < 70; i++) {
    const idx = rng.int(0, line.length - 1);
    const p = line[idx];
    const n = line[Math.min(line.length - 1, idx + 1)];
    const dx = n.x - p.x;
    const dy = n.y - p.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    ctx.figures.push({
      id: ctx.id++,
      x: p.x + nx * rng.range(-4, 14),
      y: p.y + ny * rng.range(-4, 14),
      rot: rng.range(0, Math.PI * 2),
      h: rng.range(1.55, 1.85),
      role: rng.pick([
        'dockworker',
        'dockworker',
        'dockworker',
        'sailor',
        'captain',
        'carpenter',
        'merchant',
      ]),
      phase: rng.range(0, Math.PI * 2),
      speed: rng.range(0.5, 1.1),
      district: 'harbour',
      carry: rng.chance(0.55) ? rng.pick(['barrel', 'crate', 'sack']) : 'none',
    });
  }

  for (let i = 0; i < 8; i++) {
    ctx.vehicles.push({
      id: ctx.id++,
      kind: 'handcart',
      x: rng.range(-700, 900),
      y: rng.range(600, 700),
      rot: rng.range(0, Math.PI * 2),
      district: 'harbour',
      phase: rng.range(0, 6),
      speed: rng.range(0.3, 0.7),
    });
  }

  ctx.landmarks.push({
    id: 'harbour',
    title: 'The IJ Waterfront',
    location: 'Amsterdam · the harbour of a world trade',
    description:
      'By 1665 the IJ held the largest fleet in Europe. Dutch ocean-going ships took on cargo here for the Baltic, the Levant, the East Indies and the Americas.',
    details:
      'Warehouses, cranes, rope-walks, shipwrights’ yards and a constant traffic of gangs loading and unloading.',
    x: -100,
    y: 720,
    zoom: 0.95,
    district: 'harbour',
    radius: 260,
  });
}

function buildVocQuarter(ctx: BuildContext): void {
  const rng = new Rng(6060);
  // Oosterdok: an inland dock east of the old city
  const oosterdok = [
    { x: 430, y: 420 },
    { x: 690, y: 470 },
    { x: 850, y: 600 },
    { x: 885, y: 685 },
  ];
  addWater(ctx, {
    id: ctx.id++,
    kind: 'harbor',
    pts: oosterdok,
    width: 90,
    district: 'voc',
    name: 'Oosterdok',
  });

  /* The ground the quarter stands on.  Without it the East India House
   * stands on a lawn, and a company with a courtyard and a quay does
   * not stand on a lawn.
   */
  ctx.fields.push({
    id: ctx.id++,
    pts: [
      { x: 330, y: 470 },
      { x: 560, y: 432 },
      { x: 830, y: 500 },
      { x: 940, y: 660 },
      { x: 830, y: 760 },
      { x: 520, y: 700 },
      { x: 320, y: 600 },
    ],
    crop: 'urban',
    district: 'voc',
  });

  // the quay along the north bank of the dock
  const quay = offsetPolyline(oosterdok, 45 + 5);
  ctx.roads.push({ id: ctx.id++, pts: quay, width: 7, kind: 'quay', district: 'voc' });

  // the street that brings the company out of the old city
  ctx.roads.push({
    id: ctx.id++,
    pts: [
      { x: 250, y: 690 },
      { x: 380, y: 640 },
      { x: 500, y: 600 },
      { x: 560, y: 578 },
    ],
    width: 6,
    kind: 'street',
    district: 'voc',
  });
  ctx.roads.push({
    id: ctx.id++,
    pts: [
      { x: 430, y: 452 },
      { x: 470, y: 500 },
      { x: 505, y: 545 },
      { x: 530, y: 572 },
    ],
    width: 5,
    kind: 'street',
    district: 'voc',
  });

  // Oost-Indisch Huis — the VOC headquarters, a restrained classical
  // block with an internal courtyard.
  makeBuilding(ctx, {
    x: 560,
    y: 560,
    rot: -0.24,
    w: 74,
    d: 46,
    floors: 3,
    floorH: 4.6,
    type: 'monument',
    district: 'voc',
    gable: 'classical',
    pitch: 0.6,
    pal: 6,
    seed: 16001,
    special: 'voc',
    essential: true,
  });

  // Merchant offices and warehouses
  for (let i = 0; i < 18; i++) {
    const a = rng.range(-0.6, 1.1);
    const r = rng.range(70, 190);
    const w = rng.range(8, 15);
    makeBuilding(ctx, {
      x: 560 + Math.cos(a) * r,
      y: 560 + Math.sin(a) * r * 0.85,
      rot: rng.range(0, Math.PI * 2),
      w,
      d: rng.range(14, 22),
      floors: rng.int(3, 4),
      floorH: rng.range(3.3, 3.8),
      type: rng.chance(0.5) ? 'warehouse' : 'mansion',
      district: 'voc',
      prestige: 0.55,
      pal: Math.floor(rng.next() * PALETTES.length),
      hoistBeam: rng.chance(0.4),
    });
  }

  // Shipyard nearby
  for (let i = 0; i < 7; i++) {
    makeBuilding(ctx, {
      x: 780 + rng.range(-60, 60),
      y: 330 + rng.range(-50, 50),
      rot: rng.range(0, Math.PI * 2),
      w: rng.range(14, 26),
      d: rng.range(9, 16),
      floors: 1,
      floorH: 5.2,
      type: 'shed',
      district: 'voc',
      gable: 'sawtooth',
      pal: 7,
    });
  }

  ctx.landmarks.push({
    id: 'voc',
    title: 'Oost-Indisch Huis',
    location: 'Amsterdam · headquarters of the VOC',
    description:
      'The administrative heart of the Dutch East India Company, chartered in 1602. Governors of a company that governed a trading empire spanning the Cape, Ceylon, Java and the Spice Islands.',
    details:
      'Its accounting halls, council chambers and warehouses handled cargo, credit and coerced labour contracts alike — the machinery of colonial extraction.',
    x: 560,
    y: 560,
    zoom: 1.9,
    district: 'voc',
    radius: 70,
  });
}

/**
 * The ground the city stands on.
 *
 * Without this the built-up area floats in a green field, which reads
 * as a diorama dropped onto a lawn.  An irregular paved footprint, a
 * ring of trodden earth and a fringe of market gardens tie the
 * buildings to the land.
 */
function buildCityGround(ctx: BuildContext): void {
  const rng = new Rng(24680);

  // the paved core — an irregular blob following the canal ring
  const core: { x: number; y: number }[] = [];
  const n = 34;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r =
      640 +
      Math.sin(a * 3.1) * 46 +
      Math.cos(a * 5.7) * 34 +
      Math.sin(a * 1.3) * 58;
    core.push({ x: Math.cos(a) * r + rng.jitter(14), y: Math.sin(a) * r + rng.jitter(14) });
  }
  ctx.fields.push({ id: ctx.id++, pts: core, crop: 'urban', district: 'canal' });

  /* Inside the paved core the ground is not one surface.  Block by
   * block it is cobbles in the lanes, beaten earth in the yards, a
   * kitchen garden behind the houses, a scrap of lime and ash.  These
   * patches are laid in now so the streets read as the gaps between
   * them rather than as a single grey sheet.
   */
  for (let i = 0; i < 340; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(40, 620);
    const cx = Math.cos(a) * r;
    const cy = Math.sin(a) * r;
    const w = rng.range(14, 54);
    const h = rng.range(12, 44);
    const rot = rng.range(0, Math.PI);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const rect = [
      { x: -w / 2, y: -h / 2 },
      { x: w / 2, y: -h / 2 },
      { x: w / 2, y: h / 2 },
      { x: -w / 2, y: h / 2 },
    ].map((p) => ({ x: cx + p.x * c - p.y * s, y: cy + p.x * s + p.y * c }));
    const roll = rng.next();
    const crop =
      roll < 0.34 ? 'urban' : roll < 0.58 ? 'earth' : roll < 0.78 ? 'garden' : roll < 0.9 ? 'sand' : 'fallow';
    ctx.fields.push({ id: ctx.id++, pts: rect, crop, district: 'canal' });
  }

  // the trodden earth belt around the paved core
  const belt: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r =
      760 +
      Math.sin(a * 3.1) * 58 +
      Math.cos(a * 5.7) * 44 +
      Math.sin(a * 1.3) * 72;
    belt.push({ x: Math.cos(a) * r + rng.jitter(20), y: Math.sin(a) * r + rng.jitter(20) });
  }
  ctx.fields.push({ id: ctx.id++, pts: belt, crop: 'earth', district: 'canal' });

  // market gardens and allotments on the fringe
  for (let i = 0; i < 34; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(700, 950);
    const cx = Math.cos(a) * r;
    const cy = Math.sin(a) * r;
    const w = rng.range(45, 110);
    const h = rng.range(35, 85);
    const rot = rng.range(0, Math.PI);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const rect = [
      { x: -w / 2, y: -h / 2 },
      { x: w / 2, y: -h / 2 },
      { x: w / 2, y: h / 2 },
      { x: -w / 2, y: h / 2 },
    ].map((p) => ({ x: cx + p.x * c - p.y * s, y: cy + p.x * s + p.y * c }));
    ctx.fields.push({
      id: ctx.id++,
      pts: rect,
      crop: rng.chance(0.55) ? 'orchard' : 'fallow',
      district: 'canal',
      hedge: rng.chance(0.7),
    });
  }
}

function buildFortifications(ctx: BuildContext): void {
  // The southern and eastern city walls with their bastions
  const wallPts: { x: number; y: number }[] = [];
  for (let i = 0; i <= 22; i++) {
    const a = Math.PI * 0.34 + (i / 22) * Math.PI * 0.86;
    const r = 790 + Math.sin(i * 1.7) * 16;
    wallPts.push({ x: CORE.x + Math.cos(a) * r, y: CORE.y + Math.sin(a) * r });
  }
  ctx.roads.push({ id: ctx.id++, pts: wallPts, width: 9, kind: 'dike', district: 'fort' });
  for (let i = 1; i < wallPts.length - 1; i += 4) {
    const p = wallPts[i];
    const n = wallPts[i + 1];
    const a = Math.atan2(n.y - p.y, n.x - p.x);
    makeBuilding(ctx, {
      x: p.x,
      y: p.y,
      rot: a,
      w: 14,
      d: 14,
      floors: 2,
      floorH: 4.4,
      type: 'tower',
      district: 'fort',
      gable: 'none',
      pal: 3,
    });
  }
}

function buildBridges(ctx: BuildContext): void {
  const rng = new Rng(1212);
  for (const c of CANALS) {
    // Bridges stand where a lane meets the canal and at the intervals
    // between the lanes.  Placing them on the lane crossings keeps
    // the streets connected and keeps two bridges from crowding one
    // another.
    const angles: number[] = [];
    const inner = RADIALS.filter((a) => a >= c.a0 - 0.02 && a <= c.a1 + 0.02);
    if (inner.length) {
      const first = inner[0];
      const last = inner[inner.length - 1];
      // one before the first lane and one after the last
      if (first - c.a0 > 0.035) angles.push(first - (first - c.a0) / 2);
      for (let i = 0; i < inner.length; i++) {
        angles.push(inner[i]);
        if (i < inner.length - 1) {
          const gap = inner[i + 1] - inner[i];
          if (gap > 0.07) angles.push(inner[i] + gap / 2);
        }
      }
      if (c.a1 - last > 0.035) angles.push(last + (c.a1 - last) / 2);
    } else {
      const count = 8;
      for (let i = 0; i < count; i++) {
        angles.push(c.a0 + ((i + 0.5) / count) * (c.a1 - c.a0));
      }
    }

    for (const a of angles) {
      const r = c.radius;
      const x = CORE.x + Math.cos(a) * r;
      const y = CORE.y + Math.sin(a) * r;
      ctx.bridges.push({
        id: ctx.id++,
        x,
        y,
        // the bridge spans the canal, so its length runs along the
        // radius, not along the bank
        rot: a,
        span: c.width + 8,
        width: 5.5,
        kind: rng.chance(0.22) ? 'drawbridge' : 'arch',
        district: c.district,
      });
    }
  }

  // The Brouwersgracht spur takes a bridge of its own.
  {
    const a = (BROUWERSGRACHT.a0 + BROUWERSGRACHT.a1) / 2;
    ctx.bridges.push({
      id: ctx.id++,
      x: CORE.x + Math.cos(a) * BROUWERSGRACHT.radius,
      y: CORE.y + Math.sin(a) * BROUWERSGRACHT.radius,
      rot: a,
      span: BROUWERSGRACHT.width + 8,
      width: 5,
      kind: 'arch',
      district: 'canal',
    });
  }
  /* The Dam was paved from end to end: there is no water here to cross,
   * and a bridge standing in the middle of the market would be as odd
   * as a bridge in a paved square.  The crossings of the city are over
   * its canals, and those have been set already.
   */
}

/* ------------------------------------------------------------------ */

export const DISTRICTS: District[] = [
  {
    id: 'dam',
    name: 'Dam Square',
    subtitle: 'Civic centre',
    x: 0,
    y: 380,
    zoom: 1.7,
    radius: 320,
    phase: 2,
  },
  {
    id: 'canal',
    name: 'The Canal Ring',
    subtitle: 'Prinsengracht · Keizersgracht · Herengracht',
    x: -60,
    y: 60,
    zoom: 0.75,
    radius: 780,
    phase: 3,
  },
  {
    id: 'harbour',
    name: 'The IJ Waterfront',
    subtitle: 'Harbour & warehouses',
    x: -100,
    y: 700,
    zoom: 0.85,
    radius: 900,
    phase: 4,
  },
  {
    id: 'voc',
    name: 'VOC Quarter',
    subtitle: 'Oosterdok & the East India House',
    x: 580,
    y: 520,
    zoom: 1.25,
    radius: 340,
    phase: 4,
  },
  {
    id: 'oldcity',
    name: 'The Old City',
    subtitle: 'Oude Kerk & medieval quarters',
    x: -80,
    y: 420,
    zoom: 1.3,
    radius: 330,
    phase: 1,
  },
  {
    id: 'jordaan',
    name: 'Jordaan',
    subtitle: 'Artisans & working households',
    x: -660,
    y: 380,
    zoom: 1.35,
    radius: 280,
    phase: 2,
  },
  {
    id: 'churches',
    name: 'Churches',
    subtitle: 'Wester · Zuider · Noorderkerk',
    x: -150,
    y: 500,
    zoom: 1.6,
    radius: 620,
    phase: 2,
  },
  {
    id: 'zaan',
    name: 'The Zaan',
    subtitle: 'Windmills, sawmills & shipyards',
    x: -1130,
    y: 1290,
    zoom: 1.3,
    radius: 700,
    phase: 5,
  },
  {
    id: 'polders',
    name: 'Dutch Polders',
    subtitle: 'Dikes, drainage & farmland',
    x: 900,
    y: -400,
    zoom: 0.42,
    radius: 1800,
    phase: 6,
  },
  {
    id: 'haarlem',
    name: 'Haarlem',
    subtitle: 'A town of the duchy',
    x: -2450,
    y: -700,
    zoom: 0.95,
    radius: 420,
    phase: 6,
  },
];

/**
 * The far bank of the IJ
 *
 * North of the water lay Buiksloterham and the villages of the Noord
 * side: windmills, shipyards, cottages and dike roads.  Without them
 * the IJ reads as an empty sea rather than a river with a shore.
 */
function buildNorthShore(ctx: BuildContext): void {
  const rng = new Rng(61616);

  // the dike road along the northern bank
  const shore = [
    { x: -1000, y: 880 },
    { x: -500, y: 920 },
    { x: 60, y: 940 },
    { x: 620, y: 900 },
    { x: 1120, y: 840 },
    { x: 1560, y: 790 },
  ];
  ctx.roads.push({ id: ctx.id++, pts: shore, width: 7, kind: 'dike', district: 'harbour' });

  // the ground behind the dike: yards, gardens and grazing
  ctx.fields.push({
    id: ctx.id++,
    pts: [
      { x: -1040, y: 900 },
      { x: 1500, y: 810 },
      { x: 1620, y: 1080 },
      { x: -1100, y: 1240 },
    ],
    crop: 'orchard',
    district: 'harbour',
    hedge: true,
  });

  // a drainage channel behind the dike
  const drain = smoothPolyline(
    [
      { x: -3400, y: 820 },
      { x: -900, y: 1000 },
      { x: -300, y: 1060 },
      { x: 340, y: 1060 },
      { x: 900, y: 990 },
      { x: 1400, y: 920 },
      { x: 3400, y: 640 },
    ],
    2,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'ditch',
    pts: drain,
    width: 9,
    district: 'harbour',
  });

  // corn mills and a few shipyards on the far bank
  const millSpots: { x: number; y: number }[] = [
    { x: -760, y: 960 },
    { x: -380, y: 1000 },
    { x: 120, y: 1010 },
    { x: 560, y: 990 },
    { x: 980, y: 940 },
    { x: 1320, y: 890 },
  ];
  for (let i = 0; i < millSpots.length; i++) {
    const m = millSpots[i];
    const kind = i % 3 === 2 ? 'sawmill' : 'grain';
    ctx.mills.push({
      id: ctx.id++,
      x: m.x,
      y: m.y,
      rot: rng.range(0, Math.PI * 2),
      kind,
      bladeCount: 4,
      radius: kind === 'sawmill' ? 6.2 : 7.4,
      h: kind === 'sawmill' ? 18 : 26,
      district: 'harbour',
      phase: rng.range(0, Math.PI * 2),
      speed: kind === 'sawmill' ? 0.44 : 0.32,
    });
    // the miller's cottage and barn
    for (let k = 0; k < 3; k++) {
      const a = rng.range(0, Math.PI * 2);
      const hx = m.x + Math.cos(a) * rng.range(16, 26);
      const hy = m.y + Math.sin(a) * rng.range(16, 26);
      ctx.buildings.push({
        id: ctx.id++,
        type: k === 0 ? 'millHouse' : 'farmhouse',
        x: hx,
        y: hy,
        w: rng.range(8, 14),
        d: rng.range(7, 12),
        rot: rng.range(0, Math.PI * 2),
        eaveH: rng.range(5.6, 7.6),
        floors: rng.int(1, 2),
        floorH: 3.2,
        bays: 3,
        gable: rng.chance(0.55) ? 'stepped' : 'spout',
        gableH: 2,
        roof: 'gable',
        ridgeAxis: 'x',
        pitch: 0.72,
        overhang: 0.4,
        mat: PALETTES[rng.int(0, PALETTES.length - 1)].set,
        seed: rng.int(0, 0xffff),
        district: 'harbour',
        chimney: true,
        depth: (hx - hy) * 0.4082,
        radius: 18,
      });
    }
  }

  /* The far bank was not a continuous wall of houses but a scatter of
   * small settlements: a hamlet of fishermen's cottages, a farm with
   * its barn, a yard of boat sheds, and long stretches of open bank
   * between them.  The gaps matter as much as the buildings.
   */
  const hamlets: { x: number; y: number }[] = [
    { x: -880, y: 905 },
    { x: -520, y: 940 },
    { x: -130, y: 960 },
    { x: 330, y: 940 },
    { x: 720, y: 905 },
    { x: 1120, y: 855 },
    { x: 1430, y: 815 },
  ];
  for (const h of hamlets) {
    const count = rng.int(4, 9);
    const spread = rng.range(26, 58);
    for (let k = 0; k < count; k++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next()) * spread;
      const hx = h.x + Math.cos(a) * r;
      const hy = h.y + Math.sin(a) * r * 0.7;
      // the cottages face the water
      const facing = Math.atan2(-(hy - 740), hx - h.x) + rng.jitter(0.4);
      const big = rng.chance(0.2);
      makeBuilding(ctx, {
        x: hx,
        y: hy,
        rot: facing,
        w: big ? rng.range(10, 15) : rng.range(5.5, 9.5),
        d: big ? rng.range(8, 13) : rng.range(7, 12),
        floors: rng.int(1, big ? 3 : 2),
        floorH: rng.range(2.9, 3.3),
        type: rng.chance(0.3) ? 'shed' : 'canalHouse',
        district: 'harbour',
        prestige: 0.16,
        pal: Math.floor(rng.next() * PALETTES.length),
        gable: rng.chance(0.5) ? 'stepped' : rng.chance(0.5) ? 'spout' : 'neck',
        ridgeAxis: 'y',
      });
    }
    // a few trees around the settlement
    for (let k = 0; k < 5; k++) {
      const a = rng.range(0, Math.PI * 2);
      const r = spread + rng.range(4, 26);
      ctx.trees.push({
        id: ctx.id++,
        x: h.x + Math.cos(a) * r,
        y: h.y + Math.sin(a) * r * 0.7,
        r: rng.range(2.4, 4.6),
        h: rng.range(6.5, 13),
        kind: rng.chance(0.5) ? 'willow' : rng.chance(0.5) ? 'poplar' : 'oak',
        district: 'harbour',
        seed: rng.int(0, 999),
      });
    }
  }

  // isolated farms and boathouses along the shore road
  const line = resample(shore, 11);
  for (let i = 1; i < line.length - 2; i++) {
    if (!rng.chance(0.22)) continue;
    const p = line[i];
    const n = line[i + 1];
    const ang = Math.atan2(n.y - p.y, n.x - p.x);
    const off = rng.range(16, 52) * (rng.chance(0.55) ? 1 : -1);
    const hx = p.x + Math.cos(ang + Math.PI / 2) * off;
    const hy = p.y + Math.sin(ang + Math.PI / 2) * off;
    makeBuilding(ctx, {
      x: hx,
      y: hy,
      rot: ang + Math.PI / 2 + rng.jitter(0.3),
      w: rng.range(5, 11),
      d: rng.range(7, 14),
      floors: rng.int(1, 2),
      floorH: rng.range(2.9, 3.2),
      type: rng.chance(0.4) ? 'shed' : 'farmhouse',
      district: 'harbour',
      prestige: 0.12,
      pal: Math.floor(rng.next() * PALETTES.length),
      gable: rng.chance(0.5) ? 'stepped' : 'spout',
      ridgeAxis: 'x',
    });
  }

  // barges and rowing boats at anchor
  for (let i = 0; i < 12; i++) {
    const t = rng.next();
    const idx = Math.floor(t * (shore.length - 1));
    const p = shore[idx];
    ctx.ships.push({
      id: ctx.id++,
      x: p.x + rng.jitter(30),
      y: p.y - rng.range(50, 110),
      rot: rng.range(-0.4, 0.4),
      length: rng.range(14, 30),
      beam: rng.range(4, 8),
      masts: rng.chance(0.4) ? 2 : 1,
      kind: rng.chance(0.4) ? 'bark' : rng.chance(0.5) ? 'galjoot' : 'spits',
      district: 'harbour',
      phase: rng.range(0, 6.28),
      sail: rng.chance(0.45) ? 1 : 0,
    });
  }

  // trees and hedges
  for (let i = 0; i < 46; i++) {
    const x = rng.range(-1100, 1600);
    const y = rng.range(930, 1220);
    ctx.trees.push({
      id: ctx.id++,
      x,
      y,
      r: rng.range(2.6, 5),
      h: rng.range(7, 14),
      kind: rng.chance(0.5) ? 'willow' : rng.chance(0.5) ? 'poplar' : 'oak',
      district: 'harbour',
      seed: rng.int(0, 999),
    });
  }
}

export function buildCity(ctx: BuildContext): void {
  buildCityGround(ctx);
  // The open ground of the Dam is claimed before a single house is
  // built, so that the medieval quarter does not grow across it.
  reserveGrounds(ctx);
  // All the water is laid down first so that every district can keep
  // its footprints out of the canals, basins and harbours.  The IJ
  // comes before the inner waterways, because the houses along the
  // Binnen-Amstel would otherwise be built in the harbour.
  buildCanalRingWater(ctx);
  buildHarbourWater(ctx);
  buildInnerWaterways(ctx);
  // …and only then the city itself
  buildOldCity(ctx);
  buildInnerCity(ctx);
  buildDamSquare(ctx);
  buildCanalRing(ctx);
  buildChurches(ctx);
  buildJordaan(ctx);
  buildHarbour(ctx);
  buildNorthShore(ctx);
  buildVocQuarter(ctx);
  buildFortifications(ctx);
  buildBridges(ctx);
}
