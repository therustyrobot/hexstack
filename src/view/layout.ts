import type { Axial } from '../core/types';

/**
 * Board/tray geometry in CSS pixels. Pointy-top axial layout:
 *   x = size * sqrt(3) * (q + r/2)
 *   y = size * 1.5 * r
 */

export interface Point {
  x: number;
  y: number;
}

export interface Slot {
  center: Point;
  radius: number;
}

export interface Layout {
  width: number;
  height: number;
  hexSize: number;
  boardOrigin: Point;
  trayHexSize: number;
  traySlots: Slot[];
  holdSlot: Slot;
}

const SQRT3 = Math.sqrt(3);

export function axialToPoint(c: Axial, hexSize: number, origin: Point): Point {
  return {
    x: origin.x + hexSize * SQRT3 * (c.q + c.r / 2),
    y: origin.y + hexSize * 1.5 * c.r,
  };
}

export function computeLayout(
  width: number,
  height: number,
  shape: Axial[],
): Layout {
  // Board occupies the top ~68% of the canvas; tray row below.
  const boardAreaH = height * 0.64;
  const trayAreaY = boardAreaH;
  const trayAreaH = height - boardAreaH;

  // Unit-size bounds of the shape (hex centers plus one hex of margin).
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of shape) {
    const p = axialToPoint(c, 1, { x: 0, y: 0 });
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const unitW = maxX - minX + SQRT3; // + hex width
  const unitH = maxY - minY + 2.6; // + hex height and pile-stack headroom

  const pad = 10;
  const hexSize = Math.min(
    (width - pad * 2) / unitW,
    (boardAreaH - pad) / unitH,
    58,
  );
  const boardW = unitW * hexSize;
  const boardH = unitH * hexSize;
  const originX = (width - boardW) / 2 - minX * hexSize + (SQRT3 / 2) * hexSize;
  const originY =
    (boardAreaH - boardH) / 2 - minY * hexSize + 1.55 * hexSize;

  // Tray: hold slot on the left, three tray slots to its right.
  const slotRadius = Math.min(width / 8.6, trayAreaH / 2.35, 52);
  const trayY = trayAreaY + trayAreaH / 2 + slotRadius * 0.12;
  const centersX = [0.15, 0.395, 0.63, 0.865].map((f) => f * width);
  const holdSlot: Slot = {
    center: { x: centersX[0]!, y: trayY },
    radius: slotRadius,
  };
  const traySlots: Slot[] = centersX.slice(1).map((x) => ({
    center: { x, y: trayY },
    radius: slotRadius,
  }));

  return {
    width,
    height,
    hexSize,
    boardOrigin: { x: originX, y: originY },
    trayHexSize: slotRadius * 0.7,
    traySlots,
    holdSlot,
  };
}
