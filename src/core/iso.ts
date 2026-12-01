/**
 * Axonometric projection — a true three-quarter isometric view.
 *
 * World space is metres: +x east, +y north, +z up.
 *
 * The camera sits to the south-east and looks north-west, so south and east
 * facades are the ones presented to the viewer and north recedes upward.
 *
 *   screen_x = (x + y) * C0 * k + ox
 *   screen_y = (x - y) * C1 * k - z * C2 * k + oy
 *
 * with the classic isometric ratios:
 *   C0 = cos(30°)... expressed for a 35.264° camera elevation, giving
 *   C0 = 0.70711, C1 = 0.40825, C2 = 0.81650.
 *
 * Because the projection is affine, the entire world can be drawn directly in
 * world coordinates via a single canvas transform, and pointer-centred zoom
 * can be solved exactly rather than approximated.
 */

export const C0 = 0.7071067811865476;
export const C1 = 0.4082482904638631;
export const C2 = 0.8164965809277261;

/** Direction from a surface toward the camera, in plan (x east, y north). */
export const VIEW_X = 0.7071067811865476;
export const VIEW_Y = -0.7071067811865476;

/** Direction from a surface toward the sun, in world space. */
export const SUN_X = 0.3;
export const SUN_Y = -0.74;
export const SUN_Z = 0.6;

export interface Camera {
  /** world-space focus point (the point shown at screen centre) */
  fx: number;
  fy: number;
  /** pixels per metre */
  zoom: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export function makeCamera(): Camera {
  return { fx: 40, fy: 320, zoom: 0.62 };
}

/** Screen position of a world point. */
export function project(
  cam: Camera,
  vp: Viewport,
  x: number,
  y: number,
  z: number,
  out: { x: number; y: number },
): void {
  const k = cam.zoom;
  out.x = (x + y) * C0 * k + vp.width / 2 - (cam.fx + cam.fy) * C0 * k;
  out.y = (x - y) * C1 * k - z * C2 * k + vp.height / 2 - (cam.fx - cam.fy) * C1 * k;
}

/** Inverse projection onto the ground plane z = planeZ. */
export function unproject(
  cam: Camera,
  vp: Viewport,
  sx: number,
  sy: number,
  planeZ = 0,
  out: { x: number; y: number },
): void {
  const k = cam.zoom;
  const ox = vp.width / 2 - (cam.fx + cam.fy) * C0 * k;
  const oy = vp.height / 2 - (cam.fx - cam.fy) * C1 * k + planeZ * C2 * k;
  const sum = (sx - ox) / (C0 * k);
  const diff = (sy - oy) / (C1 * k);
  out.x = (sum + diff) / 2;
  out.y = (sum - diff) / 2;
}

/**
 * Zoom while keeping the world point under the pointer pinned in place.
 * Exact solution: the anchor is unprojected before the zoom and the new
 * offsets are derived so it lands on the same pixel.
 */
export function zoomAtPointer(
  cam: Camera,
  vp: Viewport,
  pointerX: number,
  pointerY: number,
  newZoom: number,
  planeZ = 0,
): Camera {
  const a = { x: 0, y: 0 };
  unproject(cam, vp, pointerX, pointerY, planeZ, a);
  const k = newZoom;
  const ox = pointerX - (a.x + a.y) * C0 * k;
  const oy = pointerY - (a.x - a.y) * C1 * k + planeZ * C2 * k;
  const sum = (vp.width / 2 - ox) / (C0 * k);
  const diff = (vp.height / 2 - oy) / (C1 * k);
  return { fx: (sum + diff) / 2, fy: (sum - diff) / 2, zoom: k };
}

/** Pan by a screen-space delta (dragging). */
export function panByScreen(cam: Camera, _vp: Viewport, dx: number, dy: number): Camera {
  const k = cam.zoom;
  const sum = -dx / (C0 * k);
  const diff = -dy / (C1 * k);
  return { fx: cam.fx + (sum + diff) / 2, fy: cam.fy + (sum - diff) / 2, zoom: cam.zoom };
}

/**
 * Apply the world->screen transform to a 2D context.
 *
 * Canvas 2D has no third dimension, so this covers the ground plane
 * only; heights are added by the renderer as a vertical offset of
 * `z * C2 * k` pixels.
 */
export function applyTransform(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  vp: Viewport,
): void {
  const k = cam.zoom;
  ctx.setTransform(
    C0 * k,
    C1 * k,
    C0 * k,
    -C1 * k,
    vp.width / 2 - (cam.fx + cam.fy) * C0 * k,
    vp.height / 2 - (cam.fx - cam.fy) * C1 * k,
  );
}

/** Depth key for painter's algorithm: larger is nearer the camera. */
export function depthOf(x: number, y: number): number {
  return (x - y) * C1;
}
