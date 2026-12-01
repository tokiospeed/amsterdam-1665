/* One-off codemod: rewrite the ship renderer with a proper hull. */
import { readFileSync, writeFileSync } from 'node:fs';

const p = '/Users/alf/amsterdam-1665/src/render/props.ts';
const src = readFileSync(p, 'utf8');

const start = src.indexOf('export function drawShip(');
const end = src.indexOf('/* ------------------------------------------------------------------ *\n * Windmill');
if (start < 0 || end < 0) {
  console.error('markers not found');
  process.exit(1);
}

const body = `export function drawShip(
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

  const freeboard = Math.max(1.1, B * 0.34);
  const draft = Math.max(0.8, B * 0.3);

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
      const yz = baseZ + mh * (0.46 + y * 0.28);
      const yardLen = B * (1.9 - y * 0.3) * (m === mastCount - 1 ? 0.85 : 1);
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
        const drop = mh * 0.34;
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

`;

writeFileSync(p, src.slice(0, start) + body + src.slice(end));
console.log('ship renderer rewritten');
