import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../src/render/scene.ts', import.meta.url).pathname;
const src = readFileSync(file, 'utf8');
const lines = src.split('\n');

const start = lines.findIndex((l) => l.startsWith('  private buildStatic('));
const end = lines.findIndex((l) => l.startsWith('  private drawFields('));
if (start < 0 || end < 0) throw new Error('anchors not found');

const replacement = `  /**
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
  ): void {
    const w = this.world;
    const viewRadius = this.viewRadiusFor(width, height, zoom);
    this.setViewBounds(width, height, zoom, ox, oy, 46);

    const realCtx = this.ctx;
    const tStart = performance.now();

    /* ---- the layer below the water ---- */
    {
      const [canvas, cx] = this.layerCanvas(this.cacheBelow, width, height, dpr);
      this.cacheBelow = canvas;
      this.ctx = cx;
      cx.setTransform(zoom * dpr, 0, 0, zoom * dpr, ox * dpr, oy * dpr);
      this.drawGroundLayer(w, viewRadius, camX, camY, zoom, width, height, light, weather);
    }

    /* ---- the layer above the water ---- */
    {
      const [canvas, cx] = this.layerCanvas(this.cacheAbove, width, height, dpr);
      this.cacheAbove = canvas;
      this.ctx = cx;
      cx.setTransform(zoom * dpr, 0, 0, zoom * dpr, ox * dpr, oy * dpr);
      this.drawCityLayer(w, camX, camY, zoom, viewRadius, light);
    }

    this.ctx = realCtx;
    this.stats.cacheMs = performance.now() - tStart;
  }

  /** A cleared offscreen surface of the right size. */
  private layerCanvas(
    canvas: HTMLCanvasElement | null,
    width: number,
    height: number,
    dpr: number,
  ): [HTMLCanvasElement, CanvasRenderingContext2D] {
    let c = canvas;
    if (!c) {
      c = document.createElement('canvas');
    }
    if (c.width !== Math.ceil(width * dpr) || c.height !== Math.ceil(height * dpr)) {
      c.width = Math.ceil(width * dpr);
      c.height = Math.ceil(height * dpr);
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

    /* ---- the grain of the ground ----
     * A soft painterly wash over the whole surface, so that no part
     * of the landscape is ever a sheet of flat colour.
     */
    if (this.grain) {
      const pcx = (camX + camY) * C0;
      const pcy = (camX - camY) * C1;
      // the cache reaches a little beyond the window on every side,
      // so the wash has to cover all of it
      const hw = (width / zoom) * 0.55;
      const hh = (height / zoom) * 0.55;
      // keep the grain at a constant size on the screen
      const k = (170 / zoom) * this.grainScale;
      this.grain.setTransform(new DOMMatrix().scaleSelf(k, k));
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = this.grain;
      ctx.fillRect(pcx - hw, pcy - hh, hw * 2, hh * 2);
      ctx.globalAlpha = 1;
    }

    const tf = performance.now();
    this.drawFields(w, viewRadius, camX, camY, zoom);
    this.stats.fieldsMs = performance.now() - tf;
    const tr = performance.now();
    this.drawRoads(w, viewRadius, camX, camY, zoom);
    this.stats.roadsMs = performance.now() - tr;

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
   * The city: the shadows it throws on the ground and the buildings
   * themselves.
   */
  private drawCityLayer(
    w: World,
    camX: number,
    camY: number,
    zoom: number,
    viewRadius: number,
    light: (typeof LIGHTING)[LightingMood],
  ): void {
    const ts = performance.now();
    this.drawShadows(w, zoom, light);
    this.stats.shadowsMs = performance.now() - ts;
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
    /* Move the picture.  The copy is made with the 'copy' rule, so the
     * parts of the surface that the old picture did not cover become
     * empty rather than showing a ghost of it.
     */
    cx.save();
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.globalCompositeOperation = 'copy';
    cx.drawImage(canvas, shiftX, shiftY);
    cx.globalCompositeOperation = 'source-over';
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

`;

lines.splice(start, end - start, replacement);
writeFileSync(file, lines.join('\n'));
console.log(`replaced buildStatic: lines ${start + 1}..${end}`);
