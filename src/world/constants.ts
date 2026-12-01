/**
 * The extent of the world.
 *
 * The camera is held inside these bounds, and the cultivated land is
 * made to stop short of them, so that the edge of the world is a belt
 * of wood and dune rather than a ruled line on the map.
 */
export const WORLD_BOUNDS = {
  minX: -3200,
  minY: -2100,
  maxX: 3200,
  maxY: 2200,
} as const;
