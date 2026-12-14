import {
  cellKey,
  topRun,
  type Axial,
  type ColorId,
  type GameState,
  type Pile,
  type Source,
} from '../core/types';
import { axialToPoint, type Layout, type Point } from './layout';

/** Original palette — calm, saturated, hue-distinct. */
export const PALETTE = [
  { main: '#e85d4f', dark: '#c24336', light: '#f28b7d' }, // coral
  { main: '#f0a832', dark: '#cf8a1d', light: '#f7c05e' }, // amber
  { main: '#3aa655', dark: '#2c8544', light: '#63c07e' }, // green
  { main: '#2f9e9e', dark: '#227d7d', light: '#57bdbd' }, // teal
  { main: '#4a6fd4', dark: '#3857ad', light: '#7593e0' }, // blue
  { main: '#8b5cc7', dark: '#6f45a3', light: '#a982d6' }, // violet
];

export interface Flyer {
  from: Point;
  to: Point;
  color: ColorId;
  start: number;
  duration: number;
  size: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: ColorId;
  start: number;
  duration: number;
}

export interface Floater {
  x: number;
  y: number;
  text: string;
  start: number;
  duration: number;
}

export interface DragView {
  pile: Pile;
  pos: Point;
  source: Source;
}

export interface ViewState {
  /** State as currently displayed (animates toward the logical state). */
  display: GameState;
  selected: Source | null;
  drag: DragView | null;
  hoverCell: Axial | null;
  hoverValid: boolean;
  flyers: Flyer[];
  particles: Particle[];
  floaters: Floater[];
  settleCell: string | null;
  settleStart: number;
  dealtStart: number;
  now: number;
}

function hexPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = ((60 * i - 30) * Math.PI) / 180;
    const x = cx + size * Math.cos(angle);
    const y = cy + size * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/**
 * Draw a pile as a stack of chip slabs rising from (cx, cy).
 * The badge shows the top run count — the number that matters for
 * planning merges toward 10.
 */
export function drawPile(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hexSize: number,
  pile: Pile,
  opts: { alpha?: number; scale?: number; badge?: boolean } = {},
): void {
  const chips = pile.chips;
  if (chips.length === 0) return;
  const scale = opts.scale ?? 1;
  const R = hexSize * 0.76 * scale;
  const maxStack = hexSize * 1.05 * scale;
  const step =
    chips.length > 1
      ? Math.min(hexSize * 0.135 * scale, maxStack / (chips.length - 1))
      : 0;
  const thick = hexSize * 0.08 * scale;

  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;

  // Soft shadow under the stack.
  ctx.beginPath();
  ctx.ellipse(cx, cy + R * 0.72, R * 0.92, R * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(51,48,42,0.16)';
  ctx.fill();

  for (let i = 0; i < chips.length; i++) {
    const color = PALETTE[chips[i]! % PALETTE.length]!;
    const y = cy - i * step;
    // Slab side (darker, offset down), then the chip face.
    hexPath(ctx, cx, y + thick, R);
    ctx.fillStyle = color.dark;
    ctx.fill();
    hexPath(ctx, cx, y, R);
    ctx.fillStyle = color.main;
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,48,42,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const topY = cy - (chips.length - 1) * step;
  const top = PALETTE[chips[chips.length - 1]! % PALETTE.length]!;
  hexPath(ctx, cx, topY, R * 0.6);
  ctx.fillStyle = top.light;
  ctx.fill();

  if (opts.badge !== false) {
    const run = topRun(pile);
    const bx = cx + R * 0.78;
    const by = topY - R * 0.62;
    const br = Math.max(10.5, hexSize * 0.3);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf7';
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,48,42,0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#33302a';
    ctx.font = `700 ${br * 1.15}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(run), bx, by + 0.5);
  }
  ctx.restore();
}

function drawSlot(
  ctx: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  opts: { selected?: boolean; label?: string },
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,253,247,0.55)';
  ctx.fill();
  ctx.setLineDash(opts.selected ? [] : [5, 5]);
  ctx.strokeStyle = opts.selected ? '#2f9e9e' : '#c9bb98';
  ctx.lineWidth = opts.selected ? 3 : 2;
  ctx.stroke();
  ctx.setLineDash([]);
  if (opts.label) {
    ctx.fillStyle = '#7a7263';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.label, center.x, center.y + radius + 13);
  }
  ctx.restore();
}

export function draw(
  ctx: CanvasRenderingContext2D,
  layout: Layout,
  view: ViewState,
): void {
  const { display, now } = view;
  ctx.clearRect(0, 0, layout.width, layout.height);

  const cells = display.params.shape
    .map((cell) => ({
      cell,
      key: cellKey(cell),
      point: axialToPoint(cell, layout.hexSize, layout.boardOrigin),
      pile: display.board[cellKey(cell)] ?? null,
    }))
    .sort((a, b) => a.point.y - b.point.y);

  // Board cells.
  for (const { point, pile } of cells) {
    hexPath(ctx, point.x, point.y, layout.hexSize * 0.94);
    ctx.fillStyle = pile ? '#e6dabf' : '#ede5d3';
    ctx.fill();
    ctx.strokeStyle = '#d9cfb4';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Hover highlight under piles/ghost.
  if (view.hoverCell) {
    const p = axialToPoint(view.hoverCell, layout.hexSize, layout.boardOrigin);
    hexPath(ctx, p.x, p.y, layout.hexSize * 0.98);
    if (view.hoverValid) {
      ctx.fillStyle = 'rgba(47,158,158,0.18)';
      ctx.fill();
      ctx.strokeStyle = '#2f9e9e';
      ctx.lineWidth = 3;
      ctx.stroke();
      if (view.drag) {
        drawPile(ctx, p.x, p.y, layout.hexSize, view.drag.pile, {
          alpha: 0.5,
          badge: false,
        });
      }
    } else {
      ctx.strokeStyle = 'rgba(214,90,80,0.75)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Piles on the board, back rows first so stacks overlap correctly.
  for (const { key, point, pile } of cells) {
    if (!pile) continue;
    let scale = 1;
    if (view.settleCell === key) {
      const t = clamp01((now - view.settleStart) / 180);
      scale = 1 + 0.13 * Math.sin(Math.PI * t);
    }
    drawPile(ctx, point.x, point.y, layout.hexSize, pile, { scale });
  }

  // Hold + tray slots and their piles.
  const dealtT = view.dealtStart
    ? clamp01((now - view.dealtStart) / 240)
    : 1;
  const slotSources: { source: Source; slot: typeof layout.holdSlot; pile: Pile | null; label?: string }[] = [
    { source: { kind: 'hold' }, slot: layout.holdSlot, pile: display.hold, label: 'HOLD' },
    ...layout.traySlots.map((slot, i) => ({
      source: { kind: 'tray', index: i } as Source,
      slot,
      pile: display.tray[i] ?? null,
    })),
  ];
  for (const { source, slot, pile, label } of slotSources) {
    const isSelected =
      view.selected !== null &&
      view.selected.kind === source.kind &&
      (source.kind === 'hold' ||
        (view.selected.kind === 'tray' && view.selected.index === source.index));
    drawSlot(ctx, slot.center, slot.radius, {
      selected: isSelected,
      ...(label ? { label } : {}),
    });
    if (pile) {
      const isDragSource =
        view.drag !== null &&
        view.drag.source.kind === source.kind &&
        (source.kind === 'hold' ||
          (view.drag.source.kind === 'tray' &&
            view.drag.source.index === source.index));
      const slideY = source.kind === 'tray' ? (1 - dealtT) * 34 : 0;
      drawPile(
        ctx,
        slot.center.x,
        slot.center.y + slideY,
        layout.trayHexSize,
        pile,
        {
          alpha: isDragSource ? 0.22 : source.kind === 'tray' ? dealtT : 1,
          scale: isSelected ? 1.08 : 1,
        },
      );
    }
  }

  // Flying chips (merge animation).
  for (const flyer of view.flyers) {
    const t = clamp01((now - flyer.start) / flyer.duration);
    const e = easeInOut(t);
    const x = flyer.from.x + (flyer.to.x - flyer.from.x) * e;
    const y =
      flyer.from.y +
      (flyer.to.y - flyer.from.y) * e -
      Math.sin(Math.PI * e) * layout.hexSize * 0.85;
    const color = PALETTE[flyer.color % PALETTE.length]!;
    hexPath(ctx, x, y, flyer.size);
    ctx.fillStyle = color.main;
    ctx.fill();
    ctx.strokeStyle = color.dark;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Completion particles.
  for (const p of view.particles) {
    const t = (now - p.start) / 1000;
    const life = clamp01(1 - (now - p.start) / p.duration);
    if (life <= 0) continue;
    const x = p.x + p.vx * t;
    const y = p.y + p.vy * t + 460 * t * t;
    ctx.beginPath();
    ctx.arc(x, y, 3.2 * life + 1, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE[p.color % PALETTE.length]!.main;
    ctx.globalAlpha = life;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Drag ghost on top of everything.
  if (view.drag) {
    drawPile(ctx, view.drag.pos.x, view.drag.pos.y, layout.hexSize, view.drag.pile, {
      scale: 1.06,
    });
  }

  // Score floaters.
  for (const f of view.floaters) {
    const t = clamp01((now - f.start) / f.duration);
    ctx.save();
    ctx.globalAlpha = 1 - t * t;
    ctx.fillStyle = '#227d7d';
    ctx.font = `800 ${Math.max(17, layout.hexSize * 0.55)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.text, f.x, f.y - t * 46);
    ctx.restore();
  }
}
