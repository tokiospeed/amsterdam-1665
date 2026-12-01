import { C0, C1, C2 } from '../core/iso';
import type { Vec2 } from '../core/vec';

export const pX = (x: number, y: number) => (x + y) * C0;
export const pY = (x: number, y: number, z: number) => (x - y) * C1 - z * C2;

export interface ScreenPt {
  x: number;
  y: number;
}

export interface FigureStyle {
  coat: string;
  coatDark: string;
  skin: string;
  hat: string;
  accent: string;
}

/**
 * Draw a crowd of citizens at once.
 *
 * A distant citizen is a single dark mark, and a mark of its own is a
 * separate draw call; a street of six hundred of them was six hundred
 * calls.  Gathered into two paths — the bodies and the heads — the
 * whole crowd costs two.
 */
export function drawFigureBatch(
  ctx: CanvasRenderingContext2D,
  figures: readonly {
    x: number;
    y: number;
    h: number;
  }[],
  zoom: number,
  ox: number,
  oy: number,
  st: FigureStyle,
  detail: number,
): void {
  const bodies = new Path2D();
  const heads = new Path2D();
  const px = zoom;
  for (const f of figures) {
    const gx = pX(f.x, f.y) * px + ox;
    const gy = pY(f.x, f.y, 0) * px + oy;
    if (gx < -40 || gx > 4000 || gy < -40 || gy > 4000) continue;
    const h = f.h;
    if (detail < 0) {
      const mw = Math.max(1, h * 0.3 * px);
      const mh = Math.max(1.4, h * px);
      bodies.rect(gx - mw * 0.5, gy - mh, mw, mh);
      continue;
    }
    const w = h * 0.26;
    const bodyH = h * 0.56;
    const legH = h * 0.36;
    const headR = h * 0.088;
    const sw = Math.max(0.9, w * 0.95 * px);
    const sh = Math.max(1.2, (legH + bodyH) * px);
    bodies.moveTo(gx - sw * 0.5, gy);
    bodies.lineTo(gx - sw * 0.42, gy - sh);
    bodies.lineTo(gx + sw * 0.42, gy - sh);
    bodies.lineTo(gx + sw * 0.5, gy);
    bodies.closePath();
    const r = Math.max(0.7, headR * px);
    // an arc continues the subpath it is given: the head is stated
    // from its own first point, or it is joined to the shoulders
    heads.moveTo(gx + r, gy - sh - r);
    heads.arc(gx, gy - sh - r, r, 0, Math.PI * 2);
  }
  ctx.fillStyle = detail < 0 ? st.coatDark : st.coat;
  ctx.fill(bodies);
  if (detail === 0) {
    ctx.fillStyle = st.skin;
    ctx.fill(heads);
  }
}

/**
 * Historical citizens are drawn as articulated silhouettes: torso,
 * head, two arms, two legs, with the stride driven by the animation
 * phase.  At long range the body reads as a person; close up the
 * clothing, hat and carried load remain legible.
 *
 * The `detail` argument carries three grades, because at a distance a
 * citizen is two pixels tall and a full articulated body would cost
 * seven times as much as the mark it produces:
 *
 *   1 — the whole figure, with arms, legs, hat and load
 *   0 — a plain silhouette: a coat and a head
 *  -1 — a single mark on the ground
 */
export function drawFigure(
  ctx: CanvasRenderingContext2D,
  f: {
    x: number;
    y: number;
    rot: number;
    h: number;
    role: string;
    phase: number;
    speed: number;
    carry?: string;
  },
  zoom: number,
  ox: number,
  oy: number,
  time: number,
  st: FigureStyle,
  detail: number,
): void {
  const walk = time * f.speed * 2.4 + f.phase;
  const stride = Math.sin(walk) * 0.32;
  const bob = Math.abs(Math.cos(walk)) * 0.03 * f.h;
  const h = f.h;
  const w = h * 0.26;

  // ground position
  const gx = pX(f.x, f.y) * zoom + ox;
  const gy = pY(f.x, f.y, 0) * zoom + oy;
  if (gx < -40 || gx > 4000 || gy < -40 || gy > 4000) return;

  const px = zoom;
  const bodyH = h * 0.56;
  const legH = h * 0.36;
  const headR = h * 0.088;

  /* ---- the mark ----
   * Seen from the far side of the city a citizen is no more than a
   * dark stroke on the pavement.  One rectangle costs a fraction of a
   * body and looks the same.
   */
  if (detail < 0) {
    const mw = Math.max(1, h * 0.3 * px);
    const mh = Math.max(1.4, h * px);
    ctx.fillStyle = st.coatDark;
    ctx.fillRect(gx - mw * 0.5, gy - mh, mw, mh);
    return;
  }

  /* ---- the silhouette ---- */
  if (detail === 0) {
    const sw = Math.max(0.9, w * 0.95 * px);
    const sh = Math.max(1.2, (legH + bodyH) * px);
    ctx.fillStyle = st.coat;
    ctx.beginPath();
    ctx.moveTo(gx - sw * 0.5, gy);
    ctx.lineTo(gx - sw * 0.42, gy - sh);
    ctx.lineTo(gx + sw * 0.42, gy - sh);
    ctx.lineTo(gx + sw * 0.5, gy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = st.skin;
    ctx.beginPath();
    ctx.arc(gx, gy - sh - headR * px, Math.max(0.7, headR * px), 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.save();
  ctx.translate(gx, gy - bob * px);
  const facing = Math.cos(f.rot - 0.7);
  ctx.scale(facing >= 0 ? 1 : -1, 1);

  const coat = st.coat;
  const coatDark = st.coatDark;

  // legs
  ctx.strokeStyle = coatDark;
  ctx.lineWidth = Math.max(1, w * 0.42 * px);
  ctx.lineCap = 'round';
  const legSpread = w * 0.42;
  ctx.beginPath();
  ctx.moveTo(-legSpread * px, -legH * px);
  ctx.lineTo((-legSpread + stride * w) * px, 0);
  ctx.moveTo(legSpread * px, -legH * px);
  ctx.lineTo((legSpread - stride * w) * px, 0);
  ctx.stroke();

  // torso / coat
  ctx.fillStyle = coat;
  ctx.beginPath();
  const shoulderY = -(legH + bodyH) * px;
  const hipY = -legH * px;
  ctx.moveTo(-w * 0.55 * px, shoulderY);
  ctx.quadraticCurveTo(-w * 0.62 * px, hipY - bodyH * 0.3 * px, -w * 0.48 * px, hipY);
  ctx.lineTo(w * 0.48 * px, hipY);
  ctx.quadraticCurveTo(w * 0.62 * px, hipY - bodyH * 0.3 * px, w * 0.55 * px, shoulderY);
  ctx.closePath();
  ctx.fill();

  // arm swing
  ctx.strokeStyle = coat;
  ctx.lineWidth = Math.max(1, w * 0.32 * px);
  ctx.beginPath();
  ctx.moveTo(-w * 0.5 * px, shoulderY + h * 0.03 * px);
  ctx.lineTo((-w * 0.62 - stride * w * 0.5) * px, (hipY - h * 0.04) * px);
  ctx.moveTo(w * 0.5 * px, shoulderY + h * 0.03 * px);
  ctx.lineTo((w * 0.62 + stride * w * 0.5) * px, (hipY - h * 0.04) * px);
  ctx.stroke();

  // head
  ctx.fillStyle = st.skin;
  ctx.beginPath();
  ctx.arc(0, shoulderY - headR * px, headR * px, 0, Math.PI * 2);
  ctx.fill();

  // hat — broad-brimmed for most roles, cap for clergy, bare for workers
  ctx.fillStyle = st.hat;
  const hatY = shoulderY - headR * px;
  if (f.role === 'clergyman' || f.role === 'official') {
    ctx.beginPath();
    ctx.ellipse(0, hatY - headR * 0.3 * px, headR * 1.5 * px, headR * 0.42 * px, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, hatY - headR * 0.8 * px, headR * 0.85 * px, headR * 0.5 * px, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (f.role === 'dockworker' || f.role === 'carpenter' || f.role === 'farmer') {
    ctx.beginPath();
    ctx.ellipse(0, hatY - headR * 0.35 * px, headR * 1.05 * px, headR * 0.38 * px, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.ellipse(0, hatY - headR * 0.2 * px, headR * 1.45 * px, headR * 0.35 * px, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, hatY - headR * 0.65 * px, headR * 0.8 * px, headR * 0.5 * px, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // carried load
  if (f.carry && f.carry !== 'none' && detail > 0) {
    ctx.fillStyle = st.accent;
    const cx = w * 0.85 * px;
    const cy = (hipY - h * 0.12) * px;
    if (f.carry === 'basket') {
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.36 * px, w * 0.26 * px, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (f.carry === 'barrel') {
      ctx.fillRect(cx - w * 0.26 * px, cy - w * 0.4 * px, w * 0.52 * px, w * 0.6 * px);
    } else {
      ctx.fillRect(cx - w * 0.34 * px, cy - w * 0.32 * px, w * 0.68 * px, w * 0.5 * px);
    }
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */

export interface VehicleStyle {
  body: string;
  bodyDark: string;
  wheel: string;
  horse: string;
  cloth: string;
}

export function drawVehicle(
  ctx: CanvasRenderingContext2D,
  v: {
    x: number;
    y: number;
    rot: number;
    kind: string;
    phase: number;
    speed: number;
  },
  zoom: number,
  ox: number,
  oy: number,
  time: number,
  st: VehicleStyle,
  detail: number,
): void {
  const gx = pX(v.x, v.y) * zoom + ox;
  const gy = pY(v.x, v.y, 0) * zoom + oy;
  if (gx < -200 || gx > 4000 || gy < -200 || gy > 4000) return;

  const s = zoom;
  const walk = time * v.speed * 3 + v.phase;
  const roll = walk;
  const cartW = v.kind === 'wagon' ? 2.3 : 1.5;
  const cartL = v.kind === 'wagon' ? 3.4 : 2.2;
  const hasHorse = v.kind === 'cart' || v.kind === 'wagon';

  ctx.save();
  ctx.translate(gx, gy);
  // orient the cart along the street direction, flattened to the ground
  const ang = Math.atan2(
    (v.y + Math.sin(v.rot) * 0) * 0 + Math.sin(v.rot) * 0,
    0,
  );
  void ang;

  // Draw in a local frame: x = along the vehicle, y = across, z = up.
  const c = Math.cos(v.rot);
  const sn = Math.sin(v.rot);
  const T = (lx: number, ly: number, z: number): Vec2 => {
    const wx = v.x + lx * c - ly * sn;
    const wy = v.y + lx * sn + ly * c;
    return { x: pX(wx, wy) * zoom + ox - gx, y: pY(wx, wy, z) * zoom + oy - gy };
  };

  const bedY = 0.55;
  // bed
  const bed: Vec2[] = [T(-cartL / 2, -cartW / 2, bedY), T(cartL / 2, -cartW / 2, bedY), T(cartL / 2, cartW / 2, bedY), T(-cartL / 2, cartW / 2, bedY)];
  ctx.beginPath();
  ctx.moveTo(bed[0].x, bed[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(bed[i].x, bed[i].y);
  ctx.closePath();
  ctx.fillStyle = st.body;
  ctx.fill();

  // side boards
  const side: Vec2[] = [T(-cartL / 2, -cartW / 2, bedY), T(cartL / 2, -cartW / 2, bedY), T(cartL / 2, -cartW / 2, bedY + 0.5), T(-cartL / 2, -cartW / 2, bedY + 0.5)];
  ctx.beginPath();
  ctx.moveTo(side[0].x, side[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(side[i].x, side[i].y);
  ctx.closePath();
  ctx.fillStyle = st.bodyDark;
  ctx.fill();

  // wheels
  const wheelR = cartW * 0.42;
  const drawWheel = (lx: number) => {
    const p = T(lx, -cartW / 2, wheelR);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, Math.max(1, wheelR * s * 0.9), Math.max(1, wheelR * s * 0.9), 0, 0, Math.PI * 2);
    ctx.strokeStyle = st.wheel;
    ctx.lineWidth = Math.max(1, 0.14 * s);
    ctx.stroke();
    if (detail > 0) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(roll);
      ctx.strokeStyle = st.wheel;
      ctx.lineWidth = Math.max(0.5, 0.06 * s);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * wheelR * s * 0.85, Math.sin(a) * wheelR * s * 0.85);
        ctx.stroke();
      }
      ctx.restore();
    }
  };
  drawWheel(-cartL * 0.28);
  drawWheel(cartL * 0.3);

  if (hasHorse) {
    // horse in front of the cart
    const hx = cartL / 2 + 1.5;
    const bodyPts = [T(hx - 0.9, -0.3, 0.95), T(hx + 0.8, -0.3, 1.0), T(hx + 0.8, 0.3, 1.0), T(hx - 0.9, 0.3, 0.95)];
    ctx.beginPath();
    ctx.moveTo(bodyPts[0].x, bodyPts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(bodyPts[i].x, bodyPts[i].y);
    ctx.closePath();
    ctx.fillStyle = st.horse;
    ctx.fill();

    // neck and head
    const n1 = T(hx + 0.7, -0.2, 1.55);
    const n2 = T(hx + 1.35, -0.15, 1.7);
    ctx.strokeStyle = st.horse;
    ctx.lineWidth = Math.max(1, 0.32 * s);
    ctx.beginPath();
    ctx.moveTo(n1.x, n1.y);
    ctx.lineTo(n2.x, n2.y);
    ctx.stroke();

    // legs
    ctx.lineWidth = Math.max(1, 0.13 * s);
    ctx.strokeStyle = st.horse;
    for (let i = 0; i < 4; i++) {
      const lx = hx - 0.6 + (i > 1 ? 1.0 : 0);
      const off = i % 2 === 0 ? -0.22 : 0.22;
      const swing = Math.sin(walk + i * 1.3) * 0.24;
      const p0 = T(lx, off, 0.95);
      const p1 = T(lx + swing, off, 0);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */

export interface TreeStyle {
  canopy: string;
  canopyLight: string;
  canopyDark: string;
  trunk: string;
}

/**
 * A tree.  Three grades again: the full layered canopy, a trunk with a
 * single mass of leaves, and — from a distance — the mass alone.
 */
export function drawTree(
  ctx: CanvasRenderingContext2D,
  t: { x: number; y: number; r: number; h: number; kind: string; seed: number },
  zoom: number,
  ox: number,
  oy: number,
  wind: number,
  st: TreeStyle,
  detail: number,
): void {
  const gx = pX(t.x, t.y) * zoom + ox;
  const gy = pY(t.x, t.y, 0) * zoom + oy;
  if (gx < -120 || gx > 4000 || gy < -120 || gy > 4000) return;

  const r = t.r * zoom;
  const h = t.h * zoom;
  const sway = Math.sin(wind * 0.7 + t.seed * 0.13) * (0.02 + t.h * 0.002);

  /* ---- the mass of leaves alone ----
   * At the far end of the view a tree is a green dab; the trunk is
   * below one pixel and costs a quadratic curve to draw.
   */
  if (detail < 0) {
    ctx.fillStyle = st.canopy;
    ctx.beginPath();
    ctx.ellipse(gx + sway * h, gy - h * 0.7, r * 0.9, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // trunk
  ctx.strokeStyle = st.trunk;
  ctx.lineWidth = Math.max(1, r * 0.13);
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.quadraticCurveTo(gx + sway * h * 0.3, gy - h * 0.5, gx + sway * h, gy - h * 0.78);
  ctx.stroke();

  if (detail <= 0) {
    // distant canopy as a soft mass
    ctx.fillStyle = st.canopy;
    ctx.beginPath();
    ctx.ellipse(gx + sway * h, gy - h * 0.78, r * 1.05, r * 0.82, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // layered canopy blobs
  const blobs = t.kind === 'pine' ? 3 : 6;
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + t.seed * 0.37;
    const rr = r * (t.kind === 'willow' ? 0.62 : 0.55);
    const bx = gx + sway * h + Math.cos(a) * r * 0.55;
    const by = gy - h * 0.76 + Math.sin(a) * r * 0.32;
    ctx.fillStyle = i % 3 === 0 ? st.canopyLight : i % 3 === 1 ? st.canopy : st.canopyDark;
    ctx.beginPath();
    ctx.ellipse(bx, by, rr, rr * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (t.kind === 'willow') {
    // drooping branches
    ctx.strokeStyle = st.canopyDark;
    ctx.lineWidth = Math.max(0.6, r * 0.07);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + t.seed * 0.2;
      const sx = gx + sway * h + Math.cos(a) * r * 0.7;
      const sy = gy - h * 0.7 + Math.sin(a) * r * 0.3;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + Math.cos(a) * r * 0.2, sy + r * 0.5, sx + Math.cos(a) * r * 0.1, sy + r * 0.9);
      ctx.stroke();
    }
  }
  if (t.kind === 'pine') {
    ctx.fillStyle = st.canopyDark;
    ctx.beginPath();
    ctx.moveTo(gx + sway * h, gy - h * 1.15);
    ctx.lineTo(gx + sway * h + r * 0.55, gy - h * 0.62);
    ctx.lineTo(gx + sway * h - r * 0.55, gy - h * 0.62);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Draw a stand of trees at once.
 *
 * There are more than four thousand trees in the world, and a tree seen
 * from the far side of the polders is a green dab two pixels across.
 * Drawn one at a time that was four thousand fill calls; gathered into
 * a single path it is one.  The trunks, which are a quadratic curve
 * apiece, are gathered into a second.
 */
export function drawTreeBatch(
  ctx: CanvasRenderingContext2D,
  trees: readonly {
    x: number;
    y: number;
    r: number;
    h: number;
    kind: string;
    seed: number;
  }[],
  zoom: number,
  ox: number,
  oy: number,
  wind: number,
  st: TreeStyle,
  detail: number,
): void {
  const canopy = new Path2D();
  const trunks = new Path2D();
  let anyTrunk = false;
  let widest = 0;

  for (const t of trees) {
    const gx = pX(t.x, t.y) * zoom + ox;
    const gy = pY(t.x, t.y, 0) * zoom + oy;
    if (gx < -120 || gx > 4000 || gy < -120 || gy > 4000) continue;
    const r = t.r * zoom;
    const h = t.h * zoom;
    const sway = Math.sin(wind * 0.7 + t.seed * 0.13) * (0.02 + t.h * 0.002);

    if (detail < 0) {
      // The mass of leaves alone.  A canopy less than a couple of
      // pixels across is a square as far as the eye is concerned, and
      // a square is a great deal cheaper to fill than an ellipse.
      const rx = r * 0.9;
      const ry = r * 0.72;
      const cx = gx + sway * h;
      const cy = gy - h * 0.7;
      if (rx < 1.6) {
        canopy.rect(cx - rx, cy - ry, rx * 2, ry * 2);
      } else {
        // an ellipse continues the subpath it is given, so the start
        // of each one is stated first: otherwise the canopies are
        // joined to one another by long lines, and the fill rule
        // gathers the whole wood into a single green wedge
        canopy.moveTo(cx + rx, cy);
        canopy.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      }
      continue;
    }

    trunks.moveTo(gx, gy);
    trunks.quadraticCurveTo(gx + sway * h * 0.3, gy - h * 0.5, gx + sway * h, gy - h * 0.78);
    anyTrunk = true;
    if (r * 0.13 > widest) widest = r * 0.13;
    const cx = gx + sway * h;
    const cy = gy - h * 0.78;
    canopy.moveTo(cx + r * 1.05, cy);
    canopy.ellipse(cx, cy, r * 1.05, r * 0.82, 0, 0, Math.PI * 2);
  }

  if (anyTrunk) {
    ctx.strokeStyle = st.trunk;
    ctx.lineWidth = Math.max(1, widest);
    ctx.stroke(trunks);
  }
  ctx.fillStyle = st.canopy;
  ctx.fill(canopy);
}

/* ------------------------------------------------------------------ */

export interface StallStyle {
  post: string;
  board: string;
  cloth: string;
  clothDark: string;
  goods: string;
}

const STALL_HUES: [string, string][] = [
  ['#9c4436', '#7a3229'],
  ['#a8813c', '#84612c'],
  ['#5c7350', '#44583c'],
  ['#4e6274', '#3a4a59'],
];

/**
 * A market stall: four poles, a trestle board of goods and a striped
 * canvas awning that bellies a little in the breeze.
 */
export function drawStall(
  ctx: CanvasRenderingContext2D,
  s: {
    x: number;
    y: number;
    rot: number;
    w: number;
    d: number;
    hue: number;
  },
  zoom: number,
  ox: number,
  oy: number,
  time: number,
  st: StallStyle,
): void {
  const gx = pX(s.x, s.y) * zoom + ox;
  const gy = pY(s.x, s.y, 0) * zoom + oy;
  if (gx < -160 || gx > 4200 || gy < -160 || gy > 4200) return;

  const T = (lx: number, ly: number, z: number): Vec2 => {
    const c = Math.cos(s.rot);
    const sn = Math.sin(s.rot);
    const wx = s.x + lx * c - ly * sn;
    const wy = s.y + lx * sn + ly * c;
    return { x: pX(wx, wy) * zoom + ox, y: pY(wx, wy, z) * zoom + oy };
  };

  const postH = 2.5;
  const hw = s.w;
  const hd = s.d;

  // the four poles
  ctx.strokeStyle = st.post;
  ctx.lineWidth = Math.max(1, 0.14 * zoom);
  ctx.lineCap = 'round';
  for (const [lx, ly] of [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ] as const) {
    const a = T(lx, ly, 0);
    const b = T(lx, ly, postH);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // the awning: a shallow canopy, its edge lifting in the breeze
  const [cloth, clothDark] = STALL_HUES[s.hue % STALL_HUES.length];
  const ridge = postH + 0.55;
  const corners: Vec2[] = [
    T(-hw - 0.35, -hd - 0.35, postH - 0.12),
    T(hw + 0.35, -hd - 0.35, postH - 0.12),
    T(hw + 0.35, hd + 0.35, postH - 0.12),
    T(-hw - 0.35, hd + 0.35, postH - 0.12),
  ];
  const gust = Math.sin(time * 1.1 + s.x * 0.3) * 0.1;
  // the canopy is drawn as two slopes meeting at a ridge
  const r0 = T(-hw - 0.2, 0, ridge + gust);
  const r1 = T(hw + 0.2, 0, ridge + gust);
  ctx.fillStyle = cloth;
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  ctx.lineTo(corners[1].x, corners[1].y);
  ctx.lineTo(r1.x, r1.y);
  ctx.lineTo(r0.x, r0.y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = clothDark;
  ctx.beginPath();
  ctx.moveTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[3].x, corners[3].y);
  ctx.lineTo(r0.x, r0.y);
  ctx.lineTo(r1.x, r1.y);
  ctx.closePath();
  ctx.fill();

  // stripes across the canopy
  if (zoom > 1.6) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = st.cloth;
    ctx.lineWidth = Math.max(0.6, 0.3 * zoom);
    const n = Math.max(3, Math.round(s.w * 2));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const lx = -hw + t * s.w * 2;
      const a = T(lx, -hd - 0.35, postH - 0.12);
      const b = T(lx, 0, ridge + gust);
      const d = T(lx, hd + 0.35, postH - 0.12);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // the board of goods below the canopy
  const boardZ = 0.95;
  const board: Vec2[] = [
    T(-hw, -hd, boardZ),
    T(hw, -hd, boardZ),
    T(hw, hd, boardZ),
    T(-hw, hd, boardZ),
  ];
  ctx.fillStyle = st.board;
  ctx.beginPath();
  ctx.moveTo(board[0].x, board[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(board[i].x, board[i].y);
  ctx.closePath();
  ctx.fill();

  // a scatter of wares on the board
  if (zoom > 1.2) {
    ctx.fillStyle = st.goods;
    const n = Math.max(3, Math.round(s.w * 3));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const lx = -hw + t * s.w * 2;
      const ly = -hd + ((i * 37) % 100) / 100 * hd * 2;
      const p = T(lx, ly, boardZ + 0.18);
      const r = Math.max(0.7, 0.22 * zoom);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 1.5, r, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/* ------------------------------------------------------------------ */

export function drawCrane(
  ctx: CanvasRenderingContext2D,
  cr: { x: number; y: number; rot: number; h: number; phase: number },
  zoom: number,
  ox: number,
  oy: number,
  time: number,
  style: { timber: string; rope: string; load: string },
): void {
  const T = (lx: number, ly: number, z: number): Vec2 => {
    const c = Math.cos(cr.rot);
    const sn = Math.sin(cr.rot);
    const wx = cr.x + lx * c - ly * sn;
    const wy = cr.y + lx * sn + ly * c;
    return { x: pX(wx, wy) * zoom + ox, y: pY(wx, wy, z) * zoom + oy };
  };

  const h = cr.h;
  // mast
  const legA = T(-0.5, -0.5, 0);
  const legB = T(-0.5, 0.5, 0);
  ctx.strokeStyle = style.timber;
  ctx.lineWidth = Math.max(1, 0.22 * zoom);
  ctx.beginPath();
  ctx.moveTo(legA.x, legA.y);
  ctx.lineTo(T(-0.2, -0.2, h).x, T(-0.2, -0.2, h).y);
  ctx.moveTo(legB.x, legB.y);
  ctx.lineTo(T(-0.2, 0.2, h).x, T(-0.2, 0.2, h).y);
  ctx.stroke();

  // jib
  const jibBase = T(-0.2, 0, h);
  const jibEnd = T(3.4, 0, h * 0.92);
  ctx.strokeStyle = style.timber;
  ctx.lineWidth = Math.max(1, 0.18 * zoom);
  ctx.beginPath();
  ctx.moveTo(jibBase.x, jibBase.y);
  ctx.lineTo(jibEnd.x, jibEnd.y);
  ctx.stroke();

  // rope and swinging load
  const swing = Math.sin(time * 0.55 + cr.phase) * 0.5;
  const hookX = jibEnd.x + swing * zoom;
  const hookY = jibEnd.y + 3.2 * zoom;
  ctx.strokeStyle = style.rope;
  ctx.lineWidth = Math.max(0.6, 0.06 * zoom);
  ctx.beginPath();
  ctx.moveTo(jibEnd.x, jibEnd.y);
  ctx.lineTo(hookX, hookY);
  ctx.stroke();

  ctx.fillStyle = style.load;
  ctx.fillRect(hookX - 0.5 * zoom, hookY, 1.0 * zoom, 0.8 * zoom);
}

/* ------------------------------------------------------------------ */

export function drawBridge(
  ctx: CanvasRenderingContext2D,
  b: { x: number; y: number; rot: number; span: number; width: number; kind: string },
  zoom: number,
  ox: number,
  oy: number,
  style: { timber: string; plank: string; rail: string; stone: string; stoneDark: string },
): void {
  const T = (lx: number, ly: number, z: number): Vec2 => {
    const c = Math.cos(b.rot);
    const sn = Math.sin(b.rot);
    const wx = b.x + lx * c - ly * sn;
    const wy = b.y + lx * sn + ly * c;
    return { x: pX(wx, wy) * zoom + ox, y: pY(wx, wy, z) * zoom + oy };
  };

  const half = b.span / 2;
  const hw = b.width / 2;
  const isStone = b.kind !== 'plank';

  // Which long edge faces the camera?  The view direction in plan is
  // (0.707, -0.707); the local +Y axis is (-sin, cos).
  const facing = Math.sin(b.rot) + Math.cos(b.rot);
  const nearLy = facing > 0 ? -hw : hw;
  const farLy = -nearLy;

  const quayZ = 0.55;
  const wallZ = 1.5;
  const archCrown = b.kind === 'plank' ? 1.4 : 3.1;
  const deckCrown = archCrown + 1.05;

  /* Seen from the far side of the city a bridge is a pale bar laid
   * across the water.  None of the arch can be read at that distance,
   * and drawing it in full anyway is expensive: there are a hundred and
   * nineteen bridges in the world, and a third of them can be in view
   * at once.  The crown of a three-metre arch is two pixels high at
   * this scale, so the bar is not a loss but a description.
   */
  if (zoom < 0.86) {
    const a = T(-half, nearLy, deckCrown);
    const b2 = T(half, nearLy, deckCrown);
    const c2 = T(half, farLy, deckCrown);
    const d2 = T(-half, farLy, deckCrown);
    // the shadow on the water
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#1b262c';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y + 1.4 * zoom);
    ctx.lineTo(b2.x, b2.y + 1.4 * zoom);
    ctx.lineTo(c2.x, c2.y + 1.4 * zoom);
    ctx.lineTo(d2.x, d2.y + 1.4 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b2.x, b2.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.lineTo(d2.x, d2.y);
    ctx.closePath();
    ctx.fillStyle = isStone ? style.stone : style.plank;
    ctx.fill();
    ctx.strokeStyle = isStone ? '#9a958a' : style.rail;
    ctx.lineWidth = Math.max(0.7, 0.26 * zoom);
    ctx.stroke();
    return;
  }

  const segs = zoom > 1.1 ? 16 : 8;

  /* The bridge is a humpback: a segmental arch springs from the canal
   * walls and carries a roadway that rises to a crest over the middle
   * of the channel.  The underside of the arch must always lie below
   * the roadway, or the two polygons cancel each other and the bridge
   * comes out as a bare plank.
   */
  const wall = Math.max(2.5, half - 4);

  /** The intrados of the arch: water level at the walls, a crown in the middle. */
  const underZ = (lx: number): number => {
    const t = Math.min(1, Math.abs(lx) / wall);
    return archCrown * Math.pow(Math.max(0, 1 - t * t), 0.62);
  };
  /** The roadway: a humpback camber that always clears the arch. */
  const deckZ = (lx: number): number => {
    const t = Math.min(1, Math.abs(lx) / wall);
    if (t >= 1) {
      const k = (Math.abs(lx) - wall) / Math.max(0.001, half - wall);
      return quayZ + (wallZ - quayZ) * (1 - k);
    }
    return wallZ + (deckCrown - wallZ) * Math.pow(Math.max(0, 1 - t * t), 0.55);
  };

  const lxAt = (t: number) => -half + b.span * t;

  // The near side of the bridge, from end to end.
  const nearDeck: Vec2[] = [];
  const nearUnder: Vec2[] = [];
  const nearWater: Vec2[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const lx = lxAt(t);
    nearDeck.push(T(lx, nearLy, deckZ(lx)));
    nearUnder.push(T(lx, nearLy, underZ(lx)));
    nearWater.push(T(lx, nearLy, 0));
  }

  // The shadow the bridge throws on the water.
  ctx.save();
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = '#1b262c';
  ctx.beginPath();
  ctx.moveTo(nearWater[0].x, nearWater[0].y);
  for (const p of nearWater) ctx.lineTo(p.x, p.y + 1.2 * zoom);
  for (let i = nearWater.length - 1; i >= 0; i--) {
    ctx.lineTo(nearWater[i].x + 1.5 * zoom, nearWater[i].y + 1.2 * zoom);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // The opening under the arch: dark water seen through the bridge.
  ctx.beginPath();
  ctx.moveTo(nearUnder[0].x, nearUnder[0].y);
  for (const p of nearUnder) ctx.lineTo(p.x, p.y);
  for (let i = nearWater.length - 1; i >= 0; i--) ctx.lineTo(nearWater[i].x, nearWater[i].y);
  ctx.closePath();
  ctx.fillStyle = isStone ? 'rgba(24,31,36,0.72)' : 'rgba(28,26,22,0.7)';
  ctx.fill();

  // The face of the arch: the band between the intrados and the deck.
  ctx.beginPath();
  ctx.moveTo(nearDeck[0].x, nearDeck[0].y);
  for (const p of nearDeck) ctx.lineTo(p.x, p.y);
  for (let i = nearUnder.length - 1; i >= 0; i--) ctx.lineTo(nearUnder[i].x, nearUnder[i].y);
  ctx.closePath();
  ctx.fillStyle = isStone ? style.stoneDark : style.timber;
  ctx.fill();

  // The voussoirs: the wedge-shaped stones of the arch ring, radiating
  // from the centre of the opening.
  if (isStone && zoom > 1.6) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = '#2f2b26';
    ctx.lineWidth = Math.max(0.4, 0.05 * zoom);
    const centre = T(0, nearLy, 0);
    for (let i = 1; i < nearUnder.length - 1; i += 2) {
      ctx.beginPath();
      ctx.moveTo(centre.x, centre.y);
      ctx.lineTo(nearUnder[i].x, nearUnder[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // The deck: a cambered surface from the near edge to the far edge.
  const farDeck: Vec2[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const lx = lxAt(t);
    farDeck.push(T(lx, farLy, deckZ(lx)));
  }
  ctx.beginPath();
  ctx.moveTo(farDeck[0].x, farDeck[0].y);
  for (const p of farDeck) ctx.lineTo(p.x, p.y);
  for (let i = nearDeck.length - 1; i >= 0; i--) ctx.lineTo(nearDeck[i].x, nearDeck[i].y);
  ctx.closePath();
  ctx.fillStyle = isStone ? style.stone : style.plank;
  ctx.fill();

  // The thickness of the deck along the near edge: a course of stone
  // that gives the roadway some weight.
  {
    const lower: Vec2[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const lx = lxAt(t);
      lower.push(T(lx, nearLy, deckZ(lx) - 0.34));
    }
    ctx.beginPath();
    ctx.moveTo(nearDeck[0].x, nearDeck[0].y);
    for (const p of nearDeck) ctx.lineTo(p.x, p.y);
    for (let i = lower.length - 1; i >= 0; i--) ctx.lineTo(lower[i].x, lower[i].y);
    ctx.closePath();
    ctx.fillStyle = isStone ? style.stoneDark : style.timber;
    ctx.fill();
  }

  // The parapet: a coping course along each edge.
  ctx.strokeStyle = isStone ? '#9a958a' : style.rail;
  ctx.lineWidth = Math.max(0.8, 0.22 * zoom);
  ctx.lineJoin = 'round';
  for (const edge of [nearDeck, farDeck]) {
    ctx.beginPath();
    edge.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }

  // Balusters and a handrail, close in only.
  if (zoom > 1.1) {
    ctx.strokeStyle = isStone ? '#8e887c' : style.rail;
    ctx.lineWidth = Math.max(0.5, 0.1 * zoom);
    for (const edge of [nearDeck, farDeck]) {
      const rail = edge.map((p) => ({ x: p.x, y: p.y - 0.95 * zoom }));
      ctx.beginPath();
      rail.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      for (let i = 1; i < edge.length - 1; i++) {
        ctx.beginPath();
        ctx.moveTo(edge[i].x, edge[i].y);
        ctx.lineTo(rail[i].x, rail[i].y);
        ctx.stroke();
      }
    }
  }

  // A drawbridge has one leaf lifted; it shows as a steep ramp of
  // planking with a frame behind it.
  if (b.kind === 'drawbridge') {
    const leaf: Vec2[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const lx = -half + b.span * t * 0.48;
      leaf.push(T(lx, nearLy, deckZ(lx) + t * 3.4));
    }
    ctx.beginPath();
    ctx.moveTo(leaf[0].x, leaf[0].y);
    for (const p of leaf) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = style.timber;
    ctx.lineWidth = Math.max(1.2, 0.55 * zoom);
    ctx.stroke();
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = style.plank;
    ctx.lineWidth = Math.max(0.8, 0.3 * zoom);
    ctx.beginPath();
    ctx.moveTo(leaf[0].x, leaf[0].y);
    for (const p of leaf) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.restore();
  }
}
