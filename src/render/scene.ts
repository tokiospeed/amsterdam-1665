import { C0, C1, C2 } from '../core/iso';
import { rgba } from '../core/math';
import {
  GROUND,
  LIGHTING,
  WEATHER,
  internColor,
  materialShade,
  type LightingMood,
  type MatKey,
  type WeatherMood,
} from '../world/materials';
import type { Building, Field, Waterway, World } from '../world/types';
import { buildBuildingGeom, type BuildingGeom, type MatId } from './building';
import { buildSpecialGeom } from './special';
import { drawDoor, drawWindow, type FacadeStyle } from './facade';
import {
  drawBridge,
  drawCrane,
  drawFigure,
  drawFigureBatch,
  drawStall,
  drawTree,
  drawTreeBatch,
  drawVehicle,
  type FigureStyle,
  type StallStyle,
  type TreeStyle,
  type VehicleStyle,
} from './actors';
import { drawShip, drawWindmill, type ShipStyle } from './props';

export interface RenderOptions {
  lighting: LightingMood;
  weather: WeatherMood;
  /**
   * Index of the construction phase currently being revealed (0..7).
   * -1 means the city is fully built.
   */
  phase: number;
  /** progress 0..1 within the current phase */
  phaseT: number;
  reducedMotion: boolean;
  /** device pixel ratio of the drawing surface */
  dpr: number;
}

/** The fixed shape of a channel: its ribbon, its banks and its wet line. */
interface WaterGeo {
  ribbon: Path2D;
  /** the dark band of shadow that lies along the inside of the bank */
  bankBand: Path2D;
  wet: Path2D;
  minY: number;
  maxY: number;
  /** the middle of the channel, in projected space */
  cx: number;
  cy: number;
  /** the unit normal of the channel in projected space */
  nx: number;
  ny: number;
  /** the half width of the channel in projected space */
  hw: number;
  /** true when the sky lies across the channel rather than along it */
  across: boolean;
}

/** The fixed shape of a parcel of ground. */
interface FieldGeom {
  path: Path2D;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  base: string;
  alt: string;
  tone: number;
  speckles: { path: Path2D; colour: string; alpha: number }[];
  furrows: Path2D | null;
  /** the same ploughing, seen from further off: fewer, broader lines */
  coarseFurrows: Path2D | null;
  /** the light lying across the holding */
  wash: CanvasGradient | null;
  hedge: Path2D | null;
}

const CROP_COLOUR: Record<string, string> = {
  wheat: GROUND.wheat,
  clover: GROUND.clover,
  pasture: GROUND.pasture,
  hay: GROUND.hay,
  fallow: GROUND.fallow,
  reed: GROUND.reed,
  urban: GROUND.urban,
  earth: GROUND.earth,
  garden: GROUND.garden,
  sand: GROUND.sand,
  orchard: GROUND.orchard,
};

/** A per-parcel tonal shift, so that no two holdings are the same green. */
const CROP_TINT: Record<string, string> = {
  wheat: '#a89a6c',
  clover: '#6f8255',
  pasture: '#879263',
  hay: '#99905f',
  fallow: '#7d735e',
  reed: '#899066',
  urban: '#615b52',
  earth: '#786f5c',
  garden: '#66794f',
  sand: '#a3977a',
  orchard: '#71805a',
};

const PATCH_TONES: Record<string, string[]> = {
  urban: ['#605b53', '#474440', '#6b655c', '#524e47', '#767065'],
  earth: ['#6d654f', '#595240', '#7a7059', '#514b3c', '#847a63'],
  garden: ['#5b6f46', '#4b5d3a', '#6a7c4f', '#455637', '#788a58'],
  sand: ['#8d8368', '#766d57', '#a0977c', '#69614d'],
};

export interface SceneStats {
  buildingsDrawn: number;
  polysDrawn: number;
  frameMs: number;
  /** time spent rebuilding the cached static layers, in ms */
  cacheMs: number;
  fieldsMs: number;
  roadsMs: number;
  shadowsMs: number;
  buildingsMs: number;
  propsMs: number;
  waterMs: number;
  /** time spent on the full-screen washes and the global grade */
  gradeMs: number;
  /** time spent blitting the ground backdrop */
  bgMs: number;
  /** time spent blitting the two cached layers */
  blitMs: number;
  /** time spent on the animated water */
  bridgeMs: number;
  treeMs: number;
  shipMs: number;
  millMs: number;
  figureMs: number;
  vehicleMs: number;
}

/** The direction from a surface toward the camera, in plan. */
const VIEW_X = 0.7071067811865476;
const VIEW_Y = -0.7071067811865476;

const MAT_KEY: Record<MatId, MatKey> = {  brick: 'brick',
  brickAlt: 'brickAlt',
  roof: 'roof',
  roofAlt: 'roofAlt',
  trim: 'trim',
  stone: 'stone',
  stoneDark: 'stoneDark',
  glass: 'glass',
  timber: 'timber',
  thatch: 'thatch',
  lead: 'lead',
  bronze: 'bronze',
  paint: 'paint',
  mortar: 'mortar',
};

/** The material keys in a fixed order, so they can be looked up by number. */
const MAT_IDS: MatId[] = [
  'brick',
  'brickAlt',
  'roof',
  'roofAlt',
  'trim',
  'stone',
  'stoneDark',
  'glass',
  'timber',
  'thatch',
  'lead',
  'bronze',
  'paint',
  'mortar',
];

const MAT_INDEX: Record<MatId, number> = MAT_IDS.reduce(
  (acc, m, i) => {
    acc[m] = i;
    return acc;
  },
  {} as Record<MatId, number>,
);

/** Which construction phase a building belongs to. */
export function phaseOf(b: Building): number {
  switch (b.district) {
    case 'fort':
      return 1;
    case 'oldcity':
      return 1;
    case 'churches':
      return 1;
    case 'canal':
      return 3;
    case 'dam':
      return 3;
    case 'jordaan':
      return 3;
    case 'harbour':
      return 4;
    case 'voc':
      return 4;
    case 'zaan':
      return 5;
    case 'polders':
      return 6;
    case 'haarlem':
      return 6;
    default:
      return 6;
  }
}

/** Which construction phase a waterway belongs to. */
export function waterPhaseOf(district: string): number {
  switch (district) {
    case 'canal':
      return 2;
    case 'harbour':
    case 'voc':
      return 4;
    case 'zaan':
      return 5;
    case 'haarlem':
      return 6;
    default:
      return 0;
  }
}

export class SceneRenderer {
  private ctx: CanvasRenderingContext2D;
  private world: World;
  private geoms: Map<number, BuildingGeom> = new Map();
  private coarseGeoms: Map<number, BuildingGeom> = new Map();
  private fineGeoms: Map<number, BuildingGeom> = new Map();
  private matSlots: Map<string, number> = new Map();
  private opts: RenderOptions;
  stats: SceneStats = {
    buildingsDrawn: 0,
    polysDrawn: 0,
    frameMs: 0,
    cacheMs: 0,
    fieldsMs: 0,
    roadsMs: 0,
    shadowsMs: 0,
    buildingsMs: 0,
    propsMs: 0,
    waterMs: 0,
    gradeMs: 0,
    bgMs: 0,
    blitMs: 0,
    bridgeMs: 0,
    treeMs: 0,
    shipMs: 0,
    millMs: 0,
    figureMs: 0,
    vehicleMs: 0,
  };

  /* The city itself never changes.  Only the camera, the light and the
   * weather do.  So the heavy layers — the ground, the streets, the
   * shadows and the four thousand buildings — are drawn once into two
   * offscreen surfaces and blitted back while the water and the living
   * props are drawn afresh on top of them.  That turns a two-hundred
   * millisecond frame into a handful of milliseconds.
   */
  private cacheBelow: HTMLCanvasElement | null = null;
  /** how long the last cache blit took */
  private lastBlitMs = 0;
  private cacheAbove: HTMLCanvasElement | null = null;
  private cacheKey = '';
  private cacheBuilt = false;
  /** the camera the cache was drawn for */
  private cacheZoom = 1;
  private cacheOx = 0;
  private cacheOy = 0;
  private cacheCssW = 0;
  private cacheCssH = 0;
  /** where the camera stood, in the diagonals of the world, when the
   * cache was last brought up to date */
  private cacheCamPx = 0;
  private cacheCamPy = 0;
  /** the camera of the last frame, and whether it has come to rest */
  private lastCamKey = '';
  private camAtRest = false;
  /** when the camera last moved */
  private camChangedAt = 0;
  /** the resolution of the cache: one when the camera is still, half
   * while it is moving, so that a zoom does not stop the world */
  private cacheRes = 1;
  /** the resolution the city is being drawn at right now */
  private buildRes = 1;

  /* The ground behind the world, the wash of haze that gives the
   * distance its depth and the vignette that frames the miniature are
   * all the same for every frame.  Each is a full-screen gradient, and
   * a dozen of them cost more than the city itself, so they are baked
   * once into offscreen surfaces and blitted.
   */
  /** the haze, the fog and the vignette, baked into one layer */
  private frameLayer: HTMLCanvasElement | null = null;
  private overlayKey = '';

  /** the citizens in view, gathered so that they can be drawn in one path */
  private figureBatch: { x: number; y: number; h: number }[] = [];

  /** the trees in view, gathered so that they can be drawn in one path */
  private treeBatch: { x: number; y: number; r: number; h: number; kind: string; seed: number }[] = [];

  private figureStyle: FigureStyle;
  private treeStyle: TreeStyle;
  private vehicleStyle: VehicleStyle;
  private stallStyle: StallStyle;
  private shipStyle: ShipStyle;
  private millStyle = {
    body: '#8a7458',
    bodyDark: '#5f4f3c',
    cap: '#6f5b3f',
    timber: '#4a3a2a',
    sail: '#d8cdb4',
    sailFrame: '#3b2f24',
    gallery: '#5b4a38',
  };
  private craneStyle = { timber: '#5a4632', rope: '#2f2820', load: '#7a6248' };
  private bridgeStyle = {
    timber: '#4a3c2e',
    plank: '#6f5b45',
    rail: '#3d3025',
    stone: '#8d867a',
    stoneDark: '#6c665c',
  };

  /**
   * A soft, painterly grain laid over the ground.  Without it the
   * meadows and the open land read as sheets of flat paint; with it
   * they read as brushed, weathered earth.  The tile is generated once
   * and used as a repeating pattern in projected space.
   */
  private grain: CanvasPattern | null = null;

  private buildGrain(): void {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, size, size);
    let seed = 20250117;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    // broad soft blotches of light and shade
    for (let i = 0; i < 260; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 8 + rnd() * 44;
      const dark = rnd() < 0.5;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const a = 0.03 + rnd() * 0.05;
      grd.addColorStop(0, dark ? `rgba(28,34,26,${a})` : `rgba(255,250,228,${a * 0.9})`);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // a few harder marks: brush strokes and the scuffs of a painter
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const len = 5 + rnd() * 26;
      const a = rnd() * Math.PI * 2;
      g.strokeStyle = rnd() < 0.5 ? 'rgba(30,36,28,0.05)' : 'rgba(250,246,226,0.05)';
      g.lineWidth = 1 + rnd() * 2.4;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
    const pat = this.ctx.createPattern(c, 'repeat');
    if (!pat) return;
    // The tile is scaled with the zoom so the grain stays the same
    // size on the screen: from a distance it must not turn into broad
    // smudges, and close up it must not become a grid of dots.
    this.grainScale = 1 / (300 / size);
    pat.setTransform(new DOMMatrix().scaleSelf(this.grainScale, this.grainScale));
    this.grain = pat;
  }

  private grainScale = 1;

  /**
   * A tile of broken stone.  Laid down as a repeating pattern it gives
   * every paved street a surface of setts for the price of one stroke.
   */
  private settPattern: CanvasPattern | null = null;

  private buildSett(): void {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return;
    g.fillStyle = '#6a655d';
    g.fillRect(0, 0, size, size);
    let seed = 5171;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const tones = ['#79736a', '#615c55', '#857e72', '#6a655d', '#8d867a'];
    // rows of setts, each a little irregular
    for (let row = 0; row < 4; row++) {
      const y = row * 16;
      const offset = (row % 2) * 8;
      for (let col = -1; col < 5; col++) {
        const x = col * 16 + offset;
        const w = 12 + rnd() * 4;
        const h = 11 + rnd() * 4;
        g.fillStyle = tones[Math.floor(rnd() * tones.length)];
        g.beginPath();
        g.ellipse(x + w / 2 + rnd() * 2, y + h / 2 + rnd() * 2, w / 2, h / 2, rnd() * 0.6, 0, Math.PI * 2);
        g.fill();
      }
    }
    // the joints between the stones
    g.globalAlpha = 0.25;
    g.strokeStyle = '#3f3b36';
    g.lineWidth = 1;
    for (let row = 0; row <= 4; row++) {
      const y = row * 16;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(size, y);
      g.stroke();
    }
    g.globalAlpha = 1;
    const pat = this.ctx.createPattern(c, 'repeat');
    if (!pat) return;
    // one tile covers 3.2 metres of ground
    pat.setTransform(new DOMMatrix().scaleSelf(3.2 / size, 3.2 / size));
    this.settPattern = pat;
  }

  /* ---------------------------------------------------------------- *
   * Baked full-screen layers
   * ---------------------------------------------------------------- */

  /**
   * The ground plane that lies behind everything is painted into the
   * cached layer itself, in the coordinates of the world: a broad wash
   * from the far distance to the near foreground, with a warm glow
   * where the sun stands over the land.  Because it is anchored to the
   * world and not to the screen, it travels with the landscape as the
   * camera moves, and it costs nothing at all per frame.
   */
  private ensureOverlays(
    width: number,
    height: number,
    dpr: number,
    light: (typeof LIGHTING)[LightingMood],
    weather: (typeof WEATHER)[WeatherMood],
  ): void {
    const key = `${width}x${height}|${dpr}|${this.opts.lighting}|${this.opts.weather}`;
    if (key === this.overlayKey && this.frameLayer) return;
    this.overlayKey = key;

    /* ---- haze, fog and vignette, in one layer ---- */
    const hz = document.createElement('canvas');
    hz.width = Math.ceil(width * dpr);
    hz.height = Math.ceil(height * dpr);
    const hg = hz.getContext('2d');
    if (hg) {
      hg.setTransform(dpr, 0, 0, dpr, 0, 0);
      const haze = hg.createLinearGradient(0, 0, 0, height * 0.78);
      const h = light.haze;
      haze.addColorStop(0, rgba(light.skyTop, 0.34 * h));
      haze.addColorStop(0.34, rgba(light.skyMid, 0.17 * h));
      haze.addColorStop(0.72, rgba(light.skyMid, 0.05 * h));
      haze.addColorStop(1, rgba(light.skyMid, 0));
      hg.fillStyle = haze;
      hg.fillRect(0, 0, width, height);

      /* ---- fog ----
       * A grey day is a wash of mist over the whole picture, thicker at
       * the far end of the frame.
       */
      if (weather.fog > 0.05) {
        const f = hg.createLinearGradient(0, height * 0.2, 0, height);
        f.addColorStop(0, `rgba(214,220,220,${weather.fog * 0.72})`);
        f.addColorStop(0.6, `rgba(206,212,212,${weather.fog * 0.4})`);
        f.addColorStop(1, `rgba(200,206,206,${weather.fog * 0.14})`);
        hg.fillStyle = f;
        hg.fillRect(0, 0, width, height);
      }

      /* ---- vignette ----
       * The frame is darkened at its edges, so that the eye is held in
       * the middle of the picture.
       */
      const vig = hg.createRadialGradient(
        width / 2,
        height * 0.45,
        Math.min(width, height) * 0.28,
        width / 2,
        height * 0.5,
        Math.max(width, height) * 0.78,
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(24,26,30,0.38)');
      hg.fillStyle = vig;
      hg.fillRect(0, 0, width, height);

      this.frameLayer = hz;
    }
  }

  constructor(ctx: CanvasRenderingContext2D, world: World, opts: RenderOptions) {
    this.ctx = ctx;
    this.world = world;
    this.opts = opts;
    this.figureStyle = {
      coat: '#3f4650',
      coatDark: '#2b3037',
      skin: '#c9a183',
      hat: '#2f333a',
      accent: '#8a6a45',
    };
    this.treeStyle = {
      canopy: '#54683f',
      canopyLight: '#677d4b',
      canopyDark: '#3f5133',
      trunk: '#4b3d30',
    };
    this.vehicleStyle = {
      body: '#6b563e',
      bodyDark: '#4d3d2c',
      wheel: '#3b2f24',
      horse: '#4a3a2c',
      cloth: '#8b7a5c',
    };
    this.stallStyle = {
      post: '#4a3b2c',
      board: '#7a6248',
      cloth: '#e6dcc4',
      clothDark: '#cfc2a4',
      goods: '#8d5a3c',
    };
    this.shipStyle = {
      hull: '#5d4632',
      hullDark: '#3d2e22',
      hullLight: '#7d6146',
      deck: '#8a7256',
      mast: '#5a4632',
      sail: '#ddd3bb',
      sailShade: '#bcb098',
      rigging: '#4a4136',
      flag: '#a83c30',
    };
    this.buildReflections();
    this.buildGrain();
    this.buildSett();
  }

  /** Update rendering options without rebuilding the scene. */
  setOptions(next: Partial<RenderOptions>): void {
    this.opts = { ...this.opts, ...next };
  }

  /** Intern the material palette for each building so shades are lookups. */
  private slotFor(b: Building, m: MatId): number {
    const key = `${b.id}:${m}`;
    let s = this.matSlots.get(key);
    if (s === undefined) {
      s = this.slotHexes.length;
      this.slotHexes.push(b.mat[MAT_KEY[m]]);
      this.matSlots.set(key, s);
    }
    return s;
  }

  private slotHexes: string[] = [];

  private hexIntern = new Map<string, number>();

  /** Resolve a hex colour to its material-table slot, memoising the lookup. */
  private slotOfHex(hex: string): number {
    let s = this.hexIntern.get(hex);
    if (s === undefined) {
      s = internColor(hex);
      this.hexIntern.set(hex, s);
    }
    return s;
  }

  private shadeHex(slot: number, step: number): string {
    return materialShade(this.slotOfHex(this.slotHexes[slot]), step);
  }

  /* ---------------------------------------------------------------- */

  render(
    width: number,
    height: number,
    camX: number,
    camY: number,
    zoom: number,
    time: number,
  ): void {
    const t0 = performance.now();
    const ctx = this.ctx;
    this.stats.cacheMs = 0;
    this.stats.fieldsMs = 0;
    this.stats.roadsMs = 0;
    this.stats.shadowsMs = 0;
    this.stats.buildingsMs = 0;
    const light = LIGHTING[this.opts.lighting];
    const weather = WEATHER[this.opts.weather];
    const w = this.world;
    const dpr = this.opts.dpr || 1;

    /* The camera is snapped to the device pixel grid.  A picture that
     * slides by fractions of a pixel has to be resampled every time it
     * is put back on the screen, and resampling a city this size costs
     * far more than drawing it.  Snapping costs nothing at all, and it
     * keeps the cached city and the living props in register.
     */
    const camPx = (camX + camY) * C0;
    const camPy = (camX - camY) * C1;
    const gx = Math.round(camPx * zoom * dpr) / (zoom * dpr);
    const gy = Math.round(camPy * zoom * dpr) / (zoom * dpr);
    const ox = width / 2 - gx * zoom;
    const oy = height / 2 - gy * zoom;

    this.ensureOverlays(width, height, dpr, light, weather);

    /* ---- viewport in world space ---- */
    const halfDiag = Math.hypot(width, height) / zoom;
    const viewRadius = halfDiag * 0.75;

    /* ---- the static city, cached ----
     * The ground, the streets, the shadows and the buildings do not
     * move.  They are drawn into two offscreen surfaces and blitted back
     * on every frame; only the water and the living props are drawn
     * afresh.
     *
     * The cache is larger than the window by a margin on every side and
     * is anchored to the world rather than to the screen.  Panning then
     * costs nothing at all: the cache is simply blitted from a new
     * place.  Zooming costs nothing either, though the result is
     * resampled until the camera settles and the cache is drawn afresh
     * at the new size.
     */
    const margin = this.cacheMargin(Math.ceil(width * dpr), Math.ceil(height * dpr));
    const cacheW = (Math.ceil(width * dpr) + margin * 2) / dpr;
    const cacheH = (Math.ceil(height * dpr) + margin * 2) / dpr;

    const key = `${width}x${height}|${this.opts.lighting}|${this.opts.weather}|${this.opts.phase}|${dpr}|${margin}`;
    const camKey = `${camX.toFixed(3)},${camY.toFixed(3)},${zoom.toFixed(5)}`;

    // has the camera come to rest since the last frame?
    if (camKey === this.lastCamKey) {
      this.camAtRest = true;
    } else {
      this.camAtRest = false;
      this.camChangedAt = performance.now();
    }
    this.lastCamKey = camKey;

    /* A camera that has stopped for a moment is not yet a camera that
     * has settled: a hand on a wheel sends an event every few tens of
     * milliseconds, and the city must not be drawn afresh in sharp
     * detail between two of them.
     */
    const settled = this.camAtRest && performance.now() - this.camChangedAt > 220;

    // the camera in the diagonals of the world
    let scale = 1;
    let tx = 0;
    let ty = 0;
    if (this.cacheBuilt) {
      scale = zoom / this.cacheZoom;
      tx = ox - scale * this.cacheOx;
      ty = oy - scale * this.cacheOy;
    }
    // does the cache still cover the whole window?
    const covered =
      this.cacheBuilt &&
      tx <= 0.5 &&
      ty <= 0.5 &&
      tx + this.cacheCssW * scale >= width - 0.5 &&
      ty + this.cacheCssH * scale >= height - 0.5;
    // is the cache drawn at the scale the camera is using?
    const sameScale = Math.abs(zoom - this.cacheZoom) < 1e-4;

    if (
      key !== this.cacheKey ||
      !this.cacheBuilt ||
      !covered ||
      (!sameScale && settled) ||
      (this.cacheRes < 1 && settled)
    ) {
      /* A city drawn at half the resolution costs a quarter of the
       * pixels, and the pixels are what a zoom costs.  While the camera
       * is still moving the city is therefore laid down at half size and
       * stretched back to the screen; the moment it comes to rest the
       * whole picture is drawn again, sharply.
       */
      const res = settled ? 1 : 0.5;
      this.cacheKey = key;
      this.cacheZoom = zoom;
      this.cacheRes = res;
      this.cacheOx = cacheW / 2 - gx * zoom;
      this.cacheOy = cacheH / 2 - gy * zoom;
      this.cacheCssW = cacheW;
      this.cacheCssH = cacheH;
      this.cacheCamPx = gx;
      this.cacheCamPy = gy;
      this.buildStatic(
        cacheW,
        cacheH,
        camX,
        camY,
        zoom,
        this.cacheOx,
        this.cacheOy,
        dpr,
        light,
        weather,
        res,
      );
      this.cacheBuilt = true;
      scale = 1;
      tx = 0;
      ty = 0;
    } else if (sameScale && (gx !== this.cacheCamPx || gy !== this.cacheCamPy)) {
      /* The camera has slid across the world without changing the
       * scale.  The cached picture is anchored to the world, so it
       * simply slides across the screen as the camera moves: nothing is
       * copied and nothing is drawn.
       *
       * Once the camera has travelled far enough that the picture would
       * run off the edge of the cache, the cache is re-anchored: the
       * picture is shifted inside the surface by a whole number of
       * device pixels, and the strip that the shift uncovered is
       * painted afresh.  A shift by a fraction of a pixel would have
       * to be resampled, which costs more than the whole city; the
       * camera is snapped to the device pixel grid so that it never is.
       *
       * Redrawing the whole city for every frame of a drag was the
       * single most expensive thing the scene did.
       */
      const driftX = (gx - this.cacheCamPx) * zoom;
      const driftY = (gy - this.cacheCamPy) * zoom;
      const limit = margin * 0.55;
      if (Math.abs(driftX) > limit || Math.abs(driftY) > limit) {
        const dPx = gx - this.cacheCamPx;
        const dPy = gy - this.cacheCamPy;
        this.cacheOx = this.cacheOx - dPx * zoom;
        this.cacheOy = this.cacheOy - dPy * zoom;
        this.cacheCamPx = gx;
        this.cacheCamPy = gy;
        this.panCache(
          cacheW,
          cacheH,
          camX,
          camY,
          zoom,
          dpr,
          light,
          weather,
          -dPx * zoom * dpr * this.cacheRes,
          -dPy * zoom * dpr * this.cacheRes,
        );
        // the picture inside the cache has moved, so the blit of it onto
        // the screen stays exactly where it was
        tx = ox - scale * this.cacheOx;
        ty = oy - scale * this.cacheOy;
      }
    }

    const tbl = performance.now();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.blitCache(ctx, this.cacheBelow, width, height, scale / this.cacheRes, tx, ty, dpr);
    ctx.restore();
    const belowMs = performance.now() - tbl;

    ctx.save();
    ctx.setTransform(zoom * dpr, 0, 0, zoom * dpr, ox * dpr, oy * dpr);

    /* ---- the living water ----
     * The live layers are culled to the window, not to the larger area
     * the cache covers.
     */
    this.setViewBounds(width, height, zoom, ox, oy, 46);
    const tw = performance.now();
    this.drawWaterLive(w, viewRadius, camX, camY, zoom, time, weather.wetness);
    this.stats.waterMs = performance.now() - tw;

    ctx.restore();

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.blitCache(ctx, this.cacheAbove, width, height, scale / this.cacheRes, tx, ty, dpr);
    ctx.restore();
    this.stats.blitMs = belowMs + this.lastBlitMs;

    /* ---- the district now rising ----
     * While the city is being built up, the buildings of the phase now
     * landing are drawn afresh, so that they can grow out of the ground
     * instead of simply appearing.
     */
    if (this.opts.phase >= 0) {
      ctx.save();
      ctx.setTransform(zoom * dpr, 0, 0, zoom * dpr, ox * dpr, oy * dpr);
      this.drawBuildings(w, camX, camY, zoom, viewRadius, light, 'live');
      ctx.restore();
    }

    /* ---- props ----
     * Buildings live in projected space and are drawn through the world
     * transform.  The living props (bridges, trees, ships, mills, cranes,
     * people) do their own screen-space maths, so they are lifted out of
     * the world transform first — otherwise every one of them is scaled
     * and displaced twice.
     */
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const tp = performance.now();

    /* ---- bridges ---- */
    const tbr = performance.now();
    for (const b of w.bridges) {
      if (!this.inView(b.x, b.y, 40)) continue;
      drawBridge(ctx, b, zoom, ox, oy, this.bridgeStyle);
    }
    this.stats.bridgeMs = performance.now() - tbr;

    /* ---- trees ----
     * A tree is drawn in three grades: full canopy, trunk and a single
     * mass, or the mass alone.  From the far end of the view the
     * trunk is a fraction of a pixel and the layered canopy is a blur
     * of greens, so both are dropped.
     *
     * Below the third grade the whole stand is gathered into a pair of
     * paths: four thousand separate fills became one.
     */
    const ttr = performance.now();
    const treeDetail = zoom > 2.2 ? 1 : zoom > 0.9 ? 0 : -1;
    if (treeDetail < 1) {
      const list = this.treeBatch;
      list.length = 0;
      for (const t of w.trees) {
        if (!this.inView(t.x, t.y, 16)) continue;
        list.push(t);
      }
      drawTreeBatch(ctx, list, zoom, ox, oy, time, this.treeStyle, treeDetail);
    } else {
      for (const t of w.trees) {
        if (!this.inView(t.x, t.y, 16)) continue;
        drawTree(ctx, t, zoom, ox, oy, time, this.treeStyle, treeDetail);
      }
    }
    this.stats.treeMs = performance.now() - ttr;

    /* ---- ships ---- */
    const tsh = performance.now();
    const shipDetail = zoom > 1.4 ? 1 : zoom > 0.72 ? 0 : -1;
    for (const s of w.ships) {
      if (!this.inView(s.x, s.y, s.length ?? 40)) continue;
      drawShip(ctx, s, this.shipStyle, zoom, ox, oy, time, shipDetail);
    }
    this.stats.shipMs = performance.now() - tsh;

    /* ---- windmills ---- */
    const tml = performance.now();
    const millDetail = zoom > 1.2 ? 1 : zoom > 0.5 ? 0 : -1;
    for (const m of w.mills) {
      if (!this.inView(m.x, m.y, 30)) continue;
      drawWindmill(ctx, m, this.millStyle, zoom, ox, oy, time, millDetail);
    }
    this.stats.millMs = performance.now() - tml;

    /* ---- cranes ---- */
    if (zoom > 0.5) {
      for (const c of w.cranes) {
        if (!this.inView(c.x, c.y, 24)) continue;
        drawCrane(ctx, c, zoom, ox, oy, time, this.craneStyle);
      }
    }

    /* ---- figures ----
     * A citizen of Amsterdam is a metre and a half tall.  Seen from
     * across the canal ring he is a single pixel, and drawing him as
     * a body with arms and legs would cost seven times as much as the
     * mark he actually makes on the screen.
     */
    const figDetail = zoom > 2.4 ? 1 : zoom > 1.1 ? 0 : -1;
    const tfg = performance.now();
    if (zoom > 0.45) {
      if (figDetail < 1) {
        // the crowd is gathered into one path and drawn in two strokes
        const list = this.figureBatch;
        list.length = 0;
        for (const f of w.figures) {
          if (!this.inView(f.x, f.y, 6)) continue;
          list.push(f);
        }
        drawFigureBatch(ctx, list, zoom, ox, oy, this.figureStyle, figDetail);
      } else {
        for (const f of w.figures) {
          if (!this.inView(f.x, f.y, 6)) continue;
          drawFigure(ctx, f, zoom, ox, oy, time, this.figureStyle, figDetail);
        }
      }
    }
    this.stats.figureMs = performance.now() - tfg;

    /* ---- vehicles ---- */
    const tve = performance.now();
    if (zoom > 0.7) {
      for (const v of w.vehicles) {
        if (!this.inView(v.x, v.y, 12)) continue;
        drawVehicle(ctx, v, zoom, ox, oy, time, this.vehicleStyle, zoom > 1.8 ? 1 : 0);
      }
    }
    this.stats.vehicleMs = performance.now() - tve;

    /* ---- market stalls ---- */
    if (zoom > 0.7) {
      for (const s of w.stalls) {
        if (!this.inView(s.x, s.y, 10)) continue;
        drawStall(ctx, s, zoom, ox, oy, time, this.stallStyle);
      }
    }

    ctx.restore();
    this.stats.propsMs = performance.now() - tp;

    const tg = performance.now();
    /* ---- weather overlays ----
     * The rain is the one part of the weather that moves; the mist and
     * the haze are baked into the frame layer below.
     */
    this.drawWeather(width, height, time, weather);

    /* ---- global grade ---- */
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = light.grade;
    ctx.globalAlpha = light.gradeAlpha;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = light.bloom;
    ctx.globalAlpha = light.bloomAlpha;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    /* ---- atmospheric perspective, mist and vignette ----
     * The far country recedes into the sky, a grey day is a wash of
     * mist, and the frame is darkened at its edges.  All three are
     * baked into one layer, so the picture pays for a single copy.
     */
    if (this.frameLayer) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(this.frameLayer, 0, 0, width, height);
      ctx.restore();
    }

    this.stats.gradeMs = performance.now() - tg;
    this.stats.frameMs = performance.now() - t0;
  }

  /* ---------------------------------------------------------------- */

  /**
   * How far the cache reaches beyond the window on every side, in
   * device pixels.  A wider margin means fewer redraws while the camera
   * travels, and costs memory: the surfaces are held in full.
   *
   * The margin is also paid for every time the cache is built afresh,
   * and the work of building it is laid over the whole of the surface.
   * A margin of a fifth of the window keeps the re-anchoring cheap while
   * the camera travels, and makes the redraw that follows a change of
   * scale a quarter again less work.
   */
  private cacheMargin(vwDev: number, vhDev: number): number {
    const want = Math.round(Math.min(vwDev, vhDev) * 0.22);
    // keep the surfaces within a sensible amount of memory
    const budget = 16_000_000;
    const per = (vwDev + want * 2) * (vhDev + want * 2);
    if (per <= budget) return want;
    const factor = Math.sqrt(budget / per);
    return Math.max(24, Math.round(want * factor));
  }

  /**
   * Put a cached surface onto the screen.  The cache is anchored to the
   * world, so the blit is a simple scale and a shift; only the part of
   * it that falls inside the window is copied.
   */
  private blitCache(
    ctx: CanvasRenderingContext2D,
    cache: HTMLCanvasElement | null,
    width: number,
    height: number,
    scale: number,
    tx: number,
    ty: number,
    dpr: number,
  ): void {
    if (!cache) return;
    const vwDev = Math.ceil(width * dpr);
    const vhDev = Math.ceil(height * dpr);
    const txDev = tx * dpr;
    const tyDev = ty * dpr;
    // the part of the cache that lands inside the window
    const sx = Math.ceil(Math.max(0, -txDev / scale));
    const sy = Math.ceil(Math.max(0, -tyDev / scale));
    const ex = Math.floor(Math.min(cache.width, (vwDev - txDev) / scale));
    const ey = Math.floor(Math.min(cache.height, (vhDev - tyDev) / scale));
    const sw = ex - sx;
    const sh = ey - sy;
    if (sw <= 0 || sh <= 0) return;
    const t0 = performance.now();
    ctx.drawImage(
      cache,
      sx,
      sy,
      sw,
      sh,
      (sx * scale + txDev) / dpr,
      (sy * scale + tyDev) / dpr,
      (sw * scale) / dpr,
      (sh * scale) / dpr,
    );
    this.lastBlitMs = performance.now() - t0;
  }

  /**
   * Slide the cached city with the camera and repaint the strips that
   * the slide uncovered.
   */
  private panCache(
    width: number,
    height: number,
    camX: number,
    camY: number,
    zoom: number,
    dpr: number,
    light: (typeof LIGHTING)[LightingMood],
    weather: (typeof WEATHER)[WeatherMood],
    shiftX: number,
    shiftY: number,
  ): void {
    const t0 = performance.now();
    const realCtx = this.ctx;
    const w = this.world;
    const viewRadius = this.viewRadiusFor(width, height, zoom);
    const res = this.cacheRes;
    const devW = Math.ceil(width * dpr * res);
    const devH = Math.ceil(height * dpr * res);

    /* The strips of the surface that the shift left empty: a strip on
     * the side the picture moved away from.
     */
    const strips: { x: number; y: number; w: number; h: number }[] = [];
    let vert: { x: number; w: number } | null = null;
    let horiz: { y: number; h: number } | null = null;
    if (shiftX < 0) vert = { x: devW + shiftX, w: -shiftX };
    else if (shiftX > 0) vert = { x: 0, w: shiftX };
    if (shiftY < 0) horiz = { y: devH + shiftY, h: -shiftY };
    else if (shiftY > 0) horiz = { y: 0, h: shiftY };

    if (vert) {
      strips.push({ x: vert.x, y: 0, w: vert.w, h: devH });
    }
    if (horiz) {
      // the horizontal strip, less the part the vertical strip already
      // covers, so that nothing is painted twice
      if (!vert) {
        strips.push({ x: 0, y: horiz.y, w: devW, h: horiz.h });
      } else {
        if (vert.x > 0) {
          strips.push({ x: 0, y: horiz.y, w: vert.x, h: horiz.h });
        }
        if (vert.x + vert.w < devW) {
          strips.push({
            x: vert.x + vert.w,
            y: horiz.y,
            w: devW - vert.x - vert.w,
            h: horiz.h,
          });
        }
      }
    }
    if (!strips.length) return;

    /* The world region each strip covers, so that the painters can be
     * told to work on that part of the world alone.
     */
    const ox = this.cacheOx;
    const oy = this.cacheOy;
    const worldOf = (s: { x: number; y: number; w: number; h: number }) => {
      const px0 = (s.x / (dpr * res) - ox) / zoom;
      const px1 = ((s.x + s.w) / (dpr * res) - ox) / zoom;
      const py0 = (s.y / (dpr * res) - oy) / zoom;
      const py1 = ((s.y + s.h) / (dpr * res) - oy) / zoom;
      return {
        s0: Math.min(px0, px1) / C0 - 6,
        s1: Math.max(px0, px1) / C0 + 6,
        t0: Math.min(py0, py1) / C1 - 6,
        t1: Math.max(py0, py1) / C1 + 6,
      };
    };

    const paint = (
      cx: CanvasRenderingContext2D,
      which: 'ground' | 'city',
    ) => {
      for (const s of strips) {
        const b = worldOf(s);
        this.view = { s0: b.s0, s1: b.s1, t0: b.t0, t1: b.t1 };
        cx.save();
        cx.setTransform(1, 0, 0, 1, 0, 0);
        cx.beginPath();
        cx.rect(s.x, s.y, s.w, s.h);
        cx.clip();
        cx.setTransform(zoom * dpr * res, 0, 0, zoom * dpr * res, ox * dpr * res, oy * dpr * res);
        this.ctx = cx;
        if (which === 'ground') {
          this.drawGroundLayer(w, viewRadius, camX, camY, zoom, width, height, light, weather);
        } else {
          this.drawCityLayer(w, camX, camY, zoom, viewRadius, light);
        }
        cx.restore();
      }
      this.ctx = realCtx;
    };

    if (this.cacheBelow) {
      const below = this.cacheBelow;
      const cx = below.getContext('2d');
      if (cx) {
        this.panLayer(below, cx, shiftX, shiftY, strips, (c) => {
          paint(c, 'ground');
        });
      }
    }
    if (this.cacheAbove) {
      const above = this.cacheAbove;
      const cx = above.getContext('2d');
      if (cx) {
        this.panLayer(above, cx, shiftX, shiftY, strips, (c) => {
          paint(c, 'city');
        });
      }
    }
    this.stats.cacheMs = performance.now() - t0;
  }

  /**
   * Draw the immovable layers of the world into two offscreen
   * surfaces: everything below the water, and everything above it.
   */
  private buildStatic(
    width: number,
    height: number,
    camX: number,
    camY: number,
    zoom: number,
    ox: number,
    oy: number,
    dpr: number,
    light: (typeof LIGHTING)[LightingMood],
    weather: (typeof WEATHER)[WeatherMood],
    res = 1,
  ): void {
    const w = this.world;
    const viewRadius = this.viewRadiusFor(width, height, zoom);
    this.setViewBounds(width, height, zoom, ox, oy, 46);

    const realCtx = this.ctx;
    const tStart = performance.now();
    this.buildRes = res;

    /* ---- the layer below the water ---- */
    {
      const [canvas, cx] = this.layerCanvas(this.cacheBelow, width, height, dpr, res);
      this.cacheBelow = canvas;
      this.ctx = cx;
      cx.setTransform(zoom * dpr * res, 0, 0, zoom * dpr * res, ox * dpr * res, oy * dpr * res);
      this.drawGroundLayer(w, viewRadius, camX, camY, zoom, width, height, light, weather);
    }

    /* ---- the layer above the water ---- */
    {
      const [canvas, cx] = this.layerCanvas(this.cacheAbove, width, height, dpr, res);
      this.cacheAbove = canvas;
      this.ctx = cx;
      cx.setTransform(zoom * dpr * res, 0, 0, zoom * dpr * res, ox * dpr * res, oy * dpr * res);
      this.drawCityLayer(w, camX, camY, zoom, viewRadius, light);
    }

    this.ctx = realCtx;
    this.buildRes = 1;
    this.stats.cacheMs = performance.now() - tStart;
  }

  /** A cleared offscreen surface of the right size. */
  private layerCanvas(
    canvas: HTMLCanvasElement | null,
    width: number,
    height: number,
    dpr: number,
    res = 1,
  ): [HTMLCanvasElement, CanvasRenderingContext2D] {
    let c = canvas;
    if (!c) {
      c = document.createElement('canvas');
    }
    const w = Math.ceil(width * dpr * res);
    const h = Math.ceil(height * dpr * res);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const cx = c.getContext('2d');
    if (!cx) throw new Error('offscreen context unavailable');
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, c.width, c.height);
    return [c, cx];
  }

  private viewRadiusFor(width: number, height: number, zoom: number): number {
    return (Math.hypot(width, height) / zoom) * 0.75;
  }

  /**
   * The ground: the painterly wash, the fields of the countryside, the
   * streets of the city and the still water of the canals.
   */
  private drawGroundLayer(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
    zoom: number,
    width: number,
    height: number,
    light: (typeof LIGHTING)[LightingMood],
    weather: (typeof WEATHER)[WeatherMood],
  ): void {
    const ctx = this.ctx;

    /* ---- the ground itself ----
     * A broad wash from the far distance to the near foreground, with a
     * warm glow where the sun stands over the land.  It is painted in
     * the coordinates of the world and not of the screen, so that it
     * belongs to the landscape and travels with it when the camera
     * moves.  It is opaque, which lets the whole layer be laid down on
     * the screen in one copy.
     */
    const x0 = -this.cacheOx / zoom;
    const x1 = (width - this.cacheOx) / zoom;
    const y0 = -this.cacheOy / zoom;
    const y1 = (height - this.cacheOy) / zoom;
    {
      const wash = ctx.createLinearGradient(0, y0, 0, y1);
      wash.addColorStop(0, GROUND.meadowAlt);
      wash.addColorStop(1, GROUND.meadow);
      ctx.fillStyle = wash;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      // the low sun over the far country
      const glow = ctx.createRadialGradient(880, -580, 0, 880, -580, 1500);
      glow.addColorStop(
        0,
        this.opts.lighting === 'golden' ? 'rgba(255,196,110,0.42)' : 'rgba(255,246,220,0.24)',
      );
      glow.addColorStop(1, 'rgba(255,246,220,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }

    /* ---- the grain of the ground ----
     * A soft painterly wash over the whole surface, so that no part
     * of the landscape is ever a sheet of flat colour.
     */
    if (this.grain) {
      // keep the grain at a constant size on the screen
      const k = (170 / zoom) * this.grainScale;
      this.grain.setTransform(new DOMMatrix().scaleSelf(k, k));
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = this.grain;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.globalAlpha = 1;
    }

    const tf = performance.now();
    this.drawFields(w, viewRadius, camX, camY, zoom);
    this.stats.fieldsMs = performance.now() - tf;
    const tr = performance.now();
    this.drawRoads(w, viewRadius, camX, camY, zoom);
    this.stats.roadsMs = performance.now() - tr;

    /* ---- the shadows the city throws ----
     * They are laid down before the water, so that a warehouse does not
     * cast a shadow upon the harbour and a quay does not throw one
     * across the channel.
     */
    const ts = performance.now();
    this.drawShadows(w, zoom, light);
    this.stats.shadowsMs = performance.now() - ts;

    /* ---- the still water ----
     * The body of the channel, the sheen in it and the reflection of
     * the houses opposite do not move, so they belong to the cache.
     * Only the drifting clouds and the travelling glints are drawn
     * afresh, over the top of this layer.
     */
    const tw = performance.now();
    this.drawWaterBase(
      w,
      viewRadius,
      camX,
      camY,
      zoom,
      light.waterTint,
      weather.waterTint,
    );
    this.stats.waterMs = performance.now() - tw;
  }

  /**
   * The city: the buildings themselves.
   *
   * The shadows they throw are laid down in the ground layer, before
   * the water: a warehouse does not cast a shadow upon the harbour.
   */
  private drawCityLayer(
    w: World,
    camX: number,
    camY: number,
    zoom: number,
    viewRadius: number,
    light: (typeof LIGHTING)[LightingMood],
  ): void {
    const tb = performance.now();
    this.drawBuildings(w, camX, camY, zoom, viewRadius, light);
    this.stats.buildingsMs = performance.now() - tb;
  }

  /* ------------------------------------------------------------------ *
   * Moving the camera without rebuilding the city
   *
   * The city is painted once into two surfaces.  When the camera slides
   * across the world, the picture is not thrown away and drawn again:
   * it is shifted by the distance the camera has moved, and only the
   * strip that the shift uncovered is painted afresh.  A drag across
   * the whole map therefore costs a few narrow strips of work rather
   * than a second city.
   * ------------------------------------------------------------------ */

  /**
   * Shift a cached layer and repaint what the shift uncovered.
   *
   * The strips are given in device pixels, with the origin at the top
   * left of the surface.
   */
  private panLayer(
    canvas: HTMLCanvasElement,
    cx: CanvasRenderingContext2D,
    shiftX: number,
    shiftY: number,
    strips: { x: number; y: number; w: number; h: number }[],
    paint: (cx: CanvasRenderingContext2D) => void,
  ): void {
    /* Move the picture.  The old picture is copied to a scratch
     * surface, the surface is emptied, and the copy is laid down again
     * a little to one side.  Copying a surface onto itself was tried
     * first and made the whole layer fall out of the fast path: every
     * later copy of it then cost a read-back.
     */
    const scratch = this.scratchCanvas(canvas.width, canvas.height);
    const sx = scratch.getContext('2d');
    if (sx) {
      sx.setTransform(1, 0, 0, 1, 0, 0);
      sx.clearRect(0, 0, scratch.width, scratch.height);
      sx.drawImage(canvas, 0, 0);
    }
    cx.save();
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, canvas.width, canvas.height);
    if (sx) cx.drawImage(scratch, shiftX, shiftY);
    for (const s of strips) cx.clearRect(s.x, s.y, s.w, s.h);
    cx.restore();

    /* Paint the uncovered strips.  Each one is clipped, so that a
     * building that straddles the edge of a strip is cut cleanly and
     * is never painted twice.
     */
    for (const s of strips) {
      cx.save();
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.beginPath();
      cx.rect(s.x, s.y, s.w, s.h);
      cx.clip();
      cx.restore();
      paint(cx);
    }
  }

  /** A spare surface of the same size, used for shifting the cache. */
  private scratch: HTMLCanvasElement | null = null;

  private scratchCanvas(width: number, height: number): HTMLCanvasElement {
    let c = this.scratch;
    if (!c) {
      c = document.createElement('canvas');
      this.scratch = c;
    }
    if (c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
    }
    return c;
  }


  private drawFields(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
    zoom: number,
  ): void {
    const ctx = this.ctx;
    const fine = zoom > 0.72;
    const furrowed = zoom > 0.55;
    for (const f of w.fields) {
      let cx = 0;
      let cy = 0;
      for (const p of f.pts) {
        cx += p.x;
        cy += p.y;
      }
      cx /= f.pts.length;
      cy /= f.pts.length;
      if (Math.hypot(cx - camX, cy - camY) > viewRadius + 400) continue;

      const geo = this.fieldGeom(f);
      // a parcel is only worth drawing if any of it is on screen
      if (!this.inViewBox(geo.minX, geo.minY, geo.maxX, geo.maxY, 8)) continue;

      // the ground of the holding
      ctx.fillStyle = geo.base;
      ctx.fill(geo.path);

      // a second, slightly warmer wash gives the parcel depth
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = geo.alt;
      ctx.fill(geo.path);

      // sunlit or shaded ground, parcel by parcel
      ctx.globalAlpha = 0.06 + geo.tone * 0.16;
      ctx.fillStyle = geo.tone > 0.5 ? '#f0e2bb' : '#26332a';
      ctx.fill(geo.path);
      ctx.globalAlpha = 1;

      // the light lying across the holding
      if (geo.wash) {
        ctx.fillStyle = geo.wash;
        ctx.fill(geo.path);
      }

      /* The paved core is not one flat colour: courtyards, worn patches,
       * gardens and repairs break it into a believable surface.  The
       * close work is dropped when the whole countryside is in view,
       * where it would be invisible anyway.
       *
       * The patches are gathered into one path for each of the tones
       * and the ones that would fall outside the holding are thrown
       * away when the holding is first drawn.  A clipping mask for
       * every parcel cost more than the parcels themselves.
       */
      if (fine && geo.speckles.length) {
        for (const s of geo.speckles) {
          ctx.globalAlpha = s.alpha;
          ctx.fillStyle = s.colour;
          ctx.fill(s.path);
        }
        ctx.globalAlpha = 1;
      }

      /* The ploughing.  Close to, the field is worked with fine lines;
       * from far off the same lines close into a haze, so the broad
       * ones are used instead.
       */
      const rows = furrowed ? geo.furrows : geo.coarseFurrows;
      if (rows) {
        ctx.strokeStyle = furrowed ? 'rgba(58, 50, 34, 0.14)' : 'rgba(58, 50, 34, 0.10)';
        ctx.lineWidth = Math.max(0.25, 1.1 / zoom);
        ctx.stroke(rows);
      }

      if (geo.hedge) {
        // a hedge is a bank of foliage: a dark under-shadow, a body of
        // leaves and a sunlit crest
        ctx.strokeStyle = '#3d4c30';
        ctx.lineWidth = Math.max(1.4, 3.2 / Math.max(0.35, zoom));
        ctx.lineJoin = 'round';
        ctx.stroke(geo.hedge);
        ctx.strokeStyle = '#4e6139';
        ctx.lineWidth = Math.max(0.8, 1.9 / Math.max(0.35, zoom));
        ctx.stroke(geo.hedge);
        ctx.strokeStyle = '#6a7c4a';
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = Math.max(0.4, 0.8 / Math.max(0.35, zoom));
        ctx.stroke(geo.hedge);
        ctx.globalAlpha = 1;
      }
    }
  }

  /* The fixed shape of a parcel: its outline, its patches, its furrows
   * and its hedge.  None of it moves, so none of it is worked out
   * again when the camera does.
   */
  private fieldGeoms = new Map<number, FieldGeom>();

  private fieldGeom(f: Field): FieldGeom {
    let geo = this.fieldGeoms.get(f.id);
    if (geo) return geo;

    const path = new Path2D();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < f.pts.length; i++) {
      const p = f.pts[i];
      const px = (p.x + p.y) * C0;
      const py = (p.x - p.y) * C1;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (i === 0) path.moveTo(px, py);
      else path.lineTo(px, py);
    }
    path.closePath();

    const base = CROP_COLOUR[f.crop] ?? GROUND.meadow;
    const alt = CROP_TINT[f.crop] ?? base;
    const tone = ((f.id * 2654435761) >>> 0) % 1000 / 1000;

    /* The patches of a parcel, in five tones.  Those that would fall
     * outside the holding are left out, so that no clipping mask is
     * needed to keep them in.
     */
    const speckles: { path: Path2D; colour: string; alpha: number }[] = [];
    if (f.crop === 'urban' || f.crop === 'earth' || f.crop === 'garden' || f.crop === 'sand') {
      const tones = PATCH_TONES[f.crop] ?? PATCH_TONES.earth;
      /* The patches are the size of a yard rather than the size of a
       * field: a broad stain across a block of houses reads as a smudge
       * on the map, while a number of small ones read as ground.
       */
      const step = f.crop === 'urban' ? 6 : f.crop === 'earth' ? 7 : f.crop === 'garden' ? 8 : 9;
      const x0 = Math.min(...f.pts.map((p) => p.x));
      const x1 = Math.max(...f.pts.map((p) => p.x));
      const y0 = Math.min(...f.pts.map((p) => p.y));
      const y1 = Math.max(...f.pts.map((p) => p.y));
      let seed = 1;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const byTone = new Map<string, Path2D>();
      for (let gy = y0; gy < y1; gy += step) {
        for (let gx = x0; gx < x1; gx += step) {
          if (rnd() > 0.72) continue;
          const jx = (gx + (rnd() - 0.5) * step);
          const jy = (gy + (rnd() - 0.5) * step);
          if (!pointInField(f, jx, jy)) continue;
          const rx = step * (0.24 + rnd() * 0.38);
          const ry = step * (0.18 + rnd() * 0.3);
          const cpx = (jx + jy) * C0;
          const cpy = (jx - jy) * C1;
          const colour = tones[Math.floor(rnd() * tones.length)];
          let p2 = byTone.get(colour);
          if (!p2) {
            p2 = new Path2D();
            byTone.set(colour, p2);
          }
          p2.moveTo(cpx + rx * C0, cpy);
          p2.ellipse(cpx, cpy, rx * C0, ry * C1, 0, 0, Math.PI * 2);
        }
      }
      for (const [colour, p2] of byTone) {
        speckles.push({ path: p2, colour, alpha: 0.22 });
      }
    }

    /* The furrows, cut to the holding.  They are lines across the
     * parcel, so each one is trimmed to the part that lies within it
     * and the whole set becomes a single path.
     *
     * Two sets are made: the ploughing itself, and a coarser one for
     * the view from far off, where the fine lines would close into a
     * grey haze and the broad ones still read as a worked field.
     */
    let furrows: Path2D | null = null;
    let coarseFurrows: Path2D | null = null;
    if (f.crop !== 'urban' && f.crop !== 'earth' && f.crop !== 'garden' && f.crop !== 'sand') {
      const b = f.pts[0];
      const c = f.pts[1] ?? f.pts[0];
      const dx = c.x - b.x;
      const dy = c.y - b.y;
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      const nx = -ty;
      const ny = tx;
      const depth = Math.hypot(
        f.pts[2] ? f.pts[2].x - b.x : 0,
        f.pts[2] ? f.pts[2].y - b.y : 0,
      );
      const build = (step: number): Path2D | null => {
        const n = Math.ceil(depth / step);
        if (n <= 0 || depth <= 1) return null;
        const p = new Path2D();
        for (let k = 0; k <= n; k++) {
          const o = (k / n - 0.5) * depth;
          const ax = b.x + nx * o;
          const ay = b.y + ny * o;
          const bx = ax + tx * len * 1.1;
          const by = ay + ty * len * 1.1;
          const seg = clipToField(f, ax, ay, bx, by);
          if (!seg) continue;
          p.moveTo((seg[0] + seg[1]) * C0, (seg[0] - seg[1]) * C1);
          p.lineTo((seg[2] + seg[3]) * C0, (seg[2] - seg[3]) * C1);
        }
        return p;
      };
      const step = f.crop === 'wheat' || f.crop === 'hay' ? 11 : 18;
      furrows = build(step);
      coarseFurrows = build(46);
    }

    /* The light lying across the holding.
     *
     * A parcel painted in one flat colour reads as a scrap of paper
     * laid on the map.  A field is not flat: the sun lies on one side
     * of it and the other side lies in the shade of its own hedges,
     * and the eye believes that long before it believes the outline.
     */
    let wash: CanvasGradient | null = null;
    {
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const dx = maxX - minX;
      const dy = maxY - minY;
      const l = Math.hypot(dx, dy) || 1;
      const ux = dx / l;
      const uy = dy / l;
      const g = this.ctx.createLinearGradient(
        cx - ux * l * 0.5,
        cy - uy * l * 0.5,
        cx + ux * l * 0.5,
        cy + uy * l * 0.5,
      );
      g.addColorStop(0, 'rgba(255, 238, 196, 0.14)');
      g.addColorStop(0.42, 'rgba(255, 238, 196, 0.03)');
      g.addColorStop(0.58, 'rgba(38, 54, 46, 0.04)');
      g.addColorStop(1, 'rgba(38, 54, 46, 0.16)');
      wash = g;
    }

    let hedge: Path2D | null = null;
    if (f.hedge) {
      hedge = new Path2D();
      for (let i = 0; i < f.pts.length; i++) {
        const p = f.pts[i];
        const px = (p.x + p.y) * C0;
        const py = (p.x - p.y) * C1;
        if (i === 0) hedge.moveTo(px, py);
        else hedge.lineTo(px, py);
      }
      hedge.closePath();
    }

    geo = {
      path,
      minX,
      minY,
      maxX,
      maxY,
      base,
      alt,
      tone,
      speckles,
      furrows,
      coarseFurrows,
      wash,
      hedge,
    };
    this.fieldGeoms.set(f.id, geo);
    return geo;
  }


  private drawRoads(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
    zoom: number,
  ): void {
    const ctx = this.ctx;
    for (const r of w.roads) {
      if (r.pts.length < 2) continue;
      let cx = 0;
      let cy = 0;
      for (const p of r.pts) {
        cx += p.x;
        cy += p.y;
      }
      cx /= r.pts.length;
      cy /= r.pts.length;
      if (Math.hypot(cx - camX, cy - camY) > viewRadius + 600) continue;
      let visible = false;
      for (const p of r.pts) {
        if (this.inView(p.x, p.y, r.width)) {
          visible = true;
          break;
        }
      }
      if (!visible) continue;

      if (r.kind === 'cobble' && r.width === 0) {
        // plaza
        ctx.beginPath();
        for (let i = 0; i < r.pts.length; i++) {
          const p = r.pts[i];
          const px = (p.x + p.y) * C0;
          const py = (p.x - p.y) * C1;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = GROUND.cobble;
        ctx.fill();

        // A paved square is never one flat grey.  Courses of setts,
        // worn hollows, patches of sand and the damp edge beside the
        // quays give it a surface.
        ctx.save();
        ctx.clip();
        /* The setts are laid down as a repeating pattern rather than one
         * stone at a time: a square the size of the Dam would otherwise
         * cost thousands of little fills.  The stones keep their size on
         * the screen, so that the square is paved when it is close to and
         * still paved when it is far away.
         */
        if (this.settPattern) {
          ctx.globalAlpha = 0.6;
          ctx.fillStyle = this.settPattern;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        // broad patches of trodden earth and spilled sand
        let seed = 7919;
        const rnd = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        const x0 = Math.min(...r.pts.map((p) => p.x));
        const x1 = Math.max(...r.pts.map((p) => p.x));
        const y0 = Math.min(...r.pts.map((p) => p.y));
        const y1 = Math.max(...r.pts.map((p) => p.y));
        // the patches are a hand's breadth across whatever the distance
        const patch = 10 / Math.max(0.35, zoom);
        for (let i = 0; i < 18; i++) {
          const gx = x0 + rnd() * (x1 - x0);
          const gy = y0 + rnd() * (y1 - y0);
          const cpx = (gx + gy) * C0;
          const cpy = (gx - gy) * C1;
          ctx.globalAlpha = 0.05 + rnd() * 0.07;
          ctx.fillStyle = rnd() < 0.5 ? '#9c8c6c' : '#4e4a44';
          ctx.beginPath();
          ctx.ellipse(cpx, cpy, patch, patch * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.restore();
        continue;
      }

      ctx.beginPath();
      for (let i = 0; i < r.pts.length; i++) {
        const p = r.pts[i];
        const px = (p.x + p.y) * C0;
        const py = (p.x - p.y) * C1;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }

      /* The kerb.  A paved street sits a little below the ground it
       * crosses, and the gutter along its edge holds the damp and the
       * dirt that gathers there.  The kerb is drawn as a band a little
       * wider than the carriageway, so that it shows on both sides
       * of the street and the setts are laid down inside it.
       */
      if (r.kind === 'cobble' || r.kind === 'street' || r.kind === 'quay') {
        ctx.save();
        ctx.strokeStyle = r.kind === 'quay' ? '#4a463f' : '#3d3932';
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = r.width + Math.max(0.7, 1.6 / Math.max(0.35, zoom));
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      } else if (r.kind === 'dike' && zoom > 0.5) {
        // the sloping sides of a dike
        ctx.save();
        ctx.strokeStyle = GROUND.dikeSide;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = r.width * 1.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }

      ctx.strokeStyle =
        r.kind === 'quay'
          ? GROUND.quayStone
          : r.kind === 'dike'
            ? GROUND.dikeTop
            : r.kind === 'country'
              ? '#9c8b6d'
              : GROUND.cobble;
      ctx.lineWidth = r.width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      /* A paved street is a field of setts: broken stones, worn ruts,
       * puddles of rainwater and the darker gutter at the kerb.  Without
       * this the streets read as bare ribbons of colour laid over the
       * ground.
       *
       * The setts are laid down as a repeating pattern rather than one
       * stone at a time: a street of a kilometre would otherwise cost
       * tens of thousands of little fills.
       */
      if (r.kind === 'cobble' || r.kind === 'street' || r.kind === 'quay') {
        if (zoom > 0.5 && this.settPattern) {
          ctx.save();
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = this.settPattern;
          ctx.lineWidth = r.width;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  /**
   * The channels that lie on screen.
   */
  private visibleWater(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
  ): Waterway[] {
    const visible: Waterway[] = [];
    for (const wy of w.waterways) {
      if (wy.pts.length < 2) continue;
      if (this.opts.phase >= 0 && waterPhaseOf(wy.district) > this.opts.phase) continue;
      let cx = 0;
      let cy = 0;
      for (const p of wy.pts) {
        cx += p.x;
        cy += p.y;
      }
      cx /= wy.pts.length;
      cy /= wy.pts.length;
      if (Math.hypot(cx - camX, cy - camY) > viewRadius + 700) continue;
      let onScreen = false;
      for (const p of wy.pts) {
        if (this.inView(p.x, p.y, wy.width)) {
          onScreen = true;
          break;
        }
      }
      if (!onScreen) continue;
      visible.push(wy);
    }
    /* The order in which the channels are painted is not the order in
     * which they were dug: the broad sheet of the IJ lies over the
     * mouths of the rivers that run into it, and under the docks that
     * open out of it.
     */
    visible.sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
    return visible;
  }

  /* ------------------------------------------------------------------ *
   * The still water
   *
   * The body of a channel, the sheen of the sky in it, the shadow along
   * the bank and the reflection of the houses opposite never move.
   * They are drawn once, into the cached layer, and blitted with the
   * rest of the city.  Redrawing them every frame cost more than
   * everything else in the picture put together.
   * ------------------------------------------------------------------ */
  private drawWaterBase(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
    zoom: number,
    tint: string,
    weatherTint: string,
  ): void {
    const ctx = this.ctx;
    const visible = this.visibleWater(w, viewRadius, camX, camY);
    if (!visible.length) return;

    /* Each channel is painted whole: the body of the water, the sheen
     * lying across it, the shadow along its bank and the reflection of
     * the houses opposite.  They are kept together because the order in
     * which the channels are painted matters: the broad sheet of the IJ
     * lies over the mouth of the river that runs into it, and must cover
     * the river's bank shadow as well as its water.
     */
    ctx.save();

    for (const wy of visible) {
      const geo = this.waterGeo(wy);
      const narrow = wy.width <= 18;

      /* ---- the body of the water ----
       * Dutch canal water is a dark mirror: the sky lies in a narrow sheen
       * across the middle, the banks fall into shadow, and the surface
       * carries fine wind ripples.  A broad gradient would read as a
       * swimming pool, so the tones stay close together.
       */
      if (narrow || geo.across) {
        /* The strip of sky in the water lies across the channel: a dark
         * lip of bank on one side, a pale line of light in the middle
         * and the shadow of the other bank at the far edge.  A gradient
         * laid along the channel instead would leave the whole of it in
         * shadow, and a ditch would read as a slash of ink on the
         * fields.
         */
        ctx.fillStyle = tint;
        ctx.fill(geo.ribbon);
        const g = ctx.createLinearGradient(
          geo.cx - geo.nx * geo.hw,
          geo.cy - geo.ny * geo.hw,
          geo.cx + geo.nx * geo.hw,
          geo.cy + geo.ny * geo.hw,
        );
        if (narrow) {
          g.addColorStop(0, 'rgba(12,18,24,0.44)');
          g.addColorStop(0.28, 'rgba(24,32,38,0.18)');
          g.addColorStop(0.5, 'rgba(206,222,230,0.34)');
          g.addColorStop(0.72, 'rgba(24,32,38,0.18)');
          g.addColorStop(1, 'rgba(12,18,24,0.44)');
        } else {
          g.addColorStop(0, 'rgba(12,18,24,0.40)');
          g.addColorStop(0.26, 'rgba(20,28,34,0.13)');
          g.addColorStop(0.5, weatherTint);
          g.addColorStop(0.74, 'rgba(16,24,30,0.17)');
          g.addColorStop(1, 'rgba(14,20,26,0.44)');
        }
        ctx.fillStyle = g;
        ctx.fill(geo.ribbon);
      } else {
        const g = ctx.createLinearGradient(0, geo.minY, 0, geo.maxY);
        g.addColorStop(0, tint);
        g.addColorStop(0.38, tint);
        g.addColorStop(0.5, weatherTint);
        g.addColorStop(0.62, tint);
        g.addColorStop(1, tint);
        ctx.fillStyle = g;
        ctx.fill(geo.ribbon);
      }
      if (!narrow && !geo.across) {
        // a narrow band of reflected sky lying across the surface
        const sheen = ctx.createLinearGradient(0, geo.minY, 0, geo.maxY);
        sheen.addColorStop(0, 'rgba(18,26,32,0.36)');
        sheen.addColorStop(0.24, 'rgba(198,214,224,0.10)');
        sheen.addColorStop(0.46, 'rgba(198,214,224,0.03)');
        sheen.addColorStop(0.72, 'rgba(16,24,30,0.3)');
        sheen.addColorStop(1, 'rgba(14,20,26,0.5)');
        ctx.fillStyle = sheen;
        ctx.fill(geo.ribbon);
      }

      // reflections of the quays: soft dark bands hugging each bank
      ctx.fillStyle = narrow ? 'rgba(26,32,36,0.2)' : 'rgba(26,32,36,0.34)';
      ctx.fill(geo.bankBand);

      /* The buildings on the far bank fall into the water.  A canal in
       * this light is mostly a mirror of the houses opposite: their
       * walls and roofs hang below the quay as soft vertical smears,
       * broken by the ripples.  Without them the water reads as a pale
       * ribbon of paint rather than as a surface.
       *
       * The reflection is anchored at the water's edge rather than at
       * the foot of the wall, which is where a painter would put it and
       * where the eye expects to find it.
       */
      const items = this.reflections.get(wy);
      const maxRefl = zoom > 1.7 ? 26 : zoom > 0.95 ? 12 : 6;
      if (items && zoom > 0.42 && wy.width > 8) {
        const r = this.waterHalfWidth(wy);
        for (let k = 0; k < items.length && k < maxRefl; k++) {
          const it = items[k];
          const b = it.b;
          const cos = Math.cos(b.rot);
          const sin = Math.sin(b.rot);
          const bw = b.w / 2;
          const hd = b.d / 2;
          // the wall that faces the water
          const faceY = it.nx * cos + it.ny * sin > 0 ? hd : -hd;
          const wx0 = b.x - bw * cos - faceY * sin;
          const wy0 = b.y - bw * sin + faceY * cos;
          const wx1 = b.x + bw * cos - faceY * sin;
          const wy1 = b.y + bw * sin + faceY * cos;
          // slide the reflection out to the water's edge
          const shift = Math.max(0, it.d - r * 0.86);
          const p0x = wx0 - it.nx * shift;
          const p0y = wy0 - it.ny * shift;
          const p1x = wx1 - it.nx * shift;
          const p1y = wy1 - it.ny * shift;
          const a0 = { x: (p0x + p0y) * C0, y: (p0x - p0y) * C1 };
          const a1 = { x: (p1x + p1y) * C0, y: (p1x - p1y) * C1 };
          // the smear may not reach past the far bank of the channel
          const drop = Math.min(
            (b.eaveH + (b.gableH ?? 0)) * C2 * 1.15,
            r * 0.92,
          );
          if (drop < 1) continue;

          const col = this.shadeHex(this.slotFor(b, 'roof'), 2);
          // the smear of the roof fades downward; the gradient is the
          // same every frame, so it is made once and kept
          const g2 = this.reflectionGradient(b.id, col, a0.y, drop);
          ctx.save();
          ctx.globalAlpha = 0.26;
          ctx.fillStyle = g2;
          ctx.beginPath();
          ctx.moveTo(a0.x, a0.y);
          ctx.lineTo(a1.x, a1.y);
          ctx.lineTo(a1.x, a1.y + drop);
          ctx.lineTo(a0.x, a0.y + drop);
          ctx.closePath();
          ctx.fill();
          // a brighter core, as if a lit wall lay under the water
          ctx.globalAlpha = 0.14;
          ctx.fillStyle = this.shadeHex(this.slotFor(b, 'brick'), 2);
          const inset = 0.28;
          ctx.beginPath();
          ctx.moveTo(a0.x + (a1.x - a0.x) * inset, a0.y + (a1.y - a0.y) * inset);
          ctx.lineTo(a1.x - (a1.x - a0.x) * inset, a1.y - (a1.y - a0.y) * inset);
          ctx.lineTo(a1.x - (a1.x - a0.x) * inset, a1.y - (a1.y - a0.y) * inset + drop * 0.4);
          ctx.lineTo(a0.x + (a1.x - a0.x) * inset, a0.y + (a1.y - a0.y) * inset + drop * 0.4);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // The wet line where the water meets the stone quay
      ctx.strokeStyle = 'rgba(198,206,204,0.16)';
      ctx.lineWidth = Math.max(1, wy.width * 0.035);
      ctx.stroke(geo.wet);
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------ *
   * The living water
   *
   * The clouds that drift across the surface and the glints that travel
   * with the wind are the only parts of a canal that move.  They are
   * kept apart from the still water so that the still water can live in
   * the cache.
   * ------------------------------------------------------------------ */
  private drawWaterLive(
    w: World,
    viewRadius: number,
    camX: number,
    camY: number,
    zoom: number,
    time: number,
    wetness: number,
  ): void {
    const ctx = this.ctx;
    const visible = this.visibleWater(w, viewRadius, camX, camY);
    if (!visible.length) return;

    ctx.save();

    /* All the water in the picture is gathered into three paths: the
     * light cloud, the dark cloud and the glints.  Drawn waterway by
     * waterway they were three calls each, and fifteen channels are in
     * view at the canal ring.
     */
    const lightPath = new Path2D();
    const darkPath = new Path2D();
    const glints = new Path2D();
    let anyCloud = false;
    let anyGlint = false;

    for (const wy of visible) {
      const n = wy.pts.length;

      /* Reflected cloud.  Broad soft patches drift across the surface —
       * the thing that makes a painted sheet of water read as water
       * rather than as a slab of blue.
       */
      if (wy.width > 30) {
        const cloudCount = zoom > 1.2 ? 22 : 12;
        const seed = wy.id * 0.618;
        for (let k = 0; k < cloudCount; k++) {
          const t = (k * 0.618 + seed) % 1;
          const idx = Math.min(n - 1, Math.floor(t * (n - 1)));
          const p = wy.pts[idx];
          const q = wy.pts[Math.min(n - 1, idx + 1)];
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const l = Math.hypot(dx, dy) || 1;
          const tx = dx / l;
          const ty = dy / l;
          const nx = -ty;
          const ny = tx;
          const off = ((((k * 37 + wy.id * 13) % 100) / 100) - 0.5) * wy.width * 0.72;
          const drift = Math.sin(time * 0.05 + k * 1.7) * 10;
          const wx = p.x + tx * drift + nx * off;
          const wyv = p.y + ty * drift + ny * off;
          const px = (wx + wyv) * C0;
          const py = (wx - wyv) * C1;
          // the ellipse lies along the channel
          const ang = Math.atan2((tx - ty) * C1, (tx + ty) * C0);
          const rx = Math.max(1, wy.width * 0.3 * C0 * (0.55 + ((k * 29) % 50) / 100));
          const ry = Math.max(0.6, wy.width * 0.09 * C1 * (0.6 + ((k * 17) % 60) / 100));
          const dark = (k * 11 + wy.id) % 3 === 0;
          const path = dark ? darkPath : lightPath;
          path.moveTo(px + rx, py);
          path.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
          anyCloud = true;
        }
      }

      // animated highlights along the surface: short glints that drift
      // with the wind, not scratches drawn across the water
      if (zoom > 0.5) {
        const spacing = 11;
        for (let i = 0; i < n; i += 2) {
          const p = wy.pts[i];
          const prev = wy.pts[Math.max(0, i - 1)];
          const next = wy.pts[Math.min(n - 1, i + 1)];
          let tx = next.x - prev.x;
          let ty = next.y - prev.y;
          const l = Math.hypot(tx, ty) || 1;
          tx /= l;
          ty /= l;
          const phase = (time * 0.45 + i * 0.7) % spacing;
          const off = (phase / spacing - 0.5) * wy.width * 0.62;
          const bx = p.x - ty * off;
          const by = p.y + tx * off;
          // a short dash lying along the channel
          const len = 3.2 + ((i * 13) % 5);
          const seg = 3;
          for (let k = 0; k <= seg; k++) {
            const t = k / seg;
            const sx = bx + tx * (t - 0.5) * len;
            const sy = by + ty * (t - 0.5) * len;
            const px = (sx + sy) * C0;
            const py = (sx - sy) * C1;
            if (k === 0) glints.moveTo(px, py);
            else glints.lineTo(px, py);
          }
          anyGlint = true;
        }
      }
    }

    if (anyCloud) {
      ctx.globalAlpha = 0.062;
      ctx.fillStyle = '#d3e2e8';
      ctx.fill(lightPath);
      ctx.globalAlpha = 0.076;
      ctx.fillStyle = '#1d272d';
      ctx.fill(darkPath);
      ctx.globalAlpha = 1;
    }

    if (anyGlint) {
      ctx.globalAlpha = 0.05 + wetness * 0.08;
      ctx.strokeStyle = '#e4eef2';
      ctx.lineWidth = Math.max(0.4, 0.8 / zoom);
      ctx.lineCap = 'round';
      ctx.stroke(glints);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }


  private waterGeos = new Map<number, WaterGeo>();

  private waterGeo(wy: Waterway): WaterGeo {
    let geo = this.waterGeos.get(wy.id);
    if (geo) return geo;

    const hw = wy.width / 2;
    const n = wy.pts.length;
    const ribbon = new Path2D();
    const bankBand = new Path2D();
    const wet = new Path2D();
    let minY = Infinity;
    let maxY = -Infinity;

    /** The two sides of the channel, a given distance from the centre. */
    const sides = (dist: number): { lx: number; ly: number; rx: number; ry: number }[] => {
      const out: { lx: number; ly: number; rx: number; ry: number }[] = [];
      for (let i = 0; i < n; i++) {
        const prev = wy.pts[Math.max(0, i - 1)];
        const next = wy.pts[Math.min(n - 1, i + 1)];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        const l = Math.hypot(tx, ty) || 1;
        tx /= l;
        ty /= l;
        const nx = -ty;
        const ny = tx;
        const ax = wy.pts[i].x + nx * dist;
        const ay = wy.pts[i].y + ny * dist;
        const bx = wy.pts[i].x - nx * dist;
        const by = wy.pts[i].y - ny * dist;
        out.push({
          lx: (ax + ay) * C0,
          ly: (ax - ay) * C1,
          rx: (bx + by) * C0,
          ry: (bx - by) * C1,
        });
      }
      return out;
    };

    for (let i = 0; i < n; i++) {
      const prev = wy.pts[Math.max(0, i - 1)];
      const next = wy.pts[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      const px = (wy.pts[i].x - ty * hw + wy.pts[i].y + tx * hw) * C0;
      const py = (wy.pts[i].x - ty * hw - (wy.pts[i].y + tx * hw)) * C1;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (i === 0) ribbon.moveTo(px, py);
      else ribbon.lineTo(px, py);
    }
    for (let i = n - 1; i >= 0; i--) {
      const prev = wy.pts[Math.max(0, i - 1)];
      const next = wy.pts[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      const px = (wy.pts[i].x + ty * hw + wy.pts[i].y - tx * hw) * C0;
      const py = (wy.pts[i].x + ty * hw - (wy.pts[i].y - tx * hw)) * C1;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      ribbon.lineTo(px, py);
    }
    ribbon.closePath();

    /* The shadow that lies along the inside of the bank.  It is drawn
     * as a filled band rather than as a wide stroke, so that it stays
     * within the water and the whole channel needs no clipping mask.
     */
    const bandOuter = hw - 0.2;
    const bandInner = Math.max(0, bandOuter - Math.min(wy.width * 0.16, hw * 0.42));
    const outer = sides(bandOuter);
    const inner = sides(bandInner);
    for (let i = 0; i < n; i++) {
      if (i === 0) bankBand.moveTo(outer[i].lx, outer[i].ly);
      else bankBand.lineTo(outer[i].lx, outer[i].ly);
    }
    for (let i = n - 1; i >= 0; i--) {
      bankBand.lineTo(inner[i].lx, inner[i].ly);
    }
    bankBand.closePath();

    const wetDist = hw - Math.max(0.6, wy.width * 0.035 * 0.5 + 0.2);
    const wetPts = sides(wetDist);
    for (let i = 0; i < n; i++) {
      if (i === 0) wet.moveTo(wetPts[i].lx, wetPts[i].ly);
      else wet.lineTo(wetPts[i].lx, wetPts[i].ly);
    }

    /* The middle of the channel and the direction across it.  A narrow
     * ditch is seen from the side, so the strip of sky in it lies across
     * the water and not along it; without this a ditch is painted as a
     * long dark slash, because a gradient laid along a hundred-metre
     * channel never reaches the middle of its own range.
     */
    let sx = 0;
    let sy = 0;
    for (const p of wy.pts) {
      sx += (p.x + p.y) * C0;
      sy += (p.x - p.y) * C1;
    }
    const wx0 = sx / n;
    const wy0 = sy / n;
    const first = wy.pts[0];
    const last = wy.pts[n - 1];
    let dxw = last.x - first.x;
    let dyw = last.y - first.y;
    const dl = Math.hypot(dxw, dyw) || 1;
    dxw /= dl;
    dyw /= dl;
    const wnx = -dyw;
    const wny = dxw;
    let pnx = (wnx + wny) * C0;
    let pny = (wnx - wny) * C1;
    const pl = Math.hypot(pnx, pny) || 1;
    pnx /= pl;
    pny /= pl;

    /* How wide the channel is on the screen.  The projection foreshortens
     * one direction and not the other, so the distance between the two
     * banks in the picture is not the width of the channel in metres.
     */
    const projHw = hw * Math.hypot((wnx + wny) * C0, (wnx - wny) * C1);

    /* Whether the light in the channel should be laid across it or
     * along it.  A channel that runs from east to west is seen broadside
     * and the band of sky lies across it; one that runs from north to
     * south is seen lengthwise, and a band laid along it would never
     * reach the middle of its own range.
     */
    const dyRatio = Math.abs(dyw) / (Math.abs(dxw) + Math.abs(dyw) || 1);
    const across = dyRatio > 0.35;

    geo = {
      ribbon,
      bankBand,
      wet,
      minY,
      maxY,
      cx: wx0,
      cy: wy0,
      nx: pnx,
      ny: pny,
      hw: projHw,
      across,
    };
    this.waterGeos.set(wy.id, geo);
    return geo;
  }

  /* The downward smear of a reflected roof.  The same every frame, so
   * it is made once.  Canvas gradients are read in the user space of
   * the moment they are painted, so a gradient made under one camera
   * and used under another still falls in the right place.
   */
  private reflGradients = new Map<number, CanvasGradient>();

  private reflectionGradient(
    id: number,
    col: string,
    y: number,
    drop: number,
  ): CanvasGradient {
    let g = this.reflGradients.get(id);
    if (!g) {
      g = this.ctx.createLinearGradient(0, y, 0, y + drop);
      g.addColorStop(0, col);
      g.addColorStop(0.18, col);
      g.addColorStop(0.55, rgba(col, 0.45));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      this.reflGradients.set(id, g);
    }
    return g;
  }

  private reflections = new Map<
    Waterway,
    { b: Building; nx: number; ny: number; qx: number; qy: number; d: number }[]
  >();

  private buildReflections(): void {
    const w = this.world;
    for (const wy of w.waterways) {
      const items: { b: Building; nx: number; ny: number; qx: number; qy: number; d: number }[] = [];
      const reach = wy.width / 2 + 46;
      for (const b of w.buildings) {
        const near = this.nearChannel(b.x, b.y, wy);
        if (near.d > reach) continue;
        // only the far bank is mirrored in the water that we can see
        if (near.nx * VIEW_X + near.ny * VIEW_Y >= 0) continue;
        items.push({ b, nx: near.nx, ny: near.ny, qx: near.qx, qy: near.qy, d: near.d });
      }
      // only the nearest of them are worth mirroring
      items.sort((p, q) => p.d - q.d);
      if (items.length) this.reflections.set(wy, items.slice(0, 26));
    }
  }

  /**
   * Where a point stands relative to a channel: the nearest point on the
   * centreline, the distance to it and the unit normal pointing from
   * the channel towards the point.
   */
  private nearChannel(
    x: number,
    y: number,
    wy: Waterway,
  ): { qx: number; qy: number; d: number; nx: number; ny: number } {
    const pts = wy.pts;
    let best = Infinity;
    let bx = x;
    let by = y;
    let bnx = 1;
    let bny = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const tx = dx / l;
      const ty = dy / l;
      let t = ((x - a.x) * tx + (y - a.y) * ty) / l;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = a.x + dx * t;
      const qy = a.y + dy * t;
      const d = Math.hypot(x - qx, y - qy);
      if (d < best) {
        best = d;
        bx = qx;
        by = qy;
        // the left normal of the channel
        bnx = -ty;
        bny = tx;
      }
    }
    // orient the normal towards the point
    if ((x - bx) * bnx + (y - by) * bny < 0) {
      bnx = -bnx;
      bny = -bny;
    }
    return { qx: bx, qy: by, d: best, nx: bnx, ny: bny };
  }

  /** Half the width of a channel at its widest point. */
  private waterHalfWidth(wy: Waterway): number {
    return wy.width / 2;
  }

  /**
   * The visible part of the world, expressed in the two diagonal
   * coordinates the projection uses.  A point is on screen when its
   * sum lies within one range and its difference within another, so
   * this is an exact test — far tighter than a circle around the
   * camera, which at close range would admit the whole city.
   */
  private view = { s0: -Infinity, s1: Infinity, t0: -Infinity, t1: Infinity };

  private setViewBounds(
    width: number,
    height: number,
    zoom: number,
    ox: number,
    oy: number,
    margin: number,
  ): void {
    this.view = {
      s0: -ox / zoom / C0 - margin,
      s1: (width - ox) / zoom / C0 + margin,
      t0: -oy / zoom / C1 - margin,
      t1: (height - oy) / zoom / C1 + margin,
    };
  }

  /** Is this point inside the visible area of the world? */
  private inView(x: number, y: number, margin = 0): boolean {
    const v = this.view;
    const s = x + y;
    const t = x - y;
    return s >= v.s0 - margin && s <= v.s1 + margin && t >= v.t0 - margin && t <= v.t1 + margin;
  }

  /**
   * Does a box in projected space touch the visible area?
   *
   * The box is given in the two diagonal coordinates of the projection,
   * so it has to be turned back into the sums and the differences of
   * the world before it can be tested against the window.  Adding the
   * two projected coordinates together instead threw away whole
   * districts of fields in the closer views.
   */
  private inViewBox(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    margin = 0,
  ): boolean {
    const v = this.view;
    const s0 = minX / C0;
    const s1 = maxX / C0;
    const t0 = minY / C1;
    const t1 = maxY / C1;
    if (s1 < v.s0 - margin || s0 > v.s1 + margin) return false;
    if (t1 < v.t0 - margin || t0 > v.t1 + margin) return false;
    return true;
  }

  /**
   * The six shades of every material of a building, worked out once.
   * Looking a colour up per polygon — and setting `fillStyle` to a
   * freshly built string every time — cost more than drawing the
   * polygons did.
   */
  private shadeTables = new Map<number, string[][]>();

  /**
   * The polygons of a building gathered into one path per colour.  A
   * house carries a dozen surfaces; drawing them as a dozen separate
   * fills meant a dozen colour changes and a dozen rasterisations,
   * where four of each does the same work.
   */
  private groupedPaths = new Map<string, { colour: string; path: Path2D }[]>();

  private shadeTableFor(b: Building): string[][] {
    let t = this.shadeTables.get(b.id);
    if (!t) {
      t = MAT_IDS.map((m) => {
        const slot = this.slotFor(b, m);
        const out: string[] = [];
        for (let s = 0; s < 6; s++) out.push(this.shadeHex(slot, s));
        return out;
      });
      this.shadeTables.set(b.id, t);
    }
    return t;
  }

  private groupedFor(b: Building, g: BuildingGeom, coarse: boolean): { colour: string; path: Path2D }[] {
    const key = `${b.id}:${coarse ? 'c' : 'f'}:${g.strokes.some((s) => s.batch) ? 'n' : ''}`;
    let groups = this.groupedPaths.get(key);
    if (!groups) {
      const table = this.shadeTableFor(b);
      if (g.special) {
        /* A landmark is drawn surface by surface, in the order in which
         * it was built.  The pediment of the City Hall must lie in front
         * of the wall behind it and the cupola above the lead roof, and
         * that order cannot be recovered by gathering together the
         * surfaces that happen to share a colour: the roof would be
         * painted over the pediment, and the lantern would disappear.
         */
        groups = g.polys.map((poly) => {
          const colour = table[MAT_INDEX[poly.m]][poly.s];
          const path = new Path2D();
          path.moveTo(poly.v[0], poly.v[1]);
          for (let i = 2; i < poly.v.length; i += 2) path.lineTo(poly.v[i], poly.v[i + 1]);
          path.closePath();
          return { colour, path };
        });
        this.groupedPaths.set(key, groups);
        return groups;
      }
      const byColour = new Map<string, Path2D>();
      const order: string[] = [];
      for (const poly of g.polys) {
        const colour = table[MAT_INDEX[poly.m]][poly.s];
        let path = byColour.get(colour);
        if (!path) {
          path = new Path2D();
          byColour.set(colour, path);
          order.push(colour);
        }
        path.moveTo(poly.v[0], poly.v[1]);
        for (let i = 2; i < poly.v.length; i += 2) path.lineTo(poly.v[i], poly.v[i + 1]);
        path.closePath();
      }
      groups = order.map((colour) => ({ colour, path: byColour.get(colour)! }));
      this.groupedPaths.set(key, groups);
    }
    return groups;
  }

  private geomFor(b: Building): BuildingGeom {
    let g = this.geoms.get(b.id);
    if (!g) {
      g = buildSpecialGeom(b) ?? buildBuildingGeom(b);
      this.geoms.set(b.id, g);
    }
    return g;
  }

  /**
   * The simplified form of a building, used when the city is seen from
   * a distance: the walls and the roof, without gables, windows, cornices
   * or tile courses.  Four thousand detailed houses are far more work
   * than the eye can resolve at that range.
   */
  private coarseGeomFor(b: Building): BuildingGeom {
    let g = this.coarseGeoms.get(b.id);
    if (!g) {
      g = buildSpecialGeom(b) ?? buildBuildingGeom(b, true);
      this.coarseGeoms.set(b.id, g);
    }
    return g;
  }

  /**
   * The nearest form of a building: everything the plain one has, and
   * the courses of the masonry as well.  Only a few hundred houses are
   * close enough for the brickwork to be worth the trouble.
   */
  private fineGeomFor(b: Building): BuildingGeom {
    let g = this.fineGeoms.get(b.id);
    if (!g) {
      g = buildSpecialGeom(b) ?? buildBuildingGeom(b, false, true);
      this.fineGeoms.set(b.id, g);
    }
    return g;
  }

  /**
   * The incised detail of a building — the joints between the bricks, the
   * courses of the roof tiles, the arris of a cornice — gathered into
   * paths that can be struck with a single call.
   *
   * The paths are built once and kept, because a house of the old town
   * carries several hundred joints and making them again for every frame
   * of every pan is a waste of time that the eye never sees.
   */
  private strokePaths = new Map<
    string,
    { path: Path2D; m: MatId; s: number; w: number; batched: boolean }[]
  >();

  private strokesFor(
    b: Building,
    g: BuildingGeom,
    coarse: boolean,
  ): { path: Path2D; m: MatId; s: number; w: number; batched: boolean }[] {
    const key = `${b.id}:${coarse ? 'c' : 'f'}:${g.strokes.some((s) => s.batch) ? 'n' : ''}:st`;
    let list = this.strokePaths.get(key);
    if (!list) {
      const batches = new Map<
        string,
        { path: Path2D; m: MatId; s: number; w: number; batched: boolean }
      >();
      list = [];
      for (const st of g.strokes) {
        if (st.batch) {
          let e = batches.get(st.batch);
          if (!e) {
            e = { path: new Path2D(), m: st.m, s: st.s, w: st.w, batched: true };
            batches.set(st.batch, e);
            list.push(e);
          }
          e.path.moveTo(st.v[0], st.v[1]);
          for (let i = 2; i < st.v.length; i += 2) {
            e.path.lineTo(st.v[i], st.v[i + 1]);
          }
          continue;
        }
        const path = new Path2D();
        path.moveTo(st.v[0], st.v[1]);
        for (let i = 2; i < st.v.length; i += 2) path.lineTo(st.v[i], st.v[i + 1]);
        list.push({ path, m: st.m, s: st.s, w: st.w, batched: false });
      }
      this.strokePaths.set(key, list);
    }
    return list;
  }

  private drawShadows(
    w: World,
    zoom: number,
    light: (typeof LIGHTING)[LightingMood],
  ): void {
    if (zoom < 0.42) return;
    const ctx = this.ctx;
    ctx.globalAlpha = 0.14 + 0.16 * light.shadow;
    ctx.fillStyle = GROUND.shadow;
    // Every cast shadow in the city is the same colour, and they all lie
    // flat on the ground, so they are gathered into a single path and
    // laid down in one stroke.  Seventeen thousand little fills became
    // one.
    ctx.fill(this.shadowPath(w));
    ctx.globalAlpha = 1;
  }

  /** The cast shadows of the whole city, gathered into one path. */
  private shadowPaths = new Map<string, Path2D>();

  private shadowPath(w: World): Path2D {
    // during the opening sequence only the districts already standing
    // throw a shadow
    const phase = this.opts.phase;
    const key = phase >= 0 ? `p${phase}` : `a${w.buildings.length}`;
    let p = this.shadowPaths.get(key);
    if (p) return p;
    p = new Path2D();
    for (const b of w.buildings) {
      if (phase >= 0 && phaseOf(b) >= phase) continue;
      const s = this.geomFor(b).shadow;
      if (!s) continue;
      // the cast image of the footprint
      p.moveTo(s[2], s[3]);
      p.lineTo(s[6], s[7]);
      p.lineTo(s[10], s[11]);
      p.lineTo(s[14], s[15]);
      p.closePath();
      // and the band joining it to the wall on the sunward side
      const tx = s[2] - s[0];
      const ty = s[3] - s[1];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const ax = s[i * 4];
        const ay = s[i * 4 + 1];
        const bx = s[j * 4];
        const by = s[j * 4 + 1];
        const ex = bx - ax;
        const ey = by - ay;
        // outward normal of a counter-clockwise loop
        if (ey * tx + -ex * ty <= 0) continue;
        p.moveTo(ax, ay);
        p.lineTo(bx, by);
        p.lineTo(s[j * 4 + 2], s[j * 4 + 3]);
        p.lineTo(s[i * 4 + 2], s[i * 4 + 3]);
        p.closePath();
      }
    }
    this.shadowPaths.set(key, p);
    return p;
  }

  /**
   * The buildings.
   *
   * During the opening sequence the city is built up, district by
   * district.  The buildings of the district now rising are kept out of
   * the cache and drawn afresh every frame, so that they can grow out
   * of the ground; everything already standing is left in the cache,
   * where it costs nothing.
   */
  private drawBuildings(
    w: World,
    camX: number,
    camY: number,
    zoom: number,
    viewRadius: number,
    light: (typeof LIGHTING)[LightingMood],
    mode: 'cache' | 'live' = 'cache',
  ): void {
    const ctx = this.ctx;
    const detailLevel = zoom > 3.4 ? 2 : zoom > 1.5 ? 1 : 0;
    // From a distance the fine work of a house is below the threshold of
    // vision, and four thousand detailed houses cost a great deal to
    // draw.  A simplified mass is indistinguishable there.
    //
    // A district that is still rising is drawn in the same simplified
    // way: it is a moving target, it is half built, and the whole of it
    // is redrawn on every frame of the introduction.
    const coarse = zoom < 0.85 || mode === 'live';
    // Close up, the brickwork of a wall is worth drawing; at a distance
    // it is finer than the eye can resolve and would only cost time.
    const fine = !coarse && zoom > 2.9;
    let drawn = 0;
    let polys = 0;
    const intro = this.opts.phase >= 0;

    for (const b of w.buildings) {
      if (Math.hypot(b.x - camX, b.y - camY) > viewRadius + 400) continue;
      if (!this.inView(b.x, b.y, Math.max(b.w, b.d) * 0.6 + 14)) continue;

      const ph = phaseOf(b);
      // construction sequence: buildings rise out of the ground as their
      // phase lands, rather than simply fading in
      let appear = 1;
      if (intro) {
        if (mode === 'cache') {
          // the district now rising is drawn live; later districts have
          // not been built yet
          if (ph >= this.opts.phase) continue;
        } else {
          if (ph !== this.opts.phase) continue;
          const t = this.opts.reducedMotion ? 1 : this.opts.phaseT;
          appear = Math.max(0, Math.min(1, t * t * (3 - 2 * t)));
          if (appear <= 0.001) continue;
        }
      } else if (mode === 'live') {
        continue;
      }

      const g = coarse ? this.coarseGeomFor(b) : fine ? this.fineGeomFor(b) : this.geomFor(b);

      if (appear < 0.999) {
        // rise from the ground plane
        ctx.save();
        ctx.translate(g.cx, g.cy);
        ctx.scale(1, appear);
        ctx.translate(-g.cx, -g.cy);
        ctx.globalAlpha = 0.25 + 0.75 * appear;
      }

      // base fill of the masses
      const groups = this.groupedFor(b, g, coarse);
      let lastFill = '';
      for (const grp of groups) {
        if (grp.colour !== lastFill) {
          ctx.fillStyle = grp.colour;
          lastFill = grp.colour;
        }
        ctx.fill(grp.path);
        polys++;
      }

      // incised detail — roof tile courses, masonry joints
      if (detailLevel > 0) {
        ctx.lineCap = 'butt';
        /* Keep the incisions roughly a pixel wide at any distance.  A
         * cache drawn at half size has half the pixels, so the joints
         * are made a little heavier there to keep their weight.
         */
        const hair = Math.max(0.05, 1.05 / zoom) * this.buildRes;
        const table = this.shadeTableFor(b);
        /* The masonry of a house is hundreds of hair-thin joints.  Drawn
         * one at a time they would cost more than the house itself, so
         * the joints that share a style are gathered into one path and
         * struck with a single call.
         */
        for (const e of this.strokesFor(b, g, coarse)) {
          ctx.strokeStyle = table[MAT_INDEX[e.m]][e.s];
          ctx.lineWidth = Math.max(hair, e.w);
          ctx.globalAlpha = e.batched ? 0.42 : 0.55;
          ctx.stroke(e.path);
        }
        ctx.globalAlpha = 1;
      }

      if (detailLevel > 0 && appear > 0.85) {
        const style: FacadeStyle = {
          glass: b.mat.glass,
          glassLit: light.windowGlow > 0.3 ? '#d9a95c' : '#5a5f5e',
          frame: b.mat.trim,
          frameDark: b.mat.stoneDark,
          stone: b.mat.stone,
          stoneDark: b.mat.stoneDark,
          timber: b.mat.timber,
          paint: b.mat.paint,
          brick: b.mat.brick,
          shadow: '#1b1d22',
          lit: 1,
        };
        for (const win of g.windows) {
          if (win.lit && light.windowGlow > 0.2) {
            style.glassLit = '#e0a95a';
          }
          drawWindow(ctx, win, style, zoom);
        }
        for (const door of g.doors) {
          drawDoor(ctx, door, style, zoom);
        }
      }

      if (appear < 0.999) {
        ctx.restore();
      }

      drawn++;
    }

    this.stats.buildingsDrawn += drawn;
    this.stats.polysDrawn += polys;
  }

  private drawWeather(
    width: number,
    height: number,
    time: number,
    weather: (typeof WEATHER)[WeatherMood],
  ): void {
    const ctx = this.ctx;

    // The mist of a foggy day is baked into the frame layer; only the
    // rain moves, and it has to move.
    if (weather.rain > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(198,214,224,0.42)';
      ctx.lineWidth = 1;
      const count = Math.floor(360 * weather.rain);
      const t = time * 1.4;
      for (let i = 0; i < count; i++) {
        const seed = i * 97.13;
        const x = (seed * 13.7 + t * 260) % (width + 120) - 60;
        const y = (seed * 29.3 + t * 900) % (height + 120) - 60;
        const len = 12 + ((seed * 7.1) % 14);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.22, y + len);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

/** Is a point inside the outline of a parcel? */
function pointInField(f: Field, x: number, y: number): boolean {
  const pts = f.pts;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * The part of a line that lies within a parcel, found by walking along
 * the line and looking for where it enters and leaves.  The holding is
 * convex enough for this to give the right answer, and the furrows it
 * trims are only a hand's width wide.
 */
function clipToField(
  f: Field,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): [number, number, number, number] | null {
  const steps = 24;
  let first = -1;
  let last = -1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    if (pointInField(f, x, y)) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return null;
  const t0 = first / steps;
  const t1 = last / steps;
  return [
    ax + (bx - ax) * t0,
    ay + (by - ay) * t0,
    ax + (bx - ax) * t1,
    ay + (by - ay) * t1,
  ];
}
