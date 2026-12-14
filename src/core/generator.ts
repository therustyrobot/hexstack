import { Rng } from './rng';
import type { ColorId, Pile } from './types';

/**
 * Adaptive pile generator — the feel-critical piece.
 *
 * Dealt piles are biased so their top color matches colors already on
 * top of board piles (weighted toward bigger top runs, which are closest
 * to completing). The bias strengthens as the board fills and as the
 * player goes longer without a completion, and multi-color piles get
 * rarer when space is tight. This is what keeps the game calm instead
 * of random-death: help arrives exactly when the board gets scary.
 *
 * All tuning numbers here are original to this clone.
 */

export interface GenContext {
  /** Active color count for the level. */
  colors: number;
  /** Top color + run size of every pile currently on the board. */
  boardTops: { color: ColorId; run: number }[];
  freeCells: number;
  totalCells: number;
  /** Placements since the last completion (easement input). */
  sinceCompletion: number;
}

const SIZE_WEIGHTS = [0.5, 0.32, 0.12, 0.04, 0.02]; // sizes 3..7
const COLOR_COUNT_WEIGHTS = [0.24, 0.44, 0.32]; // 1, 2, 3 colors
const COLOR_COUNT_WEIGHTS_TIGHT = [0.44, 0.42, 0.14];

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/** Probability the dealt top color is drawn from board tops. */
export function biasStrength(ctx: GenContext): number {
  const tightness = 1 - ctx.freeCells / Math.max(1, ctx.totalCells);
  const streakHelp = Math.min(0.1, ctx.sinceCompletion * 0.015);
  return clamp01(0.08 + 0.28 * tightness + streakHelp);
}

function pickTopColor(rng: Rng, ctx: GenContext): ColorId {
  if (ctx.boardTops.length > 0 && rng.next() < biasStrength(ctx)) {
    // Weight by run size: piles near completion attract more help.
    const weights = ctx.boardTops.map((t) => t.run);
    return ctx.boardTops[rng.weighted(weights)]!.color;
  }
  return rng.int(ctx.colors);
}

function pickOtherColor(
  rng: Rng,
  colors: number,
  exclude: ColorId,
): ColorId {
  if (colors <= 1) return exclude;
  let c = rng.int(colors - 1);
  if (c >= exclude) c++;
  return c;
}

/** Split `total` chips into `runs` positive parts, favoring the top run. */
function splitRuns(rng: Rng, total: number, runs: number): number[] {
  const parts = new Array<number>(runs).fill(1);
  let remaining = total - runs;
  while (remaining > 0) {
    // Top run (last) gets extra weight so merges complete sooner.
    const weights = parts.map((_, i) => (i === runs - 1 ? 1.35 : 1));
    parts[rng.weighted(weights)]!++;
    remaining--;
  }
  return parts;
}

export function dealPile(rng: Rng, ctx: GenContext): Pile {
  const tight = ctx.freeCells / Math.max(1, ctx.totalCells) < 0.3;
  const colorCount =
    rng.weighted(tight ? COLOR_COUNT_WEIGHTS_TIGHT : COLOR_COUNT_WEIGHTS) + 1;
  const total = rng.weighted(SIZE_WEIGHTS) + 3;
  const runs = splitRuns(rng, total, Math.min(colorCount, total));

  const top = pickTopColor(rng, ctx);
  // Build run colors top-down so adjacent runs always differ.
  const runColors: ColorId[] = new Array(runs.length);
  runColors[runs.length - 1] = top;
  for (let i = runs.length - 2; i >= 0; i--) {
    runColors[i] = pickOtherColor(rng, ctx.colors, runColors[i + 1]!);
  }

  const chips: ColorId[] = [];
  for (let i = 0; i < runs.length; i++) {
    for (let n = 0; n < runs[i]!; n++) chips.push(runColors[i]!);
  }
  return { chips };
}
