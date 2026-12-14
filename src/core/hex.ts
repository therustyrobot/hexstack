import type { Axial } from './types';

/** Axial neighbor directions, in a fixed order for deterministic resolution. */
export const DIRECTIONS: Axial[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function add(a: Axial, b: Axial): Axial {
  return { q: a.q + b.q, r: a.r + b.r };
}

export function neighbors(c: Axial): Axial[] {
  return DIRECTIONS.map((d) => add(c, d));
}

/** Hex distance from origin (cube-coordinate max norm). */
export function distanceFromOrigin(c: Axial): number {
  const s = -c.q - c.r;
  return Math.max(Math.abs(c.q), Math.abs(c.r), Math.abs(s));
}

/** Filled hexagon of the given radius (radius 2 = 19 cells). */
export function hexagonShape(radius: number): Axial[] {
  const cells: Axial[] = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (distanceFromOrigin({ q, r }) <= radius) cells.push({ q, r });
    }
  }
  return cells;
}

/** Parallelogram block, w x h cells, centered-ish on origin. */
export function blockShape(w: number, h: number): Axial[] {
  const cells: Axial[] = [];
  const q0 = -Math.floor(w / 2);
  const r0 = -Math.floor(h / 2);
  for (let q = q0; q < q0 + w; q++) {
    for (let r = r0; r < r0 + h; r++) cells.push({ q, r });
  }
  return cells;
}

/** Donut: filled hexagon with a hexagonal hole in the middle. */
export function donutShape(outerRadius: number, holeRadius: number): Axial[] {
  return hexagonShape(outerRadius).filter(
    (c) => distanceFromOrigin(c) > holeRadius,
  );
}

/** Hexagon with its six corner cells removed. */
export function basinShape(radius: number): Axial[] {
  return hexagonShape(radius).filter((c) => {
    const s = -c.q - c.r;
    const isCorner =
      distanceFromOrigin(c) === radius &&
      (c.q === 0 || c.r === 0 || s === 0);
    return !isCorner;
  });
}
