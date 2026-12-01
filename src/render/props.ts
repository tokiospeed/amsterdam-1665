import { C0, C1, C2 } from '../core/iso';

export const pX = (x: number, y: number) => (x + y) * C0;
export const pY = (x: number, y: number, z: number) => (x - y) * C1 - z * C2;

export interface ScreenPt {
  x: number;
  y: number;
}

/** Project a world point to screen-space (already including zoom/offset). */
export function screenPt(
  x: number,
  y: number,
  z: number,
  zoom: number,
  ox: number,
  oy: number,
  out: ScreenPt,
): ScreenPt {
  out.x = pX(x, y) * zoom + ox;
  out.y = pY(x, y, z) * zoom + oy;
  return out;
}

const _p: ScreenPt = { x: 0, y: 0 };

export function polyPath(ctx: CanvasRenderingContext2D, pts: ScreenPt[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

/* ------------------------------------------------------------------ *
 * Ship rendering
 *
 * Hulls are built from a real sheer curve: the bow rises, the waist
 * dips, the stern is tall and square.  Masts, yards and rigging are
 * drawn as projected geometry rather than decorative triangles.
 * ------------------------------------------------------------------ */

export interface ShipVisual {
  id: number;
  x: number;
  y: number;
  rot: number;
  length: number;
  beam: number;
  masts: number;
  kind: string;
  sail: number;
  phase: number;
}

export interface ShipStyle {
  hull: string;
  hullDark: string;
  hullLight: string;
  deck: string;
  mast: string;
  sail: string;
  sailShade: string;
  rigging: string;
  flag: string;
}

export function drawShip(
  ctx: CanvasRenderingContext2D,
  s: ShipVisual,
  st: ShipStyle,
  zoom: number,
  ox: number,
  oy: number,
  time: number,
  detail: number,
): void {
  const L = s.length;
  const B = s.beam;
  const c = Math.cos(s.rot);
  const sn = Math.sin(s.rot);

  // rocking motion
  const rock = Math.sin(time * 0.7 + s.phase) * 0.012;
  const worldToScreen = (lx: number, ly: number, z: number, out: ScreenPt): ScreenPt => {
    // rotate local -> world
    const wx = s.x + lx * c - ly * sn;
    const wy = s.y + lx * sn + ly * c;
    // apply the small roll as a vertical displacement of the deck line
    const rollZ = z + ly * rock * L;
    return screenPt(wx, wy, rollZ, zoom, ox, oy, out);
  };

  const halfL = L / 2;
  const halfB = B / 2;

  const freeboard = Math.max(1.1, B * 0.34);
  const draft = Math.max(0.8, B * 0.3);

  /* ---- the hull in plan ----
   * A blunt-bowed merchantman: full amidships, narrowing to a rounded
   * stem at the bow and a square transom at the stern.
   */
  const outline: { x: number; y: number }[] = [
    { x: 1.0, y: 0 },
    { x: 0.72, y: 0.34 },
    { x: 0.34, y: 0.47 },
    { x: -0.24, y: 0.5 },
    { x: -0.74, y: 0.47 },
    { x: -1.0, y: 0.38 },
    { x: -1.0, y: -0.38 },
    { x: -0.74, y: -0.47 },
    { x: -0.24, y: -0.5 },
    { x: 0.34, y: -0.47 },
    { x: 0.72, y: -0.34 },
  ];
  // sheer height: the ends rise, the waist dips
  const sheerAt = (t: number): number => {
    const u = t; // -1 at the stern, +1 at the bow
    return 0.9 + 0.55 * u * u + 0.3 * Math.max(0, u);
  };
  // the outline points, with their local position and sheer height
  const pts = outline.map((o) => {
    const t = o.x;
    const z = sheerAt(t);
    return { lx: o.x * halfL, ly: o.y * halfB, z };
  });

  /* ---- the hull sides that face the camera ---- */
  const VIEW_X = 0.7071067811865476;
  const VIEW_Y = -0.7071067811865476;
  const visible: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    // outward normal of the edge in world space
    const ax = a.lx * c - a.ly * sn;
    const ay = a.lx * sn + a.ly * c;
    const bx = b.lx * c - b.ly * sn;
    const by = b.lx * sn + b.ly * c;
    const ex = bx - ax;
    const ey = by - ay;
    const l = Math.hypot(ex, ey) || 1;
    // the outline runs clockwise in plan, so the outward normal is
    // (dy, -dx)
    const nx = ey / l;
    const ny = -ex / l;
    if (nx * VIEW_X + ny * VIEW_Y > -0.02) visible.push(i);
  }

  /* ---- a ship seen from the far end of the harbour ----
   * Thirty metres of Dutch merchantman at a quarter of the scale is
   * nine pixels of hull and a thread of mast.  Every sail, yard and
   * stay in it is invisible, but drawing them costs more than the rest
   * of the harbour put together, so at this distance the ship is a
   * silhouette: the hull, the dark foot of it at the waterline and
   * the masts.
   */
  if (detail < 0) {
    // the hull sides, in one path
    const sides = new Path2D();
    const foot = new Path2D();
    for (const i of visible) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      worldToScreen(a.lx, a.ly, a.z, _p);
      sides.moveTo(_p.x, _p.y);
      worldToScreen(b.lx, b.ly, b.z, _p);
      sides.lineTo(_p.x, _p.y);
      worldToScreen(b.lx, b.ly, b.z - freeboard - draft, _p);
      sides.lineTo(_p.x, _p.y);
      worldToScreen(a.lx, a.ly, a.z - freeboard - draft, _p);
      sides.closePath();

      worldToScreen(a.lx, a.ly, a.z - freeboard * 0.5, _p);
      foot.moveTo(_p.x, _p.y);
      worldToScreen(b.lx, b.ly, b.z - freeboard * 0.5, _p);
      foot.lineTo(_p.x, _p.y);
      worldToScreen(b.lx, b.ly, b.z - freeboard - draft, _p);
      foot.lineTo(_p.x, _p.y);
      worldToScreen(a.lx, a.ly, a.z - freeboard - draft, _p);
      foot.closePath();
    }
    ctx.fillStyle = st.hull;
    ctx.fill(sides);
    ctx.fillStyle = st.hullDark;
    ctx.fill(foot);

    // the deck
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      worldToScreen(p.lx, p.ly, p.z, _p);
      if (i === 0) ctx.moveTo(_p.x, _p.y);
      else ctx.lineTo(_p.x, _p.y);
    }
    ctx.closePath();
    ctx.fillStyle = st.deck;
    ctx.fill();

    // the masts
    const mastHeight = L * 0.66;
    const masts = new Path2D();
    for (let m = 0; m < s.masts; m++) {
      const t = s.masts === 1 ? 0.4 : 0.2 + (m / (s.masts - 1)) * 0.6;
      const mx = -halfL + L * t;
      const mh = mastHeight * (m === 0 ? 0.94 : m === s.masts - 1 ? 0.78 : 1);
      worldToScreen(mx, 0, 1.1, _p);
      masts.moveTo(_p.x, _p.y);
      worldToScreen(mx, 0, 1.1 + mh, _p);
      masts.lineTo(_p.x, _p.y);
    }
    ctx.strokeStyle = st.mast;
    ctx.lineWidth = Math.max(0.7, zoom * 0.18);
    ctx.stroke(masts);
    return;
  }

  /* ---- deck ---- */
  const deckPts: ScreenPt[] = [];
  for (const p of pts) {
    worldToScreen(p.lx, p.ly, p.z, _p);
    deckPts.push({ x: _p.x, y: _p.y });
  }
  polyPath(ctx, deckPts);
  ctx.fillStyle = st.deck;
  ctx.fill();

  /* ---- bulwarks and the rail line ---- */
  ctx.strokeStyle = st.hullLight;
  ctx.lineWidth = Math.max(0.8, zoom * 0.09);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    worldToScreen(p.lx * 0.97, p.ly * 0.95, p.z + 0.16, _p);
    if (i === 0) ctx.moveTo(_p.x, _p.y);
    else ctx.lineTo(_p.x, _p.y);
  }
  ctx.closePath();
  ctx.stroke();

  /* ---- the visible hull walls ---- */
  for (const i of visible) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const wall: ScreenPt[] = [];
    worldToScreen(a.lx, a.ly, a.z, _p);
    wall.push({ x: _p.x, y: _p.y });
    worldToScreen(b.lx, b.ly, b.z, _p);
    wall.push({ x: _p.x, y: _p.y });
    worldToScreen(b.lx, b.ly, b.z - freeboard - draft, _p);
    wall.push({ x: _p.x, y: _p.y });
    worldToScreen(a.lx, a.ly, a.z - freeboard - draft, _p);
    wall.push({ x: _p.x, y: _p.y });
    polyPath(ctx, wall);
    const g = ctx.createLinearGradient(0, 0, 0, 1);
    g.addColorStop(0, st.hull);
    g.addColorStop(1, st.hullDark);
    ctx.fillStyle = st.hull;
    ctx.fill();

    // the dark strip below the waterline
    const below: ScreenPt[] = [];
    worldToScreen(a.lx, a.ly, a.z - freeboard * 0.55, _p);
    below.push({ x: _p.x, y: _p.y });
    worldToScreen(b.lx, b.ly, b.z - freeboard * 0.55, _p);
    below.push({ x: _p.x, y: _p.y });
    worldToScreen(b.lx, b.ly, b.z - freeboard - draft, _p);
    below.push({ x: _p.x, y: _p.y });
    worldToScreen(a.lx, a.ly, a.z - freeboard - draft, _p);
    below.push({ x: _p.x, y: _p.y });
    polyPath(ctx, below);
    ctx.fillStyle = st.hullDark;
    ctx.fill();

    // a light gunwale stripe along the top of the wall
    const stripe: ScreenPt[] = [];
    worldToScreen(a.lx, a.ly, a.z - 0.06, _p);
    stripe.push({ x: _p.x, y: _p.y });
    worldToScreen(b.lx, b.ly, b.z - 0.06, _p);
    stripe.push({ x: _p.x, y: _p.y });
    worldToScreen(b.lx, b.ly, b.z - 0.3, _p);
    stripe.push({ x: _p.x, y: _p.y });
    worldToScreen(a.lx, a.ly, a.z - 0.3, _p);
    stripe.push({ x: _p.x, y: _p.y });
    polyPath(ctx, stripe);
    ctx.fillStyle = st.hullLight;
    ctx.fill();
  }

  /* ---- masts, yards and sails ---- */
  const mastHeight = L * 0.66;
  const mastCount = s.masts;
  const sailSet = s.sail;
  for (let m = 0; m < mastCount; m++) {
    const t = mastCount === 1 ? 0.4 : 0.2 + (m / (mastCount - 1)) * 0.6;
    const mx = -halfL + L * t;
    const mh = mastHeight * (m === 0 ? 0.94 : m === mastCount - 1 ? 0.78 : 1);
    const baseZ = 1.1;

    // mast
    worldToScreen(mx, 0, baseZ, _p);
    const mb = { x: _p.x, y: _p.y };
    worldToScreen(mx, 0, baseZ + mh, _p);
    const mt = { x: _p.x, y: _p.y };
    ctx.strokeStyle = st.mast;
    ctx.lineWidth = Math.max(1, zoom * 0.2);
    ctx.beginPath();
    ctx.moveTo(mb.x, mb.y);
    ctx.lineTo(mt.x, mt.y);
    ctx.stroke();

    // yards
    const yardCount = m === mastCount - 1 ? 1 : 2;
    for (let y = 0; y < yardCount; y++) {
      const yz = baseZ + mh * (0.4 + y * 0.28);
      const yardLen = B * (2.6 - y * 0.42) * (m === mastCount - 1 ? 0.85 : 1);
      worldToScreen(mx, -yardLen / 2, yz, _p);
      const ya = { x: _p.x, y: _p.y };
      worldToScreen(mx, yardLen / 2, yz, _p);
      const yb = { x: _p.x, y: _p.y };
      ctx.strokeStyle = st.mast;
      ctx.lineWidth = Math.max(0.8, zoom * 0.09);
      ctx.beginPath();
      ctx.moveTo(ya.x, ya.y);
      ctx.lineTo(yb.x, yb.y);
      ctx.stroke();

      // a square sail, bellied out by the wind
      if (sailSet > 0.18) {
        const drop = mh * 0.4;
        const belly = 0.3 * Math.sin(time * 0.9 + s.phase + m + y);
        const top: ScreenPt[] = [];
        const foot: ScreenPt[] = [];
        worldToScreen(mx, -yardLen / 2, yz, _p);
        top.push({ x: _p.x, y: _p.y });
        worldToScreen(mx, yardLen / 2, yz, _p);
        top.push({ x: _p.x, y: _p.y });
        worldToScreen(mx, yardLen * 0.46, yz - drop, _p);
        foot.push({ x: _p.x, y: _p.y });
        worldToScreen(mx, -yardLen * 0.46, yz - drop, _p);
        foot.push({ x: _p.x, y: _p.y });

        // the belly bows the foot away from the mast plane
        const mid = {
          x: (foot[0].x + foot[1].x) / 2,
          y: (foot[0].y + foot[1].y) / 2,
        };
        mid.x += (belly * zoom * B) / 2;
        mid.y -= (belly * zoom * B) / 4;

        ctx.beginPath();
        ctx.moveTo(top[0].x, top[0].y);
        ctx.lineTo(top[1].x, top[1].y);
        ctx.quadraticCurveTo(mid.x, mid.y, foot[0].x, foot[0].y);
        ctx.lineTo(foot[1].x, foot[1].y);
        ctx.quadraticCurveTo(mid.x, mid.y, top[0].x, top[0].y);
        ctx.closePath();
        const sg = ctx.createLinearGradient(top[0].x, top[0].y, foot[0].x, foot[0].y);
        sg.addColorStop(0, st.sailShade);
        sg.addColorStop(0.42, st.sail);
        sg.addColorStop(1, st.sailShade);
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.strokeStyle = st.rigging;
        ctx.lineWidth = Math.max(0.4, zoom * 0.03);
        ctx.stroke();
      }
    }

    // rigging
    if (detail > 0) {
      ctx.strokeStyle = st.rigging;
      ctx.lineWidth = Math.max(0.4, zoom * 0.035);
      ctx.beginPath();
      worldToScreen(mx, 0, baseZ + mh, _p);
      const top = { x: _p.x, y: _p.y };
      worldToScreen(-halfL * 0.95, 0, 1.0, _p);
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(_p.x, _p.y);
      worldToScreen(halfL * 0.92, 0, 1.1, _p);
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(_p.x, _p.y);
      ctx.stroke();
    }
  }

  /* ---- bowsprit ---- */
  worldToScreen(halfL * 0.92, 0, 1.6, _p);
  const bsA = { x: _p.x, y: _p.y };
  worldToScreen(halfL * 1.34, 0, 2.6, _p);
  const bsB = { x: _p.x, y: _p.y };
  ctx.strokeStyle = st.mast;
  ctx.lineWidth = Math.max(1, zoom * 0.14);
  ctx.beginPath();
  ctx.moveTo(bsA.x, bsA.y);
  ctx.lineTo(bsB.x, bsB.y);
  ctx.stroke();

  /* ---- flag ---- */
  if (detail > 0) {
    const topMastX = -halfL + L * 0.2;
    worldToScreen(topMastX, 0, 1.1 + mastHeight * 0.94, _p);
    const fx = _p.x;
    const fy = _p.y;
    const wave = Math.sin(time * 2.4 + s.phase) * zoom * 0.5;
    ctx.fillStyle = st.flag;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + zoom * 1.6, fy + wave * 0.4 + zoom * 0.2);
    ctx.lineTo(fx + zoom * 1.3, fy + wave * 0.6 + zoom * 0.75);
    ctx.lineTo(fx, fy + zoom * 0.7);
    ctx.closePath();
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ *
 * Windmill
 * ------------------------------------------------------------------ */

export interface MillVisual {
  id: number;
  x: number;
  y: number;
  rot: number;
  kind: string;
  bladeCount: number;
  radius: number;
  h: number;
  phase: number;
  speed: number;
}

export interface MillStyle {
  body: string;
  bodyDark: string;
  cap: string;
  timber: string;
  sail: string;
  sailFrame: string;
  gallery: string;
}

export function drawWindmill(
  ctx: CanvasRenderingContext2D,
  m: MillVisual,
  st: MillStyle,
  zoom: number,
  ox: number,
  oy: number,
  time: number,
  detail: number,
): void {
  const S = (lx: number, ly: number, z: number, out: ScreenPt): ScreenPt => {
    const c = Math.cos(m.rot);
    const sn = Math.sin(m.rot);
    const wx = m.x + lx * c - ly * sn;
    const wy = m.y + lx * sn + ly * c;
    return screenPt(wx, wy, z, zoom, ox, oy, out);
  };

  const rBase = m.radius;
  const rTop = m.radius * 0.62;
  const bodyH = m.h;
  const capH = m.radius * 1.25;

  const isPolder = m.kind === 'polder';
  const isSaw = m.kind === 'sawmill';
  const sailLen = m.radius * 3.5;

  /* ---- seen from across the polders ----
   * A mill is the landmark of the Zaan, and it is still a mill at a
   * distance: a dark tower with four sails crossing it.  The gallery,
   * the lattice of the cloth and the tail pole are below the threshold
   * of vision at that range, and they were most of the cost.
   */
  if (detail < 0) {
    // the body
    const sides = 8;
    const bodyPts: ScreenPt[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      S(Math.cos(a) * rBase, Math.sin(a) * rBase, 0, _p);
      bodyPts.push({ x: _p.x, y: _p.y });
    }
    for (let i = sides - 1; i >= 0; i--) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      S(Math.cos(a) * rTop, Math.sin(a) * rTop, bodyH, _p);
      bodyPts.push({ x: _p.x, y: _p.y });
    }
    polyPath(ctx, bodyPts);
    ctx.fillStyle = st.bodyDark;
    ctx.fill();

    // the cap
    const capPts: ScreenPt[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      S(Math.cos(a) * rTop * 1.08, Math.sin(a) * rTop * 1.08, bodyH, _p);
      capPts.push({ x: _p.x, y: _p.y });
    }
    S(0, 0, bodyH + capH, _p);
    capPts.push({ x: _p.x, y: _p.y });
    polyPath(ctx, capPts);
    ctx.fillStyle = st.cap;
    ctx.fill();

    // the sails, as four bare spars
    const angle = time * m.speed + m.phase;
    const hubZ = bodyH + (isPolder ? capH * 0.2 : capH * 0.55);
    const ax = Math.cos(m.rot + Math.PI / 2);
    const ay = Math.sin(m.rot + Math.PI / 2);
    const bx = -ay;
    const by = ax;
    const spars = new Path2D();
    for (let i = 0; i < m.bladeCount; i++) {
      const a = angle + (i / m.bladeCount) * Math.PI * 2;
      const dirX = ax * Math.cos(a) + bx * Math.sin(a);
      const dirY = ay * Math.cos(a) + by * Math.sin(a);
      S(dirX * m.radius * 0.55, dirY * m.radius * 0.55, hubZ, _p);
      spars.moveTo(_p.x, _p.y);
      S(dirX * sailLen, dirY * sailLen, hubZ, _p);
      spars.lineTo(_p.x, _p.y);
    }
    ctx.strokeStyle = st.sailFrame;
    ctx.lineWidth = Math.max(1, zoom * 0.16);
    ctx.stroke(spars);
    return;
  }

  if (isPolder) {
    /* open-frame polder mill: timber legs and a small body */
    ctx.strokeStyle = st.timber;
    ctx.lineWidth = Math.max(1, zoom * 0.3);
    const legSpread = rBase * 1.5;
    const legs: [number, number][] = [
      [-legSpread, -legSpread * 0.6],
      [legSpread, -legSpread * 0.6],
      [-legSpread, legSpread * 0.6],
      [legSpread, legSpread * 0.6],
    ];
    for (const [lx, ly] of legs) {
      S(lx * 0.6, ly * 0.6, 0, _p);
      const a = { x: _p.x, y: _p.y };
      S(lx, ly, bodyH * 0.72, _p);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(_p.x, _p.y);
      ctx.stroke();
    }
    // cross bracing
    ctx.lineWidth = Math.max(0.6, zoom * 0.13);
    for (let i = 0; i < 4; i++) {
      const [lx, ly] = legs[i];
      const [nx, ny] = legs[(i + 1) % 4];
      S(lx * 0.8, ly * 0.8, bodyH * 0.36, _p);
      const a = { x: _p.x, y: _p.y };
      S(nx * 0.8, ny * 0.8, bodyH * 0.36, _p);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(_p.x, _p.y);
      ctx.stroke();
    }
  }

  if (!isPolder) {
    /* tapering body: an octagonal tower */
    const sides = 8;
    const bodyPts: ScreenPt[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      S(Math.cos(a) * rBase, Math.sin(a) * rBase, 0, _p);
      bodyPts.push({ x: _p.x, y: _p.y });
    }
    for (let i = sides - 1; i >= 0; i--) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      S(Math.cos(a) * rTop, Math.sin(a) * rTop, bodyH, _p);
      bodyPts.push({ x: _p.x, y: _p.y });
    }
    polyPath(ctx, bodyPts);
    /* The tower is lit from the top, so the gradient runs down the
     * body as it stands on the screen — not down the corner of the
     * canvas, which would leave every mill a flat dark shape.
     */
    let topY = Infinity;
    let botY = -Infinity;
    for (const p of bodyPts) {
      if (p.y < topY) topY = p.y;
      if (p.y > botY) botY = p.y;
    }
    const bg = ctx.createLinearGradient(0, topY, 0, botY);
    bg.addColorStop(0, st.body);
    bg.addColorStop(1, st.bodyDark);
    ctx.fillStyle = bg;
    ctx.fill();

    // thatched cap
    const capPts: ScreenPt[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      S(Math.cos(a) * rTop * 1.08, Math.sin(a) * rTop * 1.08, bodyH, _p);
      capPts.push({ x: _p.x, y: _p.y });
    }
    S(0, 0, bodyH + capH, _p);
    capPts.push({ x: _p.x, y: _p.y });
    polyPath(ctx, capPts);
    ctx.fillStyle = st.cap;
    ctx.fill();

    // gallery / stage
    if (detail > 0) {
      ctx.strokeStyle = st.gallery;
      ctx.lineWidth = Math.max(0.8, zoom * 0.12);
      const gy = bodyH * 0.66;
      ctx.beginPath();
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
        S(Math.cos(a) * rTop * 1.5, Math.sin(a) * rTop * 1.5, gy, _p);
        if (i === 0) ctx.moveTo(_p.x, _p.y);
        else ctx.lineTo(_p.x, _p.y);
      }
      ctx.stroke();
    }
  } else {
    /* polder mill body */
    const bodyPts: ScreenPt[] = [];
    S(-rBase, -rBase, bodyH * 0.6, _p);
    bodyPts.push({ x: _p.x, y: _p.y });
    S(rBase, -rBase, bodyH * 0.6, _p);
    bodyPts.push({ x: _p.x, y: _p.y });
    S(rBase, rBase, bodyH * 0.6, _p);
    bodyPts.push({ x: _p.x, y: _p.y });
    S(-rBase, rBase, bodyH * 0.6, _p);
    bodyPts.push({ x: _p.x, y: _p.y });
    polyPath(ctx, bodyPts);
    ctx.fillStyle = st.body;
    ctx.fill();
    S(0, 0, bodyH * 0.6 + capH * 0.5, _p);
    const capPts = [
      { x: _p.x, y: _p.y },
    ];
    S(rBase * 1.15, -rBase * 1.15, bodyH * 0.6, _p);
    capPts.push({ x: _p.x, y: _p.y });
    S(rBase * 1.15, rBase * 1.15, bodyH * 0.6, _p);
    capPts.push({ x: _p.x, y: _p.y });
    polyPath(ctx, capPts);
    ctx.fillStyle = st.cap;
    ctx.fill();
  }

  /* sails */
  const angle = time * m.speed + m.phase;
  const hubZ = bodyH + (isPolder ? capH * 0.2 : capH * 0.55);
  const hubR = m.radius * 0.42;

  // the sail assembly lives on a plane perpendicular to the mill's axis
  const ax = Math.cos(m.rot + Math.PI / 2);
  const ay = Math.sin(m.rot + Math.PI / 2);
  const bx = -ay;
  const by = ax;

  S(0, 0, hubZ, _p);
  const hub = { x: _p.x, y: _p.y };

  /* The spars and the lattice of all four sails are gathered into two
   * paths and stroked twice.  Drawn one bar at a time they were thirty
   * draw calls a mill, and there are sixty-five mills on the Zaan.
   */
  const spars = new Path2D();
  const lattice = new Path2D();

  for (let i = 0; i < m.bladeCount; i++) {
    const a = angle + (i / m.bladeCount) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // sail direction in mill-local XY plane
    const dirX = ax * ca + bx * sa;
    const dirY = ay * ca + by * sa;

    const inner = m.radius * 0.55;
    const outer = sailLen;
    // spar
    S(dirX * inner, dirY * inner, hubZ, _p);
    const p0 = { x: _p.x, y: _p.y };
    S(dirX * outer, dirY * outer, hubZ, _p);
    const p1 = { x: _p.x, y: _p.y };
    spars.moveTo(p0.x, p0.y);
    spars.lineTo(p1.x, p1.y);

    // lattice bars and the cloth
    const clothW = m.radius * 0.55;
    const perpX = -dirY;
    const perpY = dirX;
    const bars = detail > 0 ? 6 : 3;
    for (let b = 1; b <= bars; b++) {
      const t = b / (bars + 1);
      const rr = inner + (outer - inner) * t;
      const halfW = clothW * (0.5 + t * 0.7);
      S(dirX * rr + perpX * halfW, dirY * rr + perpY * halfW, hubZ, _p);
      const q0 = { x: _p.x, y: _p.y };
      S(dirX * rr - perpX * halfW, dirY * rr - perpY * halfW, hubZ, _p);
      lattice.moveTo(q0.x, q0.y);
      lattice.lineTo(_p.x, _p.y);
    }

    if (detail > 0) {
      // canvas panel
      S(dirX * (inner + 0.4) + perpX * clothW * 0.55, dirY * (inner + 0.4) + perpY * clothW * 0.55, hubZ, _p);
      const c0 = { x: _p.x, y: _p.y };
      S(dirX * (outer * 0.92) + perpX * clothW * 0.8, dirY * (outer * 0.92) + perpY * clothW * 0.8, hubZ, _p);
      const c1 = { x: _p.x, y: _p.y };
      S(dirX * (outer * 0.92) - perpX * clothW * 0.5, dirY * (outer * 0.92) - perpY * clothW * 0.5, hubZ, _p);
      const c2 = { x: _p.x, y: _p.y };
      S(dirX * (inner + 0.4) - perpX * clothW * 0.5, dirY * (inner + 0.4) - perpY * clothW * 0.5, hubZ, _p);
      const c3 = { x: _p.x, y: _p.y };
      polyPath(ctx, [c0, c1, c2, c3]);
      ctx.fillStyle = st.sail;
      ctx.globalAlpha = 0.9;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  ctx.strokeStyle = st.sailFrame;
  ctx.lineWidth = Math.max(1, zoom * 0.16);
  ctx.stroke(spars);
  ctx.lineWidth = Math.max(0.5, zoom * 0.07);
  ctx.stroke(lattice);

  // hub
  ctx.fillStyle = st.timber;
  ctx.beginPath();
  ctx.arc(hub.x, hub.y, Math.max(1, zoom * hubR * 0.4), 0, Math.PI * 2);
  ctx.fill();

  /* tail pole for tower mills */
  if (m.kind === 'tower' || m.kind === 'smock' || m.kind === 'oil' || m.kind === 'grain') {
    const tx = ax * 0.4;
    const ty = ay * 0.4;
    S(tx * 0.5, ty * 0.5, bodyH * 0.55, _p);
    const a = { x: _p.x, y: _p.y };
    S(-tx * 2.4, -ty * 2.4, bodyH * 0.42, _p);
    ctx.strokeStyle = st.timber;
    ctx.lineWidth = Math.max(0.8, zoom * 0.12);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(_p.x, _p.y);
    ctx.stroke();
  }

  if (isSaw) {
    // saw shed attached to the mill
    S(rBase * 1.4, -rBase * 1.2, 0, _p);
    const q0 = { x: _p.x, y: _p.y };
    S(rBase * 3.4, -rBase * 1.2, 0, _p);
    const q1 = { x: _p.x, y: _p.y };
    S(rBase * 3.4, rBase * 1.2, 0, _p);
    const q2 = { x: _p.x, y: _p.y };
    S(rBase * 1.4, rBase * 1.2, 0, _p);
    const q3 = { x: _p.x, y: _p.y };
    polyPath(ctx, [q0, q1, q2, q3]);
    ctx.fillStyle = st.bodyDark;
    ctx.fill();
  }
}
