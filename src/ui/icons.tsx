/* ------------------------------------------------------------------ *
 * Inline SVG icons — drawn in the same 24-unit box so they line up
 * with the small caps used in the labels.
 * ------------------------------------------------------------------ */

import type { ReactNode } from 'react';

interface P {
  size?: number;
}

const box = (d: string, extra?: ReactNode) => (props: P) => (
  <svg viewBox="0 0 24 24" width={props.size ?? 16} height={props.size ?? 16} aria-hidden="true">
    <path d={d} />
    {extra}
  </svg>
);

export const IconZoomIn = box('M11 5v14M4 12h14M20 20l-4-4');
export const IconZoomOut = box('M4 12h14M20 20l-4-4');
export const IconReset = box('M4 12a8 8 0 1 0 3-6.2M4 4v4h4');
export const IconRegion = box('M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3zM9 4v13M15 7v13');
export const IconDistrict = box('M4 9l8-5 8 5v6l-8 5-8-5zM4 9l8 5 8-5M12 14v6');
export const IconFullscreen = box('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5');
export const IconSound = box(
  'M5 9v6h4l5 4V5L9 9H5z',
  <path d="M17 9.2a4 4 0 0 1 0 5.6M19.6 6.6a8 8 0 0 1 0 10.8" />,
);
export const IconMute = box('M5 9v6h4l5 4V5L9 9H5zM17 10l4 4M21 10l-4 4');
export const IconSun = box(
  'M12 6.5A5.5 5.5 0 1 0 12 17.5 5.5 5.5 0 1 0 12 6.5zM12 1.5v2.5M12 20v2.5M3.4 3.4l1.8 1.8M18.8 18.8l1.8 1.8M1.5 12H4M20 12h2.5M3.4 20.6l1.8-1.8M18.8 5.2l1.8-1.8',
);
export const IconCloud = box('M7 18h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.6 10 4 4 0 0 0 7 18z');
export const IconRain = box('M7 15h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.6 7 4 4 0 0 0 7 15zM8 18l-1 3M13 18l-1 3M18 18l-1 3');
export const IconFog = box('M4 10h16M6 14h12M4 18h16');
export const IconMenu = box('M4 7h16M4 12h16M4 17h16');
export const IconClose = box('M6 6l12 12M18 6L6 18');
export const IconPin = box('M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11zM12 8.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z');
