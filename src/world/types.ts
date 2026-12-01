/* ------------------------------------------------------------------ *
 * World data model
 *
 * A single coherent world coordinate system (metres, +x east, +y north)
 * is used for every building, road, waterway, figure and landmark.
 * ------------------------------------------------------------------ */

export type GableKind =
  | 'stepped'
  | 'neck'
  | 'bell'
  | 'spout'
  | 'classical'
  | 'flared'
  | 'sawtooth'
  | 'none';

export type RoofKind = 'gable' | 'hip' | 'flat' | 'tower' | 'dome' | 'shed' | 'sawtooth';

export type WindowStyle =
  | 'sash'
  | 'cross'
  | 'leaded'
  | 'round'
  | 'small'
  | 'arched'
  | 'loading'
  | 'diamond';

export interface WindowSpec {
  /** centre along the facade, metres */
  u: number;
  /** centre height, metres */
  v: number;
  w: number;
  h: number;
  style: WindowStyle;
  /** warm interior light */
  lit?: boolean;
  shuttered?: boolean;
}

export interface DoorSpec {
  u: number;
  w: number;
  h: number;
  arched?: boolean;
  loading?: boolean;
  double?: boolean;
}

export interface FacadeSpec {
  length: number;
  height: number;
  windows: WindowSpec[];
  door?: DoorSpec;
  /** stone plinth height */
  plinth?: number;
  /** horizontal string course */
  bandCourse?: boolean;
  /** crowning cornice */
  cornice?: boolean;
  /** count of engaged pilasters (monumental buildings) */
  pilasters?: number;
  /** engraved facade inscription */
  inscription?: string;
  /** sign board */
  sign?: boolean;
  /** stone quoins at the corners */
  quoins?: boolean;
  /** rusticated stone base */
  rusticated?: boolean;
}

export interface MaterialSet {
  brick: string;
  brickAlt: string;
  mortar: string;
  roof: string;
  roofAlt: string;
  trim: string;
  stone: string;
  stoneDark: string;
  glass: string;
  timber: string;
  thatch: string;
  lead: string;
  bronze: string;
  paint: string;
}

export type BuildingType =
  | 'canalHouse'
  | 'warehouse'
  | 'mansion'
  | 'church'
  | 'townhall'
  | 'shed'
  | 'farmhouse'
  | 'barn'
  | 'millHouse'
  | 'tower'
  | 'monument';

export interface Building {
  id: number;
  type: BuildingType;
  /** centre of footprint, world metres */
  x: number;
  y: number;
  /** local width (along local X) */
  w: number;
  /** local depth (along local Y) */
  d: number;
  /** rotation of local axes, radians */
  rot: number;
  /** eaves / wall plate height */
  eaveH: number;
  floors: number;
  floorH: number;
  /** number of window bays on the front facade */
  bays: number;
  gable: GableKind;
  gableH: number;
  roof: RoofKind;
  /** which local axis the ridge runs along */
  ridgeAxis: 'x' | 'y';
  pitch: number;
  overhang: number;
  mat: MaterialSet;
  seed: number;
  district: string;
  chimney?: boolean;
  hoistBeam?: boolean;
  dormer?: boolean;
  /** secondary wing, e.g. church naves */
  wing?: { x: number; y: number; w: number; d: number; h: number };
  /** custom renderer tag */
  special?: 'oudeKerk' | 'westerkerk' | 'zuiderkerk' | 'noorderkerk' | 'townhall' | 'voc';
  /** finish of the street front — many houses were plastered or painted */
  frontFinish?: 'brick' | 'plaster' | 'stone';
  /** painter's-algorithm depth key, precomputed */
  depth: number;
  /** cached screen-space radius for culling */
  radius: number;
}

export interface Waterway {
  id: number;
  kind: 'canal' | 'river' | 'harbor' | 'lake' | 'ditch';
  /** centre line, world coordinates */
  pts: { x: number; y: number }[];
  width: number;
  district: string;
  name?: string;
  /**
   * The order in which this water is painted.
   *
   * The IJ is a broad sheet that other waters meet: the Amstel comes
   * down out of the polders and goes under it, the Oosterdok and the
   * lower Amstel lie on top of it.  Without a layer the drawing order
   * would follow the order in which the world happened to be built,
   * and a river would leave its blunt end lying in the middle of the
   * harbour.
   */
  layer?: number;
}

export interface RoadPath {
  id: number;
  pts: { x: number; y: number }[];
  width: number;
  kind: 'street' | 'quay' | 'dike' | 'country' | 'cobble';
  district: string;
}

export interface Parcel {
  id: number;
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
  district: string;
  /** the side of the plot that fronts the street */
  frontSide: 0 | 1 | 2 | 3;
}

export interface Field {
  id: number;
  pts: { x: number; y: number }[];
  crop:
    | 'wheat'
    | 'clover'
    | 'pasture'
    | 'hay'
    | 'fallow'
    | 'reed'
    | 'urban'
    | 'earth'
    | 'garden'
    | 'sand'
    | 'orchard';
  district: string;
  hedge?: boolean;
}

export interface Tree {
  id: number;
  x: number;
  y: number;
  r: number;
  h: number;
  kind: 'elm' | 'willow' | 'oak' | 'poplar' | 'pine';
  district: string;
  seed: number;
}

export interface Figure {
  id: number;
  x: number;
  y: number;
  /** facing in radians */
  rot: number;
  h: number;
  role:
    | 'merchant'
    | 'captain'
    | 'sailor'
    | 'dockworker'
    | 'carpenter'
    | 'craftsman'
    | 'shopkeeper'
    | 'housewife'
    | 'traveller'
    | 'official'
    | 'child'
    | 'farmer'
    | 'clergyman'
    | 'soldier';
  /** walking cycle phase */
  phase: number;
  speed: number;
  district: string;
  /** optional carried object */
  carry?: 'basket' | 'barrel' | 'crate' | 'sack' | 'none';
}

export interface Vehicle {
  id: number;
  kind: 'cart' | 'handcart' | 'wagon' | 'barrow';
  x: number;
  y: number;
  rot: number;
  district: string;
  phase: number;
  speed: number;
}

/**
 * A market stall: a trestle board on four poles under a striped
 * canvas awning.  The Dam was the great open-air market of the
 * Republic, and the square was never empty.
 */
export interface Stall {
  id: number;
  x: number;
  y: number;
  rot: number;
  /** half-width of the board */
  w: number;
  /** half-depth of the board */
  d: number;
  /** awning colour: 0 red, 1 ochre, 2 green, 3 blue */
  hue: number;
  district: string;
}

export interface Ship {
  id: number;
  x: number;
  y: number;
  rot: number;
  length: number;
  beam: number;
  masts: number;
  kind: 'flute' | 'galjoot' | 'spits' | 'smalschip' | 'bark';
  district: string;
  /** sails set */
  sail: number;
  phase: number;
  /** along a waterway route */
  route?: number[];
  routeT?: number;
  speed?: number;
}

export interface Windmill {
  id: number;
  x: number;
  y: number;
  rot: number;
  kind: 'smock' | 'tower' | 'polder' | 'sawmill' | 'oil' | 'grain';
  bladeCount: number;
  radius: number;
  h: number;
  district: string;
  phase: number;
  speed: number;
}

export interface Crane {
  id: number;
  x: number;
  y: number;
  rot: number;
  h: number;
  district: string;
  phase: number;
}

export interface Bridge {
  id: number;
  x: number;
  y: number;
  rot: number;
  span: number;
  width: number;
  kind: 'arch' | 'drawbridge' | 'plank';
  district: string;
}

export interface Landmark {
  id: string;
  title: string;
  location: string;
  description: string;
  details: string;
  x: number;
  y: number;
  /** focus zoom in pixels per metre */
  zoom: number;
  district: string;
  /** radius of the hotspot in world metres */
  radius: number;
}

export interface District {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  y: number;
  zoom: number;
  radius: number;
  /** ordering used by the build sequence */
  phase: number;
}

export interface World {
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
  districts: District[];
  /** globally depth-sorted draw order */
  drawOrder: number[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}
