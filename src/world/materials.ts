import { hexToRgb, mix, shade, rgbToHex } from '../core/math';
import type { MaterialSet } from './types';

/* ------------------------------------------------------------------ *
 * Material registry
 *
 * Every distinct surface in the world is interned here.  For each
 * material we precompute a six-step shading ladder (deep shadow to
 * full sun) so that face lighting is a cheap array lookup at draw
 * time instead of per-frame colour maths.
 * ------------------------------------------------------------------ */

export const MAT_KEYS = [
  'brick',
  'brickAlt',
  'mortar',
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
] as const;

export type MatKey = (typeof MAT_KEYS)[number];

export const SHADE_STEPS = 6;

/** Materials index -> [shade][base] */
let materialTable: string[][] = [];
/** interning map from a material key to its slot in the table */
const internMap = new Map<string, number>();

const SHADOW_TINT = '#3d4356';
const SUN_TINT = '#fff0cf';

/** light multiplier for each shade step: deep shade -> full sun */
const SHADE_FACTORS = [0.42, 0.56, 0.7, 0.85, 1.0, 1.06];

/** how much warm sunlight bleeds into each step */
const SHADE_WARMTH = [0.0, 0.035, 0.085, 0.16, 0.3, 0.44];

/**
 * Push a colour away from its own grey.
 *
 * The pigments of the period were earths and plant lakes: they were
 * never bright, but they were never grey either.  A little extra
 * chroma in the palette is what keeps a brick a brick and a roof a roof
 * instead of letting the whole picture drift towards slate.
 */
function saturate(hex: string, k: number): string {
  const [r, g, b] = hexToRgb(hex);
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(l + (v - l) * k)));
  return rgbToHex(f(r), f(g), f(b));
}

function buildShadeLadder(base: string): string[] {
  const out: string[] = [];
  const rich = saturate(base, 1.2);
  for (let i = 0; i < SHADE_STEPS; i++) {
    const f = SHADE_FACTORS[i];
    let c = shade(rich, f - 0.86);
    // shadows cool off, sunlight warms up
    c = mix(c, SHADOW_TINT, (1 - f) * 0.32);
    c = mix(c, SUN_TINT, SHADE_WARMTH[i] * 0.18);
    out.push(c);
  }
  return out;
}

function internMaterial(base: string): number {
  const key = base.toLowerCase();
  const found = internMap.get(key);
  if (found !== undefined) return found;
  const slot = materialTable.length;
  materialTable.push(buildShadeLadder(base));
  internMap.set(key, slot);
  return slot;
}

/** The thirteen house archetypes, each with its own weathered palette. */
export const PALETTES: { name: string; set: MaterialSet }[] = [
  {
    name: 'warm brick',
    set: {
      brick: '#8b5236',
      brickAlt: '#a06744',
      mortar: '#9c8b74',
      roof: '#6e4432',
      roofAlt: '#7d5039',
      trim: '#b9a88c',
      stone: '#9c9384',
      stoneDark: '#6f685c',
      glass: '#2a333b',
      timber: '#4a3a2c',
      thatch: '#9c8455',
      lead: '#5d646b',
      bronze: '#5d7558',
      paint: '#3d4a3f',
    },
  },
  {
    name: 'deep umber brick',
    set: {
      brick: '#6f4230',
      brickAlt: '#875439',
      mortar: '#8e7f6c',
      roof: '#373a42',
      roofAlt: '#43464f',
      trim: '#a89a82',
      stone: '#8d867a',
      stoneDark: '#655f55',
      glass: '#232c33',
      timber: '#3d3025',
      thatch: '#8d7850',
      lead: '#565d64',
      bronze: '#567052',
      paint: '#4a3a2e',
    },
  },
  {
    name: 'pale blonde brick',
    set: {
      brick: '#a5724d',
      brickAlt: '#b8845c',
      mortar: '#b0a08a',
      roof: '#5d4736',
      roofAlt: '#6b5340',
      trim: '#c6b79c',
      stone: '#a9a08e',
      stoneDark: '#7b7568',
      glass: '#2d3740',
      timber: '#57452f',
      thatch: '#a68d5c',
      lead: '#616870',
      bronze: '#5f7859',
      paint: '#42504a',
    },
  },
  {
    name: 'grey weathered brick',
    set: {
      brick: '#87766a',
      brickAlt: '#9a897b',
      mortar: '#a99b8b',
      roof: '#4b4e47',
      roofAlt: '#585c54',
      trim: '#b3a894',
      stone: '#9a9489',
      stoneDark: '#706b62',
      glass: '#293139',
      timber: '#463a30',
      thatch: '#94805a',
      lead: '#4f565d',
      bronze: '#4f6b53',
      paint: '#3f4944',
    },
  },
  {
    name: 'oxblood brick',
    set: {
      brick: '#7d4033',
      brickAlt: '#945241',
      mortar: '#927f6b',
      roof: '#6a3c2c',
      roofAlt: '#78472f',
      trim: '#b0a088',
      stone: '#958d7e',
      stoneDark: '#6a6459',
      glass: '#252f36',
      timber: '#3f3126',
      thatch: '#907a4e',
      lead: '#585f66',
      bronze: '#587054',
      paint: '#43332c',
    },
  },
  {
    name: 'ochre brick',
    set: {
      brick: '#976b3f',
      brickAlt: '#ab7e4d',
      mortar: '#ab9b84',
      roof: '#7a5236',
      roofAlt: '#886047',
      trim: '#c0b094',
      stone: '#a29a8b',
      stoneDark: '#767065',
      glass: '#2b343c',
      timber: '#4d3d2d',
      thatch: '#9d8555',
      lead: '#5e656c',
      bronze: '#5e7659',
      paint: '#3c4740',
    },
  },
  {
    name: 'chalk plaster front',
    set: {
      brick: '#8f6749',
      brickAlt: '#a87e57',
      mortar: '#b3a58f',
      roof: '#35373d',
      roofAlt: '#42454c',
      trim: '#d3c5a8',
      stone: '#b2aa98',
      stoneDark: '#847d70',
      glass: '#283139',
      timber: '#4c3b2b',
      thatch: '#9b8253',
      lead: '#5a6168',
      bronze: '#4e6c54',
      paint: '#3f4a52',
    },
  },
  {
    name: 'sooted warehouse brick',
    set: {
      brick: '#5f4436',
      brickAlt: '#775444',
      mortar: '#7e7263',
      roof: '#2e3035',
      roofAlt: '#3b3e44',
      trim: '#958873',
      stone: '#7e796e',
      stoneDark: '#5a564e',
      glass: '#1f272e',
      timber: '#332a21',
      thatch: '#7f6d4a',
      lead: '#4b5259',
      bronze: '#47614d',
      paint: '#3a332c',
    },
  },
];

export function resetMaterials(): void {
  materialTable = [];
  internMap.clear();
}

/** Register a material set and return per-key slots. */
export function registerSet(set: MaterialSet): Record<MatKey, number> {
  const out = {} as Record<MatKey, number>;
  for (const k of MAT_KEYS) out[k] = internMaterial(set[k]);
  return out;
}

export function internColor(hex: string): number {
  return internMaterial(hex);
}

export function materialShade(slot: number, step: number): string {
  const ladder = materialTable[slot];
  return ladder[step < 0 ? 0 : step >= ladder.length ? ladder.length - 1 : step];
}

/** direct colour lookup without a ladder (used for UI accents etc.) */
export function materialBase(slot: number): string {
  const [r, g, b] = hexToRgb(materialTable[slot][3]);
  return rgbToHex(r, g, b);
}

/* ------------------------------------------------------------------ *
 * Lighting moods
 * ------------------------------------------------------------------ */

export type LightingMood = 'morning' | 'afternoon' | 'golden';

export interface LightProfile {
  /** css colour used to tint the whole frame */
  grade: string;
  gradeAlpha: number;
  /** the warm glow over the whole picture */
  bloom: string;
  /**
   * Strength of the glow, given as the alpha of a `screen` blend.
   *
   * The glow was first laid on with `soft-light`, which is a gentle
   * wash that touches the middle tones and leaves the shadows alone.
   * It is also, by a long way, the most expensive blend a canvas can
   * do: four and a half milliseconds for one full-screen rectangle on
   * a software rasteriser, against one and a quarter for `screen`.
   * The strength was therefore measured against the old wash for each
   * of the three lights, and the picture is indistinguishable.
   */
  bloomAlpha: number;
  /** sky gradient stops */
  skyTop: string;
  skyMid: string;
  skyLow: string;
  /** ambient light colour of the scene */
  ambient: string;
  /** sun colour multiplying lit faces */
  sun: string;
  /** strength of the sun, 0..1 */
  sunStrength: number;
  /** water tint */
  waterTint: string;
  /** window interior glow */
  windowGlow: number;
  /** haze density */
  haze: number;
  /** global shadow strength */
  shadow: number;
  /** exposure lift */
  exposure: number;
}

export const LIGHTING: Record<LightingMood, LightProfile> = {
  morning: {
    grade: '#9fb6cf',
    gradeAlpha: 0.16,
    bloom: '#dfe9f2',
    bloomAlpha: 0.036,
    skyTop: '#7d9fbe',
    skyMid: '#b9c9d4',
    skyLow: '#e2e2d8',
    ambient: '#cdd9e4',
    sun: '#fff4dd',
    sunStrength: 0.72,
    waterTint: '#5b6d74',
    windowGlow: 0.06,
    haze: 0.72,
    shadow: 0.3,
    exposure: 1.0,
  },
  afternoon: {
    grade: '#f2e3c4',
    gradeAlpha: 0.09,
    bloom: '#fff3d8',
    bloomAlpha: 0.028,
    skyTop: '#6f9cc4',
    skyMid: '#a8c4d8',
    skyLow: '#dfe4de',
    ambient: '#e2e6e2',
    sun: '#fff6e2',
    sunStrength: 1.0,
    waterTint: '#54666e',
    windowGlow: 0.02,
    haze: 0.42,
    shadow: 0.42,
    exposure: 1.04,
  },
  golden: {
    grade: '#e79a4c',
    gradeAlpha: 0.2,
    bloom: '#ffc774',
    bloomAlpha: 0.056,
    skyTop: '#6b7fa4',
    skyMid: '#c3a184',
    skyLow: '#f0c184',
    ambient: '#e8c99b',
    sun: '#ffd79a',
    sunStrength: 0.94,
    waterTint: '#7d6248',
    windowGlow: 0.55,
    haze: 0.6,
    shadow: 0.5,
    exposure: 1.02,
  },
};

/* ------------------------------------------------------------------ *
 * Weather
 * ------------------------------------------------------------------ */

export type WeatherMood = 'clear' | 'overcast' | 'rain' | 'fog';

export interface WeatherProfile {
  skyTop: string;
  skyMid: string;
  skyLow: string;
  grade: string;
  gradeAlpha: number;
  saturation: number;
  /** rain density 0..1 */
  rain: number;
  /** fog 0..1 */
  fog: number;
  /** wet-surface reflectivity boost */
  wetness: number;
  cloudCover: number;
  cloudDark: string;
  waterTint: string;
}

export const WEATHER: Record<WeatherMood, WeatherProfile> = {
  clear: {
    skyTop: '#6f9cc4',
    skyMid: '#a8c4d8',
    skyLow: '#dfe4de',
    grade: '#f4e8cd',
    gradeAlpha: 0.07,
    saturation: 1,
    rain: 0,
    fog: 0.06,
    wetness: 0,
    cloudCover: 0.36,
    cloudDark: '#c8cfd4',
    waterTint: '#566a74',
  },
  overcast: {
    skyTop: '#7e8791',
    skyMid: '#a5adb2',
    skyLow: '#c3c6c2',
    grade: '#a9b2bb',
    gradeAlpha: 0.24,
    saturation: 0.78,
    rain: 0,
    fog: 0.2,
    wetness: 0.18,
    cloudCover: 0.92,
    cloudDark: '#8e959b',
    waterTint: '#5d6a70',
  },
  rain: {
    skyTop: '#616c78',
    skyMid: '#8a939a',
    skyLow: '#a9aea9',
    grade: '#8e9aa4',
    gradeAlpha: 0.3,
    saturation: 0.68,
    rain: 1,
    fog: 0.32,
    wetness: 0.85,
    cloudCover: 1,
    cloudDark: '#727a82',
    waterTint: '#505c63',
  },
  fog: {
    skyTop: '#9aa6ad',
    skyMid: '#b9c0c0',
    skyLow: '#d2d3cb',
    grade: '#c2c9c7',
    gradeAlpha: 0.34,
    saturation: 0.62,
    rain: 0,
    fog: 0.92,
    wetness: 0.22,
    cloudCover: 0.7,
    cloudDark: '#adb4b4',
    waterTint: '#6d787c',
  },
};

/* ------------------------------------------------------------------ *
 * Ground / landscape colours
 * ------------------------------------------------------------------ */

export const GROUND = {
  meadow: '#75805a',
  meadowAlt: '#65714c',
  pasture: '#7b8659',
  wheat: '#9c9168',
  hay: '#8e8656',
  clover: '#65794d',
  fallow: '#736a56',
  reed: '#7d8260',
  soil: '#61513f',
  dikeTop: '#7d8261',
  dikeSide: '#63674c',
  sand: '#9d9175',
  cobble: '#67625b',
  cobbleLight: '#787269',
  quayStone: '#777267',
  garden: '#5d7449',
  treeCanopy: '#485a3a',
  treeCanopyLight: '#586c41',
  treeTrunk: '#463a30',
  shadow: '#2f3a3a',
  /** the paved and trodden ground of the city */
  urban: '#4f4b45',
  urbanWarm: '#6d655a',
  /** bare earth, market squares and yards */
  earth: '#655d4f',
  /** pasture close to the town */
  orchard: '#68764a',
};

export const CROP_COLORS: Record<string, string> = {
  wheat: GROUND.wheat,
  clover: GROUND.clover,
  pasture: GROUND.pasture,
  hay: GROUND.hay,
  fallow: GROUND.fallow,
  reed: GROUND.reed,
  urban: GROUND.urban,
  earth: GROUND.earth,
  orchard: GROUND.orchard,
};
