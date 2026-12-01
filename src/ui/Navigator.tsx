import { useEffect, useRef, useState } from 'react';
import type { Engine } from '../core/engine';

/* ------------------------------------------------------------------ *
 * A compact cartographic navigator.
 *
 * The whole world is drawn in plan; the current viewport appears as a
 * trapezoid so the isometric frame is legible at a glance.  Clicking
 * moves the camera.
 * ------------------------------------------------------------------ */

const W = 168;
const H = 168;

interface Props {
  engine: Engine;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  districts: { id: string; name: string; x: number; y: number }[];
  camera: { fx: number; fy: number; zoom: number };
  width: number;
  height: number;
}

export function Navigator({ engine, bounds, districts, camera, width, height }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cvs = ref.current;
    if (!cvs) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cvs.width = W * dpr;
    cvs.height = H * dpr;
    cvs.style.width = `${W}px`;
    cvs.style.height = `${H}px`;
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // plan extents
    const spanX = bounds.maxX - bounds.minX;
    const spanY = bounds.maxY - bounds.minY;
    const pad = 8;
    const sx = (W - pad * 2) / spanX;
    const sy = (H - pad * 2) / spanY;
    const s = Math.min(sx, sy);
    const ox = pad + (W - pad * 2 - spanX * s) / 2 - bounds.minX * s;
    const oy = pad + (H - pad * 2 - spanY * s) / 2 + bounds.maxY * s;
    const px = (x: number) => x * s + ox;
    const py = (y: number) => oy - y * s;

    ctx.clearRect(0, 0, W, H);

    // land
    ctx.fillStyle = 'rgba(152, 146, 118, 0.20)';
    ctx.fillRect(0, 0, W, H);

    // the IJ and the Amstel, sketched
    ctx.strokeStyle = 'rgba(44, 61, 79, 0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px(-900), py(690));
    ctx.lineTo(px(200), py(785));
    ctx.lineTo(px(1200), py(670));
    ctx.stroke();

    // district ticks
    ctx.font = '7px Inter, sans-serif';
    for (const d of districts) {
      const x = px(d.x);
      const y = py(d.y);
      ctx.fillStyle = 'rgba(140, 74, 47, 0.85)';
      ctx.beginPath();
      ctx.arc(x, y, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // viewport trapezoid
    const halfW = width / 2 / camera.zoom;
    const halfH = height / 2 / camera.zoom;
    const pts = [
      [camera.fx - halfW, camera.fy - halfH],
      [camera.fx + halfW, camera.fy - halfH],
      [camera.fx + halfW, camera.fy + halfH],
      [camera.fx - halfW, camera.fy + halfH],
    ] as const;
    ctx.beginPath();
    ctx.moveTo(px(pts[0][0]), py(pts[0][1]));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(px(pts[i][0]), py(pts[i][1]));
    ctx.closePath();
    ctx.fillStyle = 'rgba(140, 74, 47, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(140, 74, 47, 0.95)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // frame
    ctx.strokeStyle = 'rgba(90, 78, 56, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  }, [bounds, districts, camera, width, height]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cvs = ref.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const spanX = bounds.maxX - bounds.minX;
    const spanY = bounds.maxY - bounds.minY;
    const pad = 8;
    const s = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const ox = pad + (W - pad * 2 - spanX * s) / 2 - bounds.minX * s;
    const oy = pad + (H - pad * 2 - spanY * s) / 2 + bounds.maxY * s;
    const wx = (mx - ox) / s;
    const wy = (oy - my) / s;
    engine.moveTo(wx, wy);
  };

  return (
    <div className="navigator panel">
      <canvas ref={ref} onClick={onClick} aria-label="World navigator" />
      <div className="caption">Plan of the world</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function useLocalState<T>(initial: T): [T, (v: T) => void] {
  const [v, setV] = useState(initial);
  return [v, setV];
}
