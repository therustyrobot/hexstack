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

  // Tray: hold slot on the left, three tray slots to its right. Compact
  // circles; the board (width-bound on phones) gets everything else.
  const slotRadius = Math.min(width / 10.4, 42);
  const trayH = slotRadius * 2 + 24; // circles + HOLD label
  const gap = 8;

  const pad = 4;
  const hexSize = Math.min(
    (width - pad * 2) / unitW,
    (height - trayH - gap) / unitH,
    64,
  );
  const boardW = unitW * hexSize;
  const boardH = unitH * hexSize;
  // Center the board + tray block vertically as one unit, so reclaiming
  // header/footer space grows the board instead of opening dead gaps.
  const blockTop = Math.max(0, (height - (boardH + gap + trayH)) / 2);
  const originX = (width - boardW) / 2 - minX * hexSize + (SQRT3 / 2) * hexSize;
  const originY = blockTop - minY * hexSize + 1.55 * hexSize;

  const trayY = blockTop + boardH + gap + slotRadius;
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
