import { Rng } from '../core/math';
import { offsetPolyline, resample, smoothPolyline } from './layout';
import { PALETTES } from './materials';
import { WORLD_BOUNDS } from './constants';
import type {
  Bridge,
  Building,
  BuildingType,
  Field,
  Figure,
  Landmark,
  RoadPath,
  Ship,
  Stall,
  Tree,
  Vehicle,
  Waterway,
  Windmill,
} from './types';
import { WaterIndex } from './water';
import { Occupancy } from './occupancy';

interface Ctx {
  buildings: Building[];
  waterways: Waterway[];
  roads: RoadPath[];
  stalls: Stall[];
  fields: Field[];
  trees: Tree[];
  figures: Figure[];
  vehicles: Vehicle[];
  ships: Ship[];
  mills: Windmill[];
  bridges: Bridge[];
  landmarks: Landmark[];
  waterIndex: WaterIndex;
  occupancy: Occupancy;
  id: number;
}

/** Register a waterway in both the world list and the keep-out index. */
function addWater(ctx: Ctx, w: Waterway): void {
  ctx.waterways.push(w);
  ctx.waterIndex.add(w);
}

/**
 * Place a building, unless it would stand in open water or cut through
 * a building already standing.
 */
function placeBuilding(ctx: Ctx, b: Building): void {
  if (ctx.waterIndex.footprintHits(b.x, b.y, b.w, b.d, b.rot)) return;
  if (!ctx.occupancy.fits({ x: b.x, y: b.y, w: b.w, d: b.d, rot: b.rot })) return;
  ctx.buildings.push(b);
  ctx.occupancy.add({ x: b.x, y: b.y, w: b.w, d: b.d, rot: b.rot });
}

/* ------------------------------------------------------------------ *
 * Windmill construction
 *
 * Dutch mills are built on a tapering octagonal or polygonal body with
 * a thatched cap; the sails are lattice frames carrying cloth.  Each
 * mill type has its own proportions and working mechanism.
 * ------------------------------------------------------------------ */

function makeMill(
  ctx: Ctx,
  x: number,
  y: number,
  kind: Windmill['kind'],
  rot: number,
  scale: number,
  district: string,
  seed: number,
): Windmill | null {
  const rng = new Rng(seed);
  /* No mill may stand in open water: the mouth of the Zaan lies in the
   * harbour, and the mills begin where the river leaves it.
   */
  if (ctx.waterIndex.hits(x, y, 6)) return null;
  const base: Windmill['kind'] = kind;
  const spec: Record<
    Windmill['kind'],
    { h: number; r: number; blades: number; speed: number; cap: 'dome' | 'flat' }
  > = {
    smock: { h: 16, r: 4.6, blades: 4, speed: 0.42, cap: 'dome' },
    tower: { h: 24, r: 5.4, blades: 4, speed: 0.32, cap: 'dome' },
    polder: { h: 13, r: 3.4, blades: 4, speed: 0.5, cap: 'flat' },
    sawmill: { h: 12, r: 4.0, blades: 4, speed: 0.46, cap: 'flat' },
    oil: { h: 17, r: 4.4, blades: 4, speed: 0.38, cap: 'dome' },
    grain: { h: 20, r: 5.0, blades: 4, speed: 0.34, cap: 'dome' },
  };
  const s = spec[base];
  const mill: Windmill = {
    id: ctx.id++,
    x,
    y,
    rot,
    kind: base,
    bladeCount: s.blades,
    radius: s.r * scale * (rng.range(0.92, 1.08)),
    h: s.h * scale * (rng.range(0.92, 1.08)),
    district,
    phase: rng.range(0, Math.PI * 2),
    speed: s.speed * rng.range(0.9, 1.1),
  };
  ctx.mills.push(mill);
  return mill;
}

/** A working mill needs its miller's house and outbuildings. */
function millOutbuildings(
  ctx: Ctx,
  x: number,
  y: number,
  rot: number,
  district: string,
  seed: number,
): void {
  const rng = new Rng(seed);
  const ox = Math.cos(rot + Math.PI / 2) * 14;
  const oy = Math.sin(rot + Math.PI / 2) * 14;
  placeBuilding(ctx, {
    id: ctx.id++,
    type: 'millHouse' as BuildingType,
    x: x + ox + rng.jitter(2),
    y: y + oy + rng.jitter(2),
    w: rng.range(9, 14),
    d: rng.range(7, 11),
    rot: rot + rng.jitter(0.2),
    eaveH: 7.4,
    floors: 2,
    floorH: 3.7,
    bays: 3,
    gable: 'stepped',
    gableH: 2.4,
    roof: 'gable',
    ridgeAxis: 'x',
    pitch: 0.72,
    overhang: 0.4,
    mat: PALETTES[rng.int(0, PALETTES.length - 1)].set,
    seed: rng.int(0, 0xffff),
    district,
    chimney: true,
    depth: (x + ox - (y + oy)) * 0.4082,
    radius: 16,
  });
}

/* ------------------------------------------------------------------ *
 * The Zaan industrial region
 * ------------------------------------------------------------------ */

export function buildZaan(ctx: Ctx): void {
  const rng = new Rng(2468);

  // The Zaan river meandering north-west of the IJ.  It runs on out of
  // the map to the north, as the Zaan did towards the North Sea.
  const zaanPts = smoothPolyline(
    [
      { x: -780, y: 720 },
      { x: -880, y: 900 },
      { x: -1010, y: 1080 },
      { x: -1080, y: 1280 },
      { x: -1160, y: 1460 },
      { x: -1290, y: 1620 },
      { x: -1480, y: 1740 },
      { x: -1980, y: 2080 },
      { x: -2420, y: 2400 },
    ],
    2,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'river',
    pts: zaanPts,
    width: 46,
    district: 'zaan',
    name: 'De Zaan',
  });

  // A subsidiary canal through the industrial strip
  const sideCanal = smoothPolyline(
    [
      { x: -1180, y: 1180 },
      { x: -1330, y: 1300 },
      { x: -1420, y: 1470 },
      { x: -1460, y: 1650 },
      { x: -1560, y: 1960 },
    ],
    2,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'river',
    pts: sideCanal,
    width: 24,
    district: 'zaan',
  });

  // Mills cluster along both banks of the Zaan
  const millLine = resample(zaanPts, 46);
  const kinds: Windmill['kind'][] = ['sawmill', 'sawmill', 'oil', 'grain', 'sawmill', 'oil'];
  let k = 0;
  for (let i = 1; i < millLine.length - 2; i += 1) {
    const p = millLine[i];
    const n = millLine[i + 1];
    const ang = Math.atan2(n.y - p.y, n.x - p.x);
    for (const side of [1, -1] as const) {
      const off = 38 + rng.range(0, 26);
      const mx = p.x + Math.cos(ang + Math.PI / 2) * off * side;
      const my = p.y + Math.sin(ang + Math.PI / 2) * off * side;
      const kind = kinds[k % kinds.length];
      // industrial mills on the Zaan were imposing structures
      const mill = makeMill(
        ctx,
        mx,
        my,
        kind,
        rng.range(0, Math.PI * 2),
        rng.range(1.25, 1.6),
        'zaan',
        9000 + k * 31,
      );
      if (!mill) continue;
      millOutbuildings(ctx, mx, my, ang + Math.PI / 2, 'zaan', 9500 + k * 17);
      k++;
    }
  }

  // Timber yards: long open sheds and stacks
  for (let i = 0; i < 16; i++) {
    const t = rng.next();
    const idx = Math.floor(t * (millLine.length - 1));
    const p = millLine[idx];
    const n = millLine[Math.min(millLine.length - 1, idx + 1)];
    const ang = Math.atan2(n.y - p.y, n.x - p.x);
    const off = rng.range(58, 105) * (rng.chance(0.5) ? 1 : -1);
    const bx = p.x + Math.cos(ang + Math.PI / 2) * off;
    const by = p.y + Math.sin(ang + Math.PI / 2) * off;
    placeBuilding(ctx, {
      id: ctx.id++,
      type: 'shed',
      x: bx,
      y: by,
      w: rng.range(18, 38),
      d: rng.range(10, 17),
      rot: ang + rng.jitter(0.3),
      eaveH: rng.range(6.5, 9),
      floors: 1,
      floorH: 7,
      bays: 5,
      gable: 'sawtooth',
      gableH: 1.6,
      roof: 'shed',
      ridgeAxis: 'x',
      pitch: 0.42,
      overhang: 0.3,
      mat: PALETTES[7].set,
      seed: rng.int(0, 0xffff),
      district: 'zaan',
      chimney: false,
      depth: (bx - by) * 0.4082,
      radius: 26,
    });
  }

  /* Shipyards.  The Zaan was the shipbuilding heart of the Republic:
   * slipways cut into the bank, half-planked hulls on the stocks, and
   * sheds full of timber.
   */
  for (let y = 0; y < 7; y++) {
    const t = 0.18 + y * 0.115;
    const idx = Math.floor(t * (millLine.length - 1));
    const p = millLine[idx];
    const n = millLine[Math.min(millLine.length - 1, idx + 1)];
    const ang = Math.atan2(n.y - p.y, n.x - p.x);
    const side = y % 2 === 0 ? 1 : -1;
    const nx = Math.cos(ang + Math.PI / 2) * side;
    const ny = Math.sin(ang + Math.PI / 2) * side;
    const yardX = p.x + nx * rng.range(72, 110);
    const yardY = p.y + ny * rng.range(72, 110);

    // the slipway running down to the water
    ctx.roads.push({
      id: ctx.id++,
      pts: [
        { x: p.x + nx * 24, y: p.y + ny * 24 },
        { x: yardX, y: yardY },
      ],
      width: 9,
      kind: 'quay',
      district: 'zaan',
    });

    // the shipyard shed
    placeBuilding(ctx, {
      id: ctx.id++,
      type: 'shed',
      x: yardX + nx * rng.range(16, 26),
      y: yardY + ny * rng.range(16, 26),
      w: rng.range(22, 40),
      d: rng.range(13, 20),
      rot: ang + Math.PI / 2 + rng.jitter(0.2),
      eaveH: rng.range(7.5, 10),
      floors: 1,
      floorH: 8,
      bays: 6,
      gable: 'sawtooth',
      gableH: 1.8,
      roof: 'shed',
      ridgeAxis: 'x',
      pitch: 0.4,
      overhang: 0.3,
      mat: PALETTES[rng.chance(0.5) ? 7 : 1].set,
      seed: rng.int(0, 0xffff),
      district: 'zaan',
      chimney: false,
      depth: (yardX - yardY) * 0.4082,
      radius: 28,
    });

    // a hull on the stocks, still in its frames
    ctx.ships.push({
      id: ctx.id++,
      x: p.x + nx * 40,
      y: p.y + ny * 40,
      rot: ang,
      length: rng.range(18, 34),
      beam: rng.range(5, 9),
      masts: 0,
      kind: rng.chance(0.5) ? 'bark' : 'spits',
      district: 'zaan',
      phase: rng.range(0, 6.28),
      sail: 0,
    });

    // timber stacks along the yard
    for (let k = 0; k < 3; k++) {
      const a = ang + rng.jitter(0.5);
      const r = rng.range(10, 34);
      placeBuilding(ctx, {
        id: ctx.id++,
        type: 'shed',
        x: yardX + Math.cos(a) * r + rng.jitter(4),
        y: yardY + Math.sin(a) * r + rng.jitter(4),
        w: rng.range(10, 22),
        d: rng.range(4, 8),
        rot: a,
        eaveH: rng.range(2.6, 4.2),
        floors: 1,
        floorH: 3,
        bays: 3,
        gable: 'sawtooth',
        gableH: 0.8,
        roof: 'shed',
        ridgeAxis: 'x',
        pitch: 0.3,
        overhang: 0.2,
        mat: PALETTES[7].set,
        seed: rng.int(0, 0xffff),
        district: 'zaan',
        chimney: false,
        depth: (yardX - yardY) * 0.4082,
        radius: 14,
      });
    }
  }

  /* The land behind the mills.
   *
   * Along the Zaan the ground was a lace of narrow strips of peat and
   * meadow, each divided from the next by a ditch and planted with
   * willows; the mills themselves stood on the slightly higher ground
   * of the "werven".  Without them the industrial strip stands in a
   * bare green field, which is the one thing the Zaan never looked like.
   */
  {
    const r2 = new Rng(31337);
    const stripCrops: Field['crop'][] = ['reed', 'hay', 'pasture', 'fallow', 'clover'];
    for (let i = 0; i < 300; i++) {
      const t = r2.next();
      const idx = Math.floor(t * (millLine.length - 1));
      const p = millLine[idx];
      const n = millLine[Math.min(millLine.length - 1, idx + 1)];
      const ang = Math.atan2(n.y - p.y, n.x - p.x);
      const side = r2.chance(0.5) ? 1 : -1;
      const off = r2.range(90, 430) * side;
      const x = p.x + Math.cos(ang + Math.PI / 2) * off + r2.jitter(26);
      const y = p.y + Math.sin(ang + Math.PI / 2) * off + r2.jitter(26);
      if (ctx.waterIndex.hits(x, y, 34)) continue;
      // the strips run across the slope, from the water outwards
      const rot = ang + Math.PI / 2 + r2.jitter(0.16);
      const w = r2.range(52, 132);
      const h = r2.range(26, 74);
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const corners = [
        { x: -w / 2, y: -h / 2 },
        { x: w / 2, y: -h / 2 },
        { x: w / 2, y: h / 2 },
        { x: -w / 2, y: h / 2 },
      ].map((q) => ({ x: x + q.x * c - q.y * s, y: y + q.x * s + q.y * c }));
      ctx.fields.push({
        id: ctx.id++,
        pts: corners,
        crop: r2.pick(stripCrops),
        district: 'zaan',
        hedge: r2.chance(0.62),
      });
      // a line of willows along the ditch that divides the strips
      if (r2.chance(0.5)) {
        const count = r2.int(2, 4);
        for (let k = 0; k < count; k++) {
          const u = (k + 0.5) / count - 0.5;
          ctx.trees.push({
            id: ctx.id++,
            x: x + Math.cos(rot) * u * w - Math.sin(rot) * (h / 2 + 4) + r2.jitter(3),
            y: y + Math.sin(rot) * u * w + Math.cos(rot) * (h / 2 + 4) + r2.jitter(3),
            r: r2.range(2.2, 3.6),
            h: r2.range(7, 12),
            kind: 'willow',
            district: 'zaan',
            seed: r2.int(0, 9999),
          });
        }
      }
    }
  }

  // Small settlement streets and houses
  const settlement = [
    { x: -1240, y: 1180 },
    { x: -1180, y: 1300 },
    { x: -1100, y: 1420 },
    { x: -1040, y: 1550 },
  ];
  ctx.roads.push({ id: ctx.id++, pts: settlement, width: 7, kind: 'street', district: 'zaan' });
  for (let i = 0; i < 78; i++) {
    const t = rng.next();
    const idx = Math.floor(t * (settlement.length - 1));
    const p = settlement[idx];
    const n = settlement[Math.min(settlement.length - 1, idx + 1)];
    const ang = Math.atan2(n.y - p.y, n.x - p.x);
    const off = rng.range(-46, 46);
    const hx = p.x + Math.cos(ang + Math.PI / 2) * off;
    const hy = p.y + Math.sin(ang + Math.PI / 2) * off;
    const w = rng.range(5.5, 9);
    placeBuilding(ctx, {
      id: ctx.id++,
      type: 'canalHouse',
      x: hx,
      y: hy,
      w,
      d: rng.range(9, 15),
      rot: ang + Math.PI / 2 + rng.jitter(0.25),
      eaveH: rng.range(6.4, 8.6),
      floors: rng.int(2, 3),
      floorH: 3.1,
      bays: 2,
      gable: rng.chance(0.5) ? 'stepped' : 'spout',
      gableH: 2.1,
      roof: 'gable',
      ridgeAxis: 'y',
      pitch: 0.7,
      overhang: 0.35,
      mat: PALETTES[rng.int(0, PALETTES.length - 1)].set,
      seed: rng.int(0, 0xffff),
      district: 'zaan',
      chimney: true,
      depth: (hx - hy) * 0.4082,
      radius: 16,
    });
  }

  /* Barges and working craft on the Zaan, and the traffic of the
   * industrial strip: carts of timber, dockers and millers.
   */
  for (let i = 0; i < 26; i++) {
    const t = rng.next();
    const idx = Math.floor(t * (millLine.length - 1));
    const p = millLine[idx];
    const n = millLine[Math.min(millLine.length - 1, idx + 1)];
    const ang = Math.atan2(n.y - p.y, n.x - p.x);
    const side = rng.chance(0.5) ? 1 : -1;
    ctx.ships.push({
      id: ctx.id++,
      x: p.x + Math.cos(ang + Math.PI / 2) * rng.range(6, 17) * side,
      y: p.y + Math.sin(ang + Math.PI / 2) * rng.range(6, 17) * side,
      rot: ang + rng.jitter(0.2),
      length: rng.range(9, 22),
      beam: rng.range(3, 6),
      masts: rng.chance(0.3) ? 1 : 0,
      kind: rng.chance(0.5) ? 'smalschip' : rng.chance(0.5) ? 'spits' : 'bark',
      district: 'zaan',
      phase: rng.range(0, 6.28),
      sail: rng.chance(0.25) ? 1 : 0,
    });
  }

  for (let i = 0; i < 60; i++) {
    const t = rng.next();
    const idx = Math.floor(t * (settlement.length - 1));
    const p = settlement[idx];
    ctx.figures.push({
      id: ctx.id++,
      x: p.x + rng.jitter(26),
      y: p.y + rng.jitter(26),
      rot: rng.range(0, Math.PI * 2),
      h: rng.range(1.55, 1.86),
      role: rng.pick([
        'craftsman',
        'craftsman',
        'carpenter',
        'dockworker',
        'dockworker',
        'merchant',
        'farmer',
        'sailor',
      ]),
      phase: rng.range(0, Math.PI * 2),
      speed: rng.range(0.6, 1.2),
      district: 'zaan',
      carry: rng.chance(0.3) ? rng.pick(['basket', 'crate', 'sack']) : 'none',
    });
  }

  for (let i = 0; i < 14; i++) {
    const t = rng.next();
    const idx = Math.floor(t * (settlement.length - 1));
    const p = settlement[idx];
    ctx.vehicles.push({
      id: ctx.id++,
      kind: rng.chance(0.5) ? 'cart' : 'wagon',
      x: p.x + rng.jitter(22),
      y: p.y + rng.jitter(22),
      rot: rng.range(0, Math.PI * 2),
      district: 'zaan',
      phase: rng.range(0, 6),
      speed: rng.range(0.3, 0.7),
    });
  }

  for (let i = 0; i < 30; i++) {
    ctx.trees.push({
      id: ctx.id++,
      x: rng.range(-1500, -850),
      y: rng.range(1050, 1700),
      r: rng.range(2.6, 4.6),
      h: rng.range(7, 13),
      kind: rng.chance(0.5) ? 'willow' : rng.chance(0.5) ? 'poplar' : 'pine',
      district: 'zaan',
      seed: rng.int(0, 999),
    });
  }

  ctx.landmarks.push({
    id: 'zaan',
    title: 'The Zaan Mills',
    location: 'Zaanse Schans · north-west of the IJ',
    description:
      'Along the Zaan a hundred windmills ground, sawed, oil-seeded and hammered — the industrial heart of the Dutch Republic, and the reason a small country had more ships than any other.',
    details:
      'Corn and saw mills on the water’s edge, with saw-pits, plank yards and timber wagons: the wood of Norway and the Baltic cut here before it went to the shipyards of Amsterdam.',
    x: -1130,
    y: 1290,
    zoom: 1.1,
    district: 'zaan',
    radius: 220,
  });
}

/** The built-up area, which the farmland must not run through. */
export function inCityArea(x: number, y: number): boolean {
  // the historic core and its canal ring
  if (Math.hypot(x, y) < 830) return true;
  // the IJ waterfront and the harbour works
  if (y > 520 && y < 880 && x > -1500 && x < 1200) return true;
  // the north shore of the IJ
  if (y > 880 && y < 1010 && x > -1050 && x < 1600) return true;
  // the Zaan industrial strip — a narrow corridor, not a whole province
  if (x < -760 && x > -1360 && y > 780 && y < 1620) return true;
  // Haarlem
  if (Math.hypot(x + 2450, y + 700) < 420) return true;
  return false;
}

/* ------------------------------------------------------------------ *
 * Polders, dikes and drainage
 * ------------------------------------------------------------------ */

export function buildCountryside(ctx: Ctx): void {
  const rng = new Rng(13579);

  // Main drainage canals crossing the land.  Each one runs on out of
  // the map: a ditch that stops in the middle of a field ends in a
  // blunt rectangle of water with nothing to explain it.
  const canals: { x: number; y: number }[][] = [
    [
      { x: -3400, y: -1700 },
      { x: -1800, y: -1400 },
      { x: -900, y: -1100 },
      { x: 100, y: -900 },
      { x: 900, y: -1000 },
      { x: 1700, y: -1250 },
      { x: 2500, y: -1500 },
      { x: 3400, y: -1720 },
    ],
    [
      { x: -3400, y: 720 },
      { x: -2000, y: 400 },
      { x: -1200, y: 200 },
      { x: -600, y: 100 },
      { x: 200, y: -80 },
    ],
    [
      { x: 400, y: -2300 },
      { x: 400, y: -1200 },
      { x: 700, y: -700 },
      { x: 850, y: -200 },
      { x: 780, y: 300 },
      { x: 860, y: 700 },
      { x: 1000, y: 1400 },
    ],
    [
      { x: -3400, y: 2500 },
      { x: -2300, y: 1800 },
      { x: -1700, y: 1500 },
      { x: -1200, y: 1250 },
      { x: -800, y: 900 },
    ],
    [
      { x: 1200, y: 500 },
      { x: 1900, y: 700 },
      { x: 2600, y: 900 },
      { x: 3400, y: 1150 },
    ],
  ];
  for (const c of canals) {
    addWater(ctx, {
      id: ctx.id++,
      kind: 'ditch',
      pts: smoothPolyline(c, 2),
      width: rng.range(9, 18),
      district: 'polders',
    });
  }

  // Dikes: raised embankments with roads on top
  const dikes: { x: number; y: number }[][] = [
    [
      { x: -2600, y: -900 },
      { x: -1600, y: -700 },
      { x: -700, y: -600 },
      { x: 200, y: -700 },
      { x: 1200, y: -850 },
      { x: 2100, y: -1100 },
    ],
    [
      { x: -1500, y: 900 },
      { x: -800, y: 700 },
      { x: -100, y: 900 },
      { x: 600, y: 1050 },
    ],
  ];
  for (const d of dikes) {
    const s = smoothPolyline(d, 2);
    ctx.roads.push({ id: ctx.id++, pts: s, width: 6, kind: 'dike', district: 'polders' });
    ctx.roads.push({
      id: ctx.id++,
      pts: offsetPolyline(s, 7),
      width: 12,
      kind: 'dike',
      district: 'polders',
    });
  }

  // Field parcels in irregular strips.  The strips overlap slightly, so
  // that no bare meadow is left showing between them.
  const cropTypes: Field['crop'][] = ['wheat', 'clover', 'pasture', 'hay', 'fallow', 'reed'];
  const fields: Field[] = [];
  const bands: { y: number; h: number }[] = [];
  for (let y = -3500; y < 2700; y += 128) {
    bands.push({ y, h: 196 + rng.range(-18, 26) });
  }

  /** True when a point lies close enough to a waterway to spoil the field. */
  const nearWater = (x: number, y: number, margin: number): boolean => {
    for (const wy of ctx.waterways) {
      const m = wy.width / 2 + margin;
      for (let i = 0; i < wy.pts.length - 1; i++) {
        const a = wy.pts[i];
        const b = wy.pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy || 1;
        let t = ((x - a.x) * dx + (y - a.y) * dy) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = a.x + dx * t;
        const qy = a.y + dy * t;
        if (Math.hypot(x - qx, y - qy) < m) return true;
      }
    }
    return false;
  };

  /* ---- the edge of the cultivated land ----
   *
   * The polders were made by draining what had been water, and they
   * did not reach to the edge of the world: beyond the last ditch
   * there was dune, heath and wood.  The parcels therefore thin out
   * as they approach the border, and a belt of scrub is planted to
   * close the gap.  Without it the fields ended on a ruled line, and
   * the whole map read as a rectangle of farmland laid on a green
   * tablecloth.
   */
  const FRINGE = 520;
  const fringeAt = (x: number, y: number): number => {
    const dx = Math.max(0, Math.abs(x) - (WORLD_BOUNDS.maxX - FRINGE)) / FRINGE;
    const dy = Math.max(
      0,
      Math.max(WORLD_BOUNDS.minY + FRINGE - y, y - (WORLD_BOUNDS.maxY - FRINGE)) / FRINGE,
    );
    return Math.max(dx, dy);
  };

  for (const band of bands) {
    let x = -3600;
    while (x < 3600) {
      // narrow parcels, the scale of a Dutch holding rather than a
      // modern field, with ragged edges where ditches divide them
      const w = rng.chance(0.14) ? rng.range(230, 380) : rng.range(78, 190);
      // the band drifts as it crosses the map, so the parcels never
      // line up into a grid
      const drift = (x + 3600) / 7200;
      const bandY = band.y + Math.sin(drift * 3.4 + band.y * 0.011) * 52;
      const top = bandY + rng.jitter(28);
      const bot = bandY + band.h + rng.jitter(28);
      const crop = rng.pick(cropTypes);
      // wobbly edges: the boundary of a parcel follows its ditch, and a
      // ditch is not a ruler line
      const edge = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        steps: number,
      ): { x: number; y: number }[] => {
        const dx = bx - ax;
        const dy = by - ay;
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l;
        const ny = dx / l;
        const pts: { x: number; y: number }[] = [];
        for (let k = 0; k <= steps; k++) {
          const u = k / steps;
          const j = k === 0 || k === steps ? rng.jitter(4) : rng.jitter(10);
          pts.push({
            x: ax + dx * u + nx * j,
            y: ay + dy * u + ny * j,
          });
        }
        return pts;
      };
      const poly = [
        ...edge(x, top, x + w, top, 5),
        ...edge(x + w, top, x + w, bot, 4),
        ...edge(x + w, bot, x, bot, 5),
        ...edge(x, bot, x, top, 4),
      ];
      const mx = x + w / 2;
      const my = (top + bot) / 2;
      x += w + rng.range(4, 18);
      // the farmland stops where the city begins
      if (inCityArea(mx, my)) continue;
      // and where the ground is already wet
      if (nearWater(mx, my, 20)) continue;
      // and where the woods and the dune take over
      if (rng.next() < fringeAt(mx, my) ** 1.4 * 0.96) continue;
      // the hedges and ditches are almost continuous
      fields.push({ id: ctx.id++, pts: poly, crop, district: 'polders', hedge: rng.chance(0.82) });

      // a line of elms along the western boundary of the parcel
      if (rng.chance(0.55)) {
        const count = rng.int(2, 5);
        for (let k = 0; k < count; k++) {
          const t = k / Math.max(1, count - 1);
          ctx.trees.push({
            id: ctx.id++,
            x: x - w - rng.range(2, 7) + rng.jitter(2),
            y: top + (bot - top) * t + rng.jitter(3),
            r: rng.range(2.6, 4.4),
            h: rng.range(8, 14),
            kind: 'elm',
            district: 'polders',
            seed: rng.int(0, 9999),
          });
        }
      }
    }
  }
  ctx.fields.push(...fields);

  /* ---- the woods that close the edge of the land ----
   *
   * A belt of scrub and planted wood round the cultivated country:
   * the Amstel woods to the south, the dunes and the heath to the
   * north, the Galgenbosch and the Amsterdamse bos to the west.  It
   * is what the eye reads as the border of the map, and it hides the
   * place where the last ditch was dug.
   */
  {
    const belt = new Rng(24680);
    const clumps = 260;
    for (let i = 0; i < clumps; i++) {
      // walk out from the border towards the fields
      const side = belt.int(0, 3);
      let cx: number;
      let cy: number;
      let inward: { x: number; y: number };
      if (side === 0) {
        cx = belt.range(WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
        cy = WORLD_BOUNDS.minY + belt.range(0, 260);
        inward = { x: 0, y: 1 };
      } else if (side === 1) {
        cx = belt.range(WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
        cy = WORLD_BOUNDS.maxY - belt.range(0, 260);
        inward = { x: 0, y: -1 };
      } else if (side === 2) {
        cx = WORLD_BOUNDS.minX + belt.range(0, 260);
        cy = belt.range(WORLD_BOUNDS.minY, WORLD_BOUNDS.maxY);
        inward = { x: 1, y: 0 };
      } else {
        cx = WORLD_BOUNDS.maxX - belt.range(0, 260);
        cy = belt.range(WORLD_BOUNDS.minY, WORLD_BOUNDS.maxY);
        inward = { x: -1, y: 0 };
      }
      // the belt is not a wall: it is clumps with gaps between them
      const count = belt.int(4, 13);
      const kind = belt.chance(0.55) ? 'pine' : belt.chance(0.5) ? 'elm' : 'oak';
      for (let k = 0; k < count; k++) {
        const a = belt.range(0, Math.PI * 2);
        const d = belt.range(0, 150);
        const x = cx + Math.cos(a) * d + inward.x * belt.range(0, 90);
        const y = cy + Math.sin(a) * d + inward.y * belt.range(0, 90);
        if (inCityArea(x, y)) continue;
        if (ctx.waterIndex.hits(x, y, 18)) continue;
        ctx.trees.push({
          id: ctx.id++,
          x,
          y,
          r: belt.range(2.6, 5.2),
          h: belt.range(9, 17),
          kind,
          district: 'polders',
          seed: belt.int(0, 9999),
        });
      }
    }
  }

  // Farms scattered across the polders
  for (let i = 0; i < 54; i++) {
    const fx = rng.range(-2700, 2700);
    const fy = rng.range(-1700, 600);
    if (inCityArea(fx, fy)) continue;
    const farmRot = rng.chance(0.5) ? 0 : Math.PI / 2;
    placeBuilding(ctx, {
      id: ctx.id++,
      type: 'farmhouse',
      x: fx,
      y: fy,
      w: rng.range(11, 18),
      d: rng.range(8, 13),
      rot: farmRot,
      eaveH: rng.range(5.4, 7),
      floors: 2,
      floorH: 3.1,
      bays: 3,
      gable: 'stepped',
      gableH: 2.2,
      roof: 'gable',
      ridgeAxis: 'x',
      pitch: 0.78,
      overhang: 0.5,
      mat: PALETTES[rng.int(0, PALETTES.length - 1)].set,
      seed: rng.int(0, 0xffff),
      district: 'polders',
      chimney: true,
      depth: (fx - fy) * 0.4082,
      radius: 18,
    });
    // barn
    placeBuilding(ctx, {
      id: ctx.id++,
      type: 'barn',
      x: fx + Math.cos(farmRot + Math.PI / 2) * 18,
      y: fy + Math.sin(farmRot + Math.PI / 2) * 18,
      w: rng.range(12, 22),
      d: rng.range(9, 14),
      rot: farmRot + rng.jitter(0.12),
      eaveH: rng.range(5, 7),
      floors: 1,
      floorH: 6,
      bays: 4,
      gable: 'none',
      gableH: 0,
      roof: 'gable',
      ridgeAxis: 'x',
      pitch: 0.95,
      overhang: 0.7,
      mat: PALETTES[3].set,
      seed: rng.int(0, 0xffff),
      district: 'polders',
      chimney: false,
      depth: (fx - fy) * 0.4082,
      radius: 20,
    });
  }

  // Polder mills pumping the low ground
  for (let i = 0; i < 9; i++) {
    const mx = rng.range(-2400, 2400);
    const my = rng.range(-1500, 500);
    if (inCityArea(mx, my)) continue;
    makeMill(ctx, mx, my, 'polder', rng.range(0, Math.PI * 2), rng.range(0.9, 1.2), 'polders', 12000 + i * 41);
  }

  /* One mill stands deliberately on the dike above the Amstel, where
   * the road from Amsterdam passes: the sluice-pumping windmill of a
   * polder below the water of the river.
   */
  const dikeMill = makeMill(ctx, 1010, -430, 'polder', -0.5, 1.35, 'polders', 13000);
  if (dikeMill) {
    ctx.roads.push({
      id: ctx.id++,
      pts: [
        { x: 930, y: -470 },
        { x: 1010, y: -430 },
        { x: 1090, y: -390 },
      ],
      width: 5,
      kind: 'dike',
      district: 'polders',
    });
  }

  // Hedgerow trees and willows along the waterways
  for (const c of canals) {
    const line = resample(c, 34);
    for (const p of line) {
      if (!rng.chance(0.5)) continue;
      ctx.trees.push({
        id: ctx.id++,
        x: p.x + rng.jitter(9),
        y: p.y + rng.jitter(9),
        r: rng.range(2.4, 4.4),
        h: rng.range(6, 12),
        kind: rng.chance(0.6) ? 'willow' : 'poplar',
        district: 'polders',
        seed: rng.int(0, 999),
      });
    }
  }

  for (let i = 0; i < 160; i++) {
    const tx = rng.range(-2900, 2900);
    const ty = rng.range(-1800, 700);
    if (inCityArea(tx, ty)) continue;
    ctx.trees.push({
      id: ctx.id++,
      x: tx,
      y: ty,
      r: rng.range(2, 4.2),
      h: rng.range(5, 11),
      kind: rng.chance(0.4) ? 'oak' : rng.chance(0.5) ? 'elm' : 'poplar',
      district: 'polders',
      seed: rng.int(0, 999),
    });
  }

  /* The land below the sea.  What the Republic made of its own
   * coastline: dikes, drainage canals, windpumps and strip fields, all
   * of it below the level of the river that ran beside it.
   */
  ctx.landmarks.push({
    id: 'polders',
    title: 'The Polders',
    location: 'South of the Amstel · the reclaimed sea',
    description:
      'Below the level of the river, the Republic made land of its own sea: dikes thrown up out of clay, canals cut in a grid to drain it, and windmills pumping the low ground round the clock.',
    details:
      'Strip fields of wheat, clover and flax lay between the drainage ditches; a polder windmill stood on the dike beside the Amstel road, and the peat cutters worked the turf banks at the edge of the fen.',
    x: 1010,
    y: -430,
    zoom: 1.5,
    district: 'polders',
    radius: 160,
  });
}

/* ------------------------------------------------------------------ *
 * Haarlem
 * ------------------------------------------------------------------ */

export function buildHaarlem(ctx: Ctx): void {
  const rng = new Rng(1717);
  const cx = -2450;
  const cy = -700;

  // The Spaarne river.  It runs on out of the map at both ends: a
  // river that stops in a field is a ditch with a grander name.
  const spaarne = smoothPolyline(
    [
      { x: -3400, y: -1420 },
      { x: cx - 260, y: cy - 300 },
      { x: cx - 40, y: cy - 120 },
      { x: cx + 90, y: cy + 60 },
      { x: cx + 120, y: cy + 280 },
      { x: cx + 60, y: cy + 520 },
      { x: -2180, y: 720 },
    ],
    2,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'river',
    pts: spaarne,
    width: 34,
    district: 'haarlem',
    name: 'De Spaarne',
  });

  // Grote Kerk — the monumental church on the market square
  placeBuilding(ctx, {
    id: ctx.id++,
    type: 'church',
    x: cx - 30,
    y: cy + 40,
    w: 34,
    d: 92,
    rot: 0,
    eaveH: 17,
    floors: 4,
    floorH: 4.4,
    bays: 5,
    gable: 'none',
    gableH: 0,
    roof: 'gable',
    ridgeAxis: 'y',
    pitch: 0.92,
    overhang: 0.6,
    mat: PALETTES[0].set,
    seed: 5100,
    district: 'haarlem',
    chimney: false,
    depth: (cx - 30 - (cy + 40)) * 0.4082,
    radius: 62,
  });
  // West tower
  placeBuilding(ctx, {
    id: ctx.id++,
    type: 'tower',
    x: cx - 30,
    y: cy - 24,
    w: 19,
    d: 19,
    rot: 0,
    eaveH: 52,
    floors: 12,
    floorH: 4.3,
    bays: 2,
    gable: 'none',
    gableH: 0,
    roof: 'tower',
    ridgeAxis: 'y',
    pitch: 0,
    overhang: 0,
    mat: PALETTES[0].set,
    seed: 5101,
    district: 'haarlem',
    chimney: false,
    depth: (cx - 30 - (cy - 24)) * 0.4082,
    radius: 46,
  });

  // Grote Markt
  const market = [
    { x: cx + 40, y: cy - 60 },
    { x: cx + 175, y: cy - 45 },
    { x: cx + 180, y: cy + 55 },
    { x: cx + 45, y: cy + 55 },
  ];
  ctx.roads.push({ id: ctx.id++, pts: market, width: 0, kind: 'cobble', district: 'haarlem' });

  /* The Oude Gracht, the little canal that ran beside the oldest
   * quarter of the town, with a bridge over it.  It is laid down
   * before the houses, so that the frontages keep clear of it.
   */
  const gracht = smoothPolyline(
    [
      { x: cx - 175, y: cy - 245 },
      { x: cx - 150, y: cy - 60 },
      { x: cx - 125, y: cy + 150 },
      { x: cx - 105, y: cy + 265 },
    ],
    2,
  );
  addWater(ctx, {
    id: ctx.id++,
    kind: 'canal',
    pts: gracht,
    width: 13,
    district: 'haarlem',
    name: 'Oude Gracht',
  });
  for (const gy of [cy - 150, cy - 20, cy + 120, cy + 215]) {
    const gx = cx - 175 + ((gy - (cy - 245)) / 510) * 70;
    ctx.bridges.push({
      id: ctx.id++,
      x: gx,
      y: gy,
      rot: 0.14,
      span: 18,
      width: 4,
      kind: 'arch',
      district: 'haarlem',
    });
  }

  // Streets.  Haarlem in 1665 was the second city of the Republic: a
  // town of cloth merchants, brewers and printers, with a market, a
  // great church and a canal drawn through its middle.
  const streets: { x: number; y: number }[][] = [
    [
      { x: cx - 160, y: cy - 130 },
      { x: cx + 220, y: cy - 110 },
    ],
    [
      { x: cx - 160, y: cy + 130 },
      { x: cx + 230, y: cy + 120 },
    ],
    [
      { x: cx + 90, y: cy - 180 },
      { x: cx + 110, y: cy + 190 },
    ],
    [
      { x: cx - 180, y: cy - 40 },
      { x: cx - 150, y: cy + 170 },
    ],
    [
      { x: cx - 210, y: cy - 250 },
      { x: cx + 250, y: cy - 230 },
    ],
    [
      { x: cx - 200, y: cy + 250 },
      { x: cx + 265, y: cy + 235 },
    ],
    [
      { x: cx - 250, y: cy - 270 },
      { x: cx - 235, y: cy + 270 },
    ],
    [
      { x: cx + 230, y: cy - 250 },
      { x: cx + 245, y: cy + 265 },
    ],
  ];
  for (const s of streets) {
    ctx.roads.push({ id: ctx.id++, pts: s, width: 7, kind: 'street', district: 'haarlem' });
    const line = resample(s, 4);
    for (const side of [1, -1] as const) {
      let i = 0;
      while (i < line.length - 2) {
        const p = line[i];
        const n = line[i + 1];
        const dx = n.x - p.x;
        const dy = n.y - p.y;
        const l = Math.hypot(dx, dy) || 1;
        const nx = (-dy / l) * side;
        const ny = (dx / l) * side;
        const w = rng.range(6, 12);
        placeBuilding(ctx, {
          id: ctx.id++,
          type: 'canalHouse',
          x: p.x + nx * 12,
          y: p.y + ny * 12,
          w,
          d: rng.range(12, 19),
          rot: Math.atan2(-nx, ny),
          eaveH: rng.range(9.6, 13.6),
          floors: rng.int(3, 4),
          floorH: 3.2,
          bays: 3,
          gable: rng.chance(0.4) ? 'stepped' : rng.chance(0.5) ? 'flared' : 'bell',
          gableH: 2.6,
          roof: 'gable',
          ridgeAxis: 'y',
          pitch: 0.68,
          overhang: 0.4,
          mat: PALETTES[rng.int(0, PALETTES.length - 1)].set,
          seed: rng.int(0, 0xffff),
          district: 'haarlem',
          chimney: true,
          depth: (p.x + nx * 12 - (p.y + ny * 12)) * 0.4082,
          radius: 22,
        });
        i += Math.max(1, Math.round((w + 1) / 4));
      }
    }
  }

  /* The backs of the blocks.  Behind the street frontage there were
   * workshops, yards, sheds and the smaller houses of the servants; the
   * town was deeper than its main streets suggested.
   */
  for (const back of [
    [
      { x: cx - 140, y: cy - 172 },
      { x: cx + 200, y: cy - 156 },
    ],
    [
      { x: cx - 140, y: cy + 174 },
      { x: cx + 210, y: cy + 162 },
    ],
    [
      { x: cx - 292, y: cy - 250 },
      { x: cx - 280, y: cy + 250 },
    ],
    [
      { x: cx + 270, y: cy - 230 },
      { x: cx + 285, y: cy + 245 },
    ],
  ]) {
    const line = resample(back, 4);
    let i = 0;
    while (i < line.length - 2) {
      const p = line[i];
      const n = line[i + 1];
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const w = rng.range(6, 11);
      placeBuilding(ctx, {
        id: ctx.id++,
        type: 'canalHouse',
        x: p.x,
        y: p.y,
        w,
        d: rng.range(10, 15),
        rot: Math.atan2(-nx, ny),
        eaveH: rng.range(8.4, 11.6),
        floors: rng.int(2, 3),
        floorH: 3,
        bays: 3,
        gable: rng.chance(0.3) ? 'neck' : rng.chance(0.5) ? 'stepped' : 'flared',
        gableH: 2.2,
        roof: 'gable',
        ridgeAxis: 'y',
        pitch: 0.66,
        overhang: 0.35,
        mat: PALETTES[rng.int(0, PALETTES.length - 1)].set,
        seed: rng.int(0, 0xffff),
        district: 'haarlem',
        chimney: rng.chance(0.7),
        depth: (p.x - p.y) * 0.4082,
        radius: 18,
      });
      i += Math.max(1, Math.round((w + 1) / 4));
    }
  }

  // A corn mill on the edge of the town, with the low country behind it
  makeMill(ctx, cx + 300, cy + 210, 'grain', 0.6, 1.05, 'haarlem', 5500);

  for (let i = 0; i < 12; i++) {
    ctx.trees.push({
      id: ctx.id++,
      x: cx + rng.range(-320, 340),
      y: cy + rng.range(-260, 260),
      r: rng.range(2.4, 4),
      h: rng.range(6, 11),
      kind: rng.chance(0.5) ? 'elm' : 'oak',
      district: 'haarlem',
      seed: rng.int(0, 999),
    });
  }

  /* The great church of St Bavo, and the town about it.  Haarlem in
   * 1665 was the second city of the Republic: a town of cloth
   * merchants, brewers and printers, gathered round a market square and
   * a single great church.
   */
  ctx.landmarks.push({
    id: 'haarlem',
    title: 'Haarlem and the Grote Kerk',
    location: 'Haarlem · county of Holland',
    description:
      'Twenty kilometres north of Amsterdam, Haarlem was the second city of the Republic: a town of cloth merchants, brewers, printers and painters, gathered about a market square and a single great church of dressed stone.',
    details:
      'The Grote Kerk of St Bavo stood on the market with its broad tower of the duchy; outside the walls the low country of the polders stretched away to the dunes, and the Haarlem–Amsterdam road ran out along the dike.',
    x: cx - 30,
    y: cy + 40,
    zoom: 1.5,
    district: 'haarlem',
    radius: 150,
  });
}
 