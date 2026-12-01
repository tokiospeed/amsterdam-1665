/* ------------------------------------------------------------------ *
 * The engine
 *
 * Owns the canvas, the camera, the input model and the animation loop.
 * React only ever reads a snapshot; all per-frame work happens here on
 * a single requestAnimationFrame callback with no React re-render.
 * ------------------------------------------------------------------ */

import {
  C0,
  C1,
  C2,
  makeCamera,
  panByScreen,
  project,
  unproject,
  zoomAtPointer,
  type Camera,
  type Viewport,
} from './iso';
import { clamp, smoothstep } from './math';
import { SceneRenderer } from '../render/scene';
import type { LightingMood, WeatherMood } from '../world/materials';
import type { District, Landmark, World } from '../world/types';
import { Soundscape } from './audio';

export const MIN_ZOOM = 0.18;
export const MAX_ZOOM = 6.5;

/** The four progressive detail levels of the camera. */
export const ZOOM_LEVELS = [
  { id: 0, label: 'Region', zoom: 0.34 },
  { id: 1, label: 'District', zoom: 0.78 },
  { id: 2, label: 'Street', zoom: 1.9 },
  { id: 3, label: 'Close', zoom: 3.6 },
];

export interface IntroPhase {
  name: string;
  caption: string;
  fx: number;
  fy: number;
  zoom: number;
}

export const INTRO_PHASES: IntroPhase[] = [
  {
    name: 'The Land',
    caption: 'Low country, won from the sea',
    fx: 300,
    fy: -500,
    zoom: 0.3,
  },
  {
    name: 'The Old City',
    caption: 'The Oude Kerk, and streets older than the canals',
    fx: -70,
    fy: 440,
    zoom: 1.55,
  },
  {
    name: 'The Waterways',
    caption: 'A city built upon water',
    fx: -280,
    fy: 180,
    zoom: 0.72,
  },
  {
    name: 'Canal Houses',
    caption: 'Stepped, neck and bell gables',
    fx: -330,
    fy: -60,
    zoom: 2.1,
  },
  {
    name: 'The Harbour',
    caption: 'The IJ, and the fleet of a world trade',
    fx: -60,
    fy: 700,
    zoom: 0.88,
  },
  {
    name: 'The Zaan',
    caption: 'Windmills, sawmills and shipyards',
    fx: -1150,
    fy: 1250,
    zoom: 1.05,
  },
  {
    name: 'The Countryside',
    caption: 'Dikes, polders and the drained earth',
    fx: 900,
    fy: -650,
    zoom: 0.4,
  },
  {
    name: 'The Living City',
    caption: 'Amsterdam, 1665',
    fx: 0,
    fy: 300,
    zoom: 0.62,
  },
];

export interface EngineSnapshot {
  lighting: LightingMood;
  weather: WeatherMood;
  districtId: string;
  districtName: string;
  districtSubtitle: string;
  landmark: Landmark | null;
  hoverLandmark: Landmark | null;
  introActive: boolean;
  introPhase: number;
  introPhaseName: string;
  introPhaseCaption: string;
  introProgress: number;
  soundOn: boolean;
  volume: number;
  zoom: number;
  zoomLevel: number;
  fps: number;
  interacted: boolean;
  landmarks: Landmark[];
  districts: District[];
  canvasWidth: number;
  canvasHeight: number;
}

interface PointerRec {
  x: number;
  y: number;
}

const PHASE_SECONDS = 3.4;

/**
 * How long the introduction lasts, in seconds.
 *
 * The clock of the introduction is a wall clock and not the animation
 * clock: on a slow machine the animation delta is clamped so that the
 * water does not leap, and a clamped clock would stretch eight phases
 * of three and a half seconds into a minute and a half.  A viewer
 * should see the same eight chapters however fast the machine is.
 */
const INTRO_SECONDS = PHASE_SECONDS * 8;

export class Engine {
  readonly world: World;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private renderer: SceneRenderer;
  private cam: Camera;
  private vp: Viewport = { width: 1, height: 1 };
  private dpr = 1;
  private raf = 0;
  private time = 0;
  private lastTs = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fps = 60;
  private sound = new Soundscape();
  private reducedMotion = false;

  private listeners = new Set<() => void>();
  private snapshot: EngineSnapshot;

  /* input state */
  private pointers = new Map<number, PointerRec>();
  private dragging = false;
  private dragMoved = 0;
  private lastPointer: PointerRec | null = null;
  private pinchStart = 0;
  private pinchZoomStart = 1;
  private downAt = 0;

  /* intro */
  private introActive = false;
  private introPhase = 0;
  private introPhaseT = 0;
  private introCamFrom: Camera = makeCamera();
  private introCamTo: Camera = makeCamera();
  private introElapsed = 0;
  /** the wall clock at which the introduction began */
  private introStart = 0;

  /* view */
  private lighting: LightingMood = 'afternoon';
  private weather: WeatherMood = 'clear';
  private landmark: Landmark | null = null;
  private hover: Landmark | null = null;
  private districtId = 'canal';
  private soundOn = false;
  private volume = 0.55;
  private interacted = false;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.world = world;

    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.cam = makeCamera();
    this.renderer = new SceneRenderer(ctx, world, {
      lighting: this.lighting,
      weather: this.weather,
      phase: -1,
      phaseT: 1,
      reducedMotion: this.reducedMotion,
      dpr: 1,
    });

    const d = this.world.districts.find((x) => x.id === 'canal') ?? this.world.districts[0];
    this.districtId = d ? d.id : 'canal';

    this.snapshot = this.buildSnapshot();

    this.attachEvents();
    this.resize();
  }

  /* ---------------------------------------------------------------- *
   * Public API
   * ---------------------------------------------------------------- */

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getSnapshot = (): EngineSnapshot => this.snapshot;

  start(): void {
    this.lastTs = performance.now();
    const loop = (ts: number): void => {
      this.raf = requestAnimationFrame(loop);
      const raw = (ts - this.lastTs) / 1000;
      // The animation clock is clamped so that a long pause — a tab
      // put to sleep, a slow first frame — does not make the whole
      // city jump.  The frame counter needs the true interval, or it
      // would never report anything below twenty frames a second.
      const dt = Math.min(0.05, raw);
      this.lastTs = ts;
      this.time += dt;
      this.fpsAccum += Math.min(1, Math.max(0.0001, raw));
      this.fpsFrames++;
      if (this.fpsAccum > 0.5) {
        this.fps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
        this.pushSnapshot();
      }
      // A hidden tab is not watched: the picture is not drawn at all
      // while nobody is looking at it, which saves the battery and
      // keeps the clock from running on.
      if (document.hidden) return;
      this.update();
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.sound.dispose();
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  /**
   * Apply state encoded in the query string.  This makes a particular
   * view of the world shareable as a link.
   */
  applyUrlState(search: string): void {
    const p = new URLSearchParams(search);

    const light = p.get('light');
    if (light === 'morning' || light === 'afternoon' || light === 'golden') {
      this.lighting = light;
      this.renderer.setOptions({ lighting: light });
    }
    const weather = p.get('weather');
    if (weather === 'clear' || weather === 'overcast' || weather === 'rain' || weather === 'fog') {
      this.weather = weather;
      this.renderer.setOptions({ weather: weather });
    }

    const at = p.get('at');
    if (at) {
      const [x, y, z] = at.split(',').map(Number);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        this.cam = {
          fx: x,
          fy: y,
          zoom: Number.isFinite(z) && z > 0 ? clamp(z, MIN_ZOOM, MAX_ZOOM) : this.cam.zoom,
        };
        this.clampCamera();
      }
    }

    const view = p.get('view');
    if (view) {
      const d = this.world.districts.find((x) => x.id === view);
      if (d) {
        this.districtId = d.id;
        this.sound.setDistrict(d.id);
        if (!at) {
          this.cam = { fx: d.x, fy: d.y, zoom: clamp(d.zoom, MIN_ZOOM, MAX_ZOOM) };
          this.clampCamera();
        }
      }
    }

    const lm = p.get('lm');
    if (lm) {
      const l = this.world.landmarks.find((x) => x.id === lm);
      if (l) {
        this.landmark = l;
        this.districtId = l.district;
        if (!at && !view) {
          this.cam = { fx: l.x, fy: l.y, zoom: clamp(l.zoom, MIN_ZOOM, MAX_ZOOM) };
          this.clampCamera();
        }
      }
    }
    this.pushSnapshot();
  }

  /* ---- lighting & weather ---- */

  setLighting(mode: LightingMood): void {
    if (this.lighting === mode) return;
    this.lighting = mode;
    this.renderer.setOptions({ lighting: mode });
    this.pushSnapshot();
  }

  setWeather(mode: WeatherMood): void {
    if (this.weather === mode) return;
    this.weather = mode;
    this.renderer.setOptions({ weather: mode });
    this.pushSnapshot();
  }

  /* ---- sound ---- */

  async toggleSound(): Promise<void> {
    this.soundOn = !this.soundOn;
    await this.sound.setEnabled(this.soundOn);
    if (this.soundOn) this.sound.setDistrict(this.districtId);
    this.pushSnapshot();
  }

  setVolume(v: number): void {
    this.volume = clamp(v, 0, 1);
    this.sound.setVolume(this.volume);
    this.pushSnapshot();
  }

  /* ---- camera ---- */

  get camera(): Camera {
    return this.cam;
  }

  get viewport(): Viewport {
    return this.vp;
  }

  zoomIn(): void {
    this.applyZoom(this.cam.zoom * 1.55, this.vp.width / 2, this.vp.height / 2);
  }

  zoomOut(): void {
    this.applyZoom(this.cam.zoom / 1.55, this.vp.width / 2, this.vp.height / 2);
  }

  /** Full overview of the whole world. */
  resetView(): void {
    this.endIntro();
    const fit = this.fitZoom(this.world.bounds);
    this.animateTo({ fx: 0, fy: 100, zoom: fit });
    this.clearLandmark();
  }

  /** A wider view centred on the current district. */
  regionalView(): void {
    this.endIntro();
    const d = this.currentDistrict();
    if (!d) return;
    const z = clamp(d.zoom * 0.45, MIN_ZOOM, MAX_ZOOM);
    this.animateTo({ fx: d.x, fy: d.y, zoom: z });
  }

  /** The district framed at its intended reading zoom. */
  districtView(): void {
    this.endIntro();
    const d = this.currentDistrict();
    if (!d) return;
    this.animateTo({ fx: d.x, fy: d.y, zoom: clamp(d.zoom, MIN_ZOOM, MAX_ZOOM) });
  }

  focusDistrict(id: string): void {
    this.endIntro();
    const d = this.world.districts.find((x) => x.id === id);
    if (!d) return;
    this.districtId = id;
    this.sound.setDistrict(id);
    this.animateTo({ fx: d.x, fy: d.y, zoom: clamp(d.zoom, MIN_ZOOM, MAX_ZOOM) });
    this.pushSnapshot();
  }

  focusLandmark(l: Landmark): void {
    this.endIntro();
    this.landmark = l;
    this.districtId = l.district;
    this.sound.setDistrict(l.district);
    this.animateTo({ fx: l.x, fy: l.y, zoom: clamp(l.zoom, MIN_ZOOM, MAX_ZOOM) });
    this.pushSnapshot();
  }

  clearLandmark(): void {
    if (!this.landmark) return;
    this.landmark = null;
    this.pushSnapshot();
  }

  /** Move the camera to a world point without changing zoom much. */
  moveTo(x: number, y: number, zoom?: number): void {
    this.endIntro();
    this.animateTo({
      fx: x,
      fy: y,
      zoom: zoom ?? this.cam.zoom,
    });
  }

  /* ---- intro ---- */

  startIntro(): void {
    if (this.reducedMotion) {
      this.renderer.setOptions({ phase: -1, phaseT: 1 });
      this.cam = { fx: 0, fy: 300, zoom: 0.62 };
      this.pushSnapshot();
      return;
    }
    this.introActive = true;
    this.introPhase = 0;
    this.introPhaseT = 0;
    this.introElapsed = 0;
    this.introStart = performance.now();
    this.introCamFrom = { ...this.cam };
    this.introCamTo = this.phaseCamera(0);
    this.renderer.setOptions({ phase: 0, phaseT: 0 });
    this.pushSnapshot();
  }

  skipIntro(): void {
    this.endIntro();
  }

  private endIntro(): void {
    if (!this.introActive) return;
    this.introActive = false;
    this.renderer.setOptions({ phase: -1, phaseT: 1 });
    this.pushSnapshot();
  }

  private phaseCamera(i: number): Camera {
    const p = INTRO_PHASES[clamp(i, 0, INTRO_PHASES.length - 1)];
    return { fx: p.fx, fy: p.fy, zoom: p.zoom };
  }

  /* ---------------------------------------------------------------- *
   * Frame update
   * ---------------------------------------------------------------- */

  private update(): void {
    if (this.introActive) {
      /* The introduction runs on the wall clock, so that it lasts the
       * same twenty-seven seconds whether the machine draws fifteen
       * frames a second or sixty.
       */
      this.introElapsed = (performance.now() - this.introStart) / 1000;
      const dur = PHASE_SECONDS;
      const idx = Math.min(INTRO_PHASES.length - 1, Math.floor(this.introElapsed / dur));
      const t = clamp((this.introElapsed - idx * dur) / dur, 0, 1);
      if (this.introElapsed >= INTRO_SECONDS) this.introElapsed = INTRO_SECONDS;

      if (idx !== this.introPhase) {
        this.introPhase = idx;
        this.introCamFrom = { ...this.cam };
        this.introCamTo = this.phaseCamera(idx);
        this.renderer.setOptions({ phase: idx, phaseT: 0 });
        this.pushSnapshot();
      }
      this.introPhaseT = t;

      // ease the camera toward the phase target
      const e = smoothstep(clamp(t * 1.35, 0, 1));
      const from = this.introCamFrom;
      const to = this.introCamTo;
      this.cam = {
        fx: from.fx + (to.fx - from.fx) * e,
        fy: from.fy + (to.fy - from.fy) * e,
        zoom: from.zoom + (to.zoom - from.zoom) * e,
      };
      this.renderer.setOptions({ phase: idx, phaseT: t });

      if (this.introElapsed >= dur * INTRO_PHASES.length) {
        this.endIntro();
        this.cam = this.phaseCamera(INTRO_PHASES.length - 1);
      }
    }

    // keep the focus point inside the world
    this.clampCamera();

    // smooth camera flights
    if (this.camAnim) this.stepCameraAnim();

    /* The name at the foot of the screen follows the camera.  A visitor
     * who has panned from the Dam to the harbour is in the harbour,
     * and the label should say so; the change is made only when the
     * district really changes, so that the screen is not redrawn on
     * every frame of a drag.
     */
    if (!this.introActive && !this.landmark) {
      const d = this.districtAt(this.cam.fx, this.cam.fy);
      if (d && d.id !== this.districtId) {
        this.districtId = d.id;
        this.sound.setDistrict(d.id);
        this.pushSnapshot();
      }
    }
  }

  private draw(): void {
    this.renderer.render(
      this.vp.width,
      this.vp.height,
      this.cam.fx,
      this.cam.fy,
      this.cam.zoom,
      this.time,
    );
  }

  private clampCamera(): void {
    const b = this.world.bounds;
    const margin = 400;
    const c = this.cam;
    c.fx = clamp(c.fx, b.minX - margin, b.maxX + margin);
    c.fy = clamp(c.fy, b.minY - margin, b.maxY + margin);
    c.zoom = clamp(c.zoom, MIN_ZOOM, MAX_ZOOM);
  }

  private fitZoom(bounds: { minX: number; minY: number; maxX: number; maxY: number }): number {
    const w = (bounds.maxX - bounds.minX + (bounds.maxY - bounds.minY)) * C0;
    const h = (bounds.maxX - bounds.minX + (bounds.maxY - bounds.minY)) * C1;
    return clamp(Math.min(this.vp.width / Math.max(1, w), this.vp.height / Math.max(1, h)), MIN_ZOOM, MAX_ZOOM);
  }

  /** Smooth camera flight. */
  private camAnim: {
    from: Camera;
    to: Camera;
    t: number;
    dur: number;
    /** the wall clock at which the flight began */
    start: number;
  } | null = null;

  private animateTo(target: Camera): void {
    this.camAnim = {
      from: { ...this.cam },
      to: target,
      t: 0,
      dur: this.reducedMotion ? 0.01 : 1.15,
      start: performance.now(),
    };
  }

  private stepCameraAnim(): void {
    if (!this.camAnim) return;
    /* The flight is timed on the wall clock and not on the animation
     * delta: the delta is clamped so that the water does not leap
     * after a pause, and a clamped clock would stretch a flight of a
     * second into five on a slow machine.  The viewer asked for a
     * place; they should be there when they expected to be.
     */
    const anim = this.camAnim;
    anim.t = Math.min(1, (performance.now() - anim.start) / (anim.dur * 1000));
    const e = anim.t < 0.5
      ? 4 * anim.t ** 3
      : 1 - Math.pow(-2 * anim.t + 2, 3) / 2;
    const { from, to } = anim;
    this.cam = {
      fx: from.fx + (to.fx - from.fx) * e,
      fy: from.fy + (to.fy - from.fy) * e,
      zoom: from.zoom + (to.zoom - from.zoom) * e,
    };
    this.clampCamera();
    if (anim.t >= 1) this.camAnim = null;
  }

  /* ---------------------------------------------------------------- *
   * Input
   * ---------------------------------------------------------------- */

  private attachEvents(): void {
    window.addEventListener('resize', this.onResize);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  /**
   * A tab that is put away is not watched: the picture is not drawn and
   * the introduction pauses where it was, rather than running on
   * without anybody to see it.
   */
  private onVisibility = (): void => {
    if (!document.hidden && this.introActive) {
      this.introStart = performance.now() - this.introElapsed * 1000;
    }
  };

  private onResize = (): void => {
    this.resize();
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.vp.width = w;
    this.vp.height = h;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.renderer.setOptions({ dpr: this.dpr });
    this.pushSnapshot();
  }

  private localPoint(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = this.localPoint(e);
    const factor = Math.exp(-e.deltaY * 0.0016);
    const target = clamp(this.cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    this.applyZoom(target, p.x, p.y);
  };

  private applyZoom(target: number, sx: number, sy: number): void {
    this.endIntro();
    this.camAnim = null;
    this.cam = zoomAtPointer(this.cam, this.vp, sx, sy, target);
    this.clampCamera();
    this.interacted = true;
    this.pushSnapshot();
  }

  private onPointerDown = (e: PointerEvent): void => {
    const p = this.localPoint(e);
    this.pointers.set(e.pointerId, p);
    this.canvas.setPointerCapture?.(e.pointerId);

    // first gesture: allow the audio context to start
    if (!this.soundOn) {
      void this.sound.setEnabled(false);
    }

    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchZoomStart = this.cam.zoom;
      this.dragging = false;
      return;
    }

    this.dragging = true;
    this.dragMoved = 0;
    this.downAt = performance.now();
    this.lastPointer = p;
  };

  private onPointerMove = (e: PointerEvent): void => {
    const p = this.localPoint(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);

    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchStart > 0) {
        const target = clamp(this.pinchZoomStart * (d / this.pinchStart), MIN_ZOOM, MAX_ZOOM);
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        this.applyZoom(target, cx, cy);
      }
      return;
    }

    if (!this.dragging || !this.lastPointer) {
      this.updateHover(p);
      return;
    }

    const dx = p.x - this.lastPointer.x;
    const dy = p.y - this.lastPointer.y;
    this.lastPointer = p;
    this.dragMoved += Math.abs(dx) + Math.abs(dy);

    if (this.dragMoved > 4) {
      this.endIntro();
      this.camAnim = null;
      this.cam = panByScreen(this.cam, this.vp, dx, dy);
      this.clampCamera();
      this.interacted = true;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const wasDown = this.dragging;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchStart = 0;
    if (!wasDown) return;
    this.dragging = false;
    this.lastPointer = null;

    if (this.dragMoved <= 5 && performance.now() - this.downAt < 700) {
      const p = this.localPoint(e);
      this.handleClick(p.x, p.y);
    }
  };

  private onDoubleClick = (e: MouseEvent): void => {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.applyZoom(clamp(this.cam.zoom * 2, MIN_ZOOM, MAX_ZOOM), x, y);
  };

  private updateHover(p: { x: number; y: number }): void {
    const hit = this.pick(p.x, p.y);
    const id = hit?.id ?? null;
    if (id !== (this.hover?.id ?? null)) {
      this.hover = hit;
      this.canvas.style.cursor = hit ? 'pointer' : 'grab';
      this.pushSnapshot();
    }
  }

  private handleClick(x: number, y: number): void {
    const hit = this.pick(x, y);
    if (hit) {
      this.focusLandmark(hit);
      return;
    }
    // otherwise select the district under the cursor
    const g = { x: 0, y: 0 };
    unproject(this.cam, this.vp, x, y, 0, g);
    const d = this.districtAt(g.x, g.y);
    if (d) {
      this.districtId = d.id;
      this.sound.setDistrict(d.id);
      this.pushSnapshot();
    }
    if (this.landmark) {
      this.landmark = null;
      this.pushSnapshot();
    }
  }

  /** Find a landmark whose screen position is near the pointer. */
  private pick(sx: number, sy: number): Landmark | null {
    let best: Landmark | null = null;
    let bestD = 72;
    const p = { x: 0, y: 0 };
    for (const l of this.world.landmarks) {
      project(this.cam, this.vp, l.x, l.y, 0, p);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return best;
  }

  private districtAt(x: number, y: number): District | null {
    let best: District | null = null;
    let bestD = Infinity;
    for (const d of this.world.districts) {
      const dd = Math.hypot(d.x - x, d.y - y);
      const score = dd / Math.max(60, d.radius);
      if (score < bestD) {
        bestD = score;
        best = d;
      }
    }
    return bestD <= 1.4 ? best : null;
  }

  private currentDistrict(): District | undefined {
    return this.world.districts.find((d) => d.id === this.districtId);
  }

  /* ---------------------------------------------------------------- */

  private buildSnapshot(): EngineSnapshot {
    const d = this.currentDistrict();
    const phase = INTRO_PHASES[this.introPhase] ?? INTRO_PHASES[0];
    return {
      lighting: this.lighting,
      weather: this.weather,
      districtId: this.districtId,
      districtName: d?.name ?? 'Amsterdam',
      districtSubtitle: d?.subtitle ?? '',
      landmark: this.landmark,
      hoverLandmark: this.hover,
      introActive: this.introActive,
      introPhase: this.introPhase,
      introPhaseName: phase.name,
      introPhaseCaption: phase.caption,
      introProgress:
        (this.introPhase + this.introPhaseT) / INTRO_PHASES.length,
      soundOn: this.soundOn,
      volume: this.volume,
      zoom: this.cam.zoom,
      zoomLevel: this.zoomLevel(),
      fps: this.fps,
      interacted: this.interacted,
      landmarks: this.world.landmarks,
      districts: this.world.districts,
      canvasWidth: this.vp.width,
      canvasHeight: this.vp.height,
    };
  }

  private zoomLevel(): number {
    const z = this.cam.zoom;
    if (z < 0.52) return 0;
    if (z < 1.45) return 1;
    if (z < 2.8) return 2;
    return 3;
  }

  private pushSnapshot(): void {
    this.snapshot = this.buildSnapshot();
    for (const l of this.listeners) l();
  }
}

/* ------------------------------------------------------------------ */

export const CAMERA_CONSTANTS = { C0, C1, C2 };
