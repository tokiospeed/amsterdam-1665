import { Rng } from '../core/math';
import { buildCity, DISTRICTS } from './city';
import { buildCountryside, buildHaarlem, buildZaan } from './landscape';
import { resetMaterials } from './materials';
import { WaterIndex } from './water';
import { Occupancy } from './occupancy';
import { WORLD_BOUNDS } from './constants';
import type {
  Bridge,
  Building,
  Crane,
  District,
  Field,
  Figure,
  Landmark,
  Parcel,
  RoadPath,
  Ship,
  Stall,
  Tree,
  Vehicle,
  Waterway,
  Windmill,
  World,
} from './types';

/**
 * The extent of the world.
 *
 * The camera is held inside these bounds, and the cultivated land is
 * made to stop short of them, so that the edge of the world is a belt
 * of wood and dune rather than a ruled line on the map.
 */
export { WORLD_BOUNDS };

export interface WorldBuildResult {
  world: World;
  /** time taken to generate, ms */
  elapsed: number;
}

export function buildWorld(): WorldBuildResult {
  const t0 = performance.now();
  resetMaterials();

  const ctx = {
    buildings: [] as Building[],
    waterways: [] as Waterway[],
    roads: [] as RoadPath[],
    parcels: [] as Parcel[],
    fields: [] as Field[],
    trees: [] as Tree[],
    figures: [] as Figure[],
    vehicles: [] as Vehicle[],
    stalls: [] as Stall[],
    ships: [] as Ship[],
    mills: [] as Windmill[],
    cranes: [] as Crane[],
    bridges: [] as Bridge[],
    landmarks: [] as Landmark[],
    waterIndex: new WaterIndex(),
    occupancy: new Occupancy(),
    reserved: [],
    evicted: new Set<number>(),
    id: 0,
  };

  /* The Amstel, coming down from the north-east to meet the IJ.  It is
   * laid down before the city, so that the broad sheet of the IJ is
   * painted over the end of the river: a river that stops in the middle
   * of a harbour leaves a blunt rectangle of water lying on the water.
   */
  const amstelTail: Waterway = {
    id: -1,
    kind: 'river',
    pts: [
      { x: 3300, y: -2400 },
      { x: 1500, y: -1400 },
      { x: 1150, y: -1050 },
      { x: 900, y: -680 },
      { x: 760, y: -300 },
      { x: 700, y: 60 },
      { x: 700, y: 380 },
      { x: 720, y: 620 },
      { x: 760, y: 780 },
    ],
    width: 78,
    district: 'polders',
    name: 'De Amstel',
  };
  ctx.waterways.unshift(amstelTail);
  ctx.waterIndex.add(amstelTail);

  buildCity(ctx);
  buildZaan(ctx);
  buildCountryside(ctx);
  buildHaarlem(ctx);

  // The Amstel now has an id of its own; it is given one at the end so
  // that the order in which the city was built is not disturbed.
  amstelTail.id = ctx.id++;

  // Haarlem river (Spaarne continuation) already in landscape; add Haarlem
  // to the Amstel's catchment with a feeder channel.
  const feeder: Waterway = {
    id: ctx.id++,
    kind: 'ditch',
    pts: [
      { x: 400, y: -520 },
      { x: -200, y: -600 },
      { x: -900, y: -680 },
      { x: -1600, y: -760 },
      { x: -2200, y: -830 },
      { x: -3400, y: -960 },
    ],
    width: 16,
    district: 'polders',
  };
  ctx.waterways.push(feeder);
  ctx.waterIndex.add(feeder);

  // The Haarlem–Amsterdam road
  ctx.roads.push({
    id: ctx.id++,
    pts: [
      { x: -2380, y: -560 },
      { x: -1900, y: -420 },
      { x: -1450, y: -300 },
      { x: -1000, y: -230 },
      { x: -560, y: -260 },
      { x: -140, y: -320 },
    ],
    width: 9,
    kind: 'country',
    district: 'polders',
  });

  // A route north from the city to the Zaan over the water
  ctx.roads.push({
    id: ctx.id++,
    pts: [
      { x: -520, y: 620 },
      { x: -700, y: 820 },
      { x: -880, y: 1020 },
      { x: -1010, y: 1160 },
    ],
    width: 8,
    kind: 'country',
    district: 'zaan',
  });

  // Districts and their landmark metadata
  const districts: District[] = DISTRICTS.map((d) => ({ ...d }));

  // Global depth sorting for the painter's algorithm.  Buildings, trees and
  // vehicles are interleaved by their ground position so overlaps resolve
  // naturally.
  const drawOrder: number[] = [];
  const depthKeys: number[] = [];
  let cursor = 0;
  for (const b of ctx.buildings) {
    depthKeys.push(b.depth);
    drawOrder.push(cursor++);
  }

  const world: World = {
    buildings: ctx.buildings,
    waterways: ctx.waterways,
    roads: ctx.roads,
    parcels: ctx.parcels,
    fields: ctx.fields,
    trees: ctx.trees,
    figures: ctx.figures,
    vehicles: ctx.vehicles,
    stalls: ctx.stalls,
    ships: ctx.ships,
    mills: ctx.mills,
    cranes: ctx.cranes,
    bridges: ctx.bridges,
    landmarks: ctx.landmarks,
    districts,
    drawOrder,
    bounds: { ...WORLD_BOUNDS },
  };

  // Sort buildings by depth once — the camera never rotates, so this order
  // is valid for the whole session.
  world.buildings.sort((a, b) => a.depth - b.depth);
  world.trees.sort((a, b) => (a.x - a.y) * 0.4082 - (b.x - b.y) * 0.4082);

  /* Landmarks carry the district they were declared in — the Westerkerk
   * belongs to the churches, even though it stands on the edge of the
   * Jordaan.  Only a landmark without a district of its own is given
   * the nearest one.
   */
  const districtOf = (x: number, y: number): string => {
    let best = 'polders';
    let bestD = Infinity;
    for (const d of districts) {
      const dd = Math.hypot(d.x - x, d.y - y);
      if (dd < bestD) {
        bestD = dd;
        best = d.id;
      }
    }
    return best;
  };
  const known = new Set(districts.map((d) => d.id));
  for (const l of world.landmarks) {
    if (!l.district || !known.has(l.district)) l.district = districtOf(l.x, l.y);
  }

  // Distribute a few extra walking figures along the busiest streets
  const rng = new Rng(24680);
  for (const road of world.roads) {
    if (road.kind !== 'street' && road.kind !== 'cobble') continue;
    if (road.pts.length < 2) continue;
    const n = Math.floor(road.pts.length / 4);
    for (let i = 0; i < n; i++) {
      const t = rng.next();
      const idx = Math.min(road.pts.length - 1, Math.floor(t * (road.pts.length - 1)));
      const p = road.pts[idx];
      world.figures.push({
        id: world.figures.length + 100000,
        x: p.x + rng.jitter(4),
        y: p.y + rng.jitter(4),
        rot: rng.range(0, Math.PI * 2),
        h: rng.range(1.5, 1.84),
        role: rng.pick([
          'merchant',
          'craftsman',
          'shopkeeper',
          'housewife',
          'traveller',
          'child',
          'official',
          'farmer',
          'sailor',
        ]),
        phase: rng.range(0, Math.PI * 2),
        speed: rng.range(0.55, 1.2),
        district: 'canal',
        carry: rng.chance(0.2) ? 'basket' : 'none',
      });
    }
  }

  return { world, elapsed: performance.now() - t0 };
}
