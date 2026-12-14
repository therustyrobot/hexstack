/**
 * Core types for Hexstack. Pure logic only — no DOM, no rendering.
 *
 * A pile is a stack of colored chips. `chips` is ordered bottom -> top,
 * so the top color is the last element. Adjacent piles that share a top
 * color merge; a top run of COMPLETE_AT or more same-color chips clears.
 */

export type ColorId = number;

export interface Axial {
  q: number;
  r: number;
}

export interface Pile {
  chips: ColorId[]; // bottom -> top
}

export type Status = 'playing' | 'won' | 'lost';

export interface LevelParams {
  name: string;
  /** Board cells in axial coordinates. */
  shape: Axial[];
  /** Number of active colors this level. */
  colors: number;
  /** Score needed to win. */
  scoreGoal: number;
  /** Fraction of cells pre-occupied at level start (0..1). */
  prefillRatio: number;
}

export interface GameState {
  levelIndex: number;
  params: LevelParams;
  /** Board contents keyed by "q,r". Every shape cell is present; null = empty. */
  board: Record<string, Pile | null>;
  /** Dealt piles waiting to be placed. Refills to 3 when emptied. */
  tray: (Pile | null)[];
  /** One storage slot; swap with a tray pile, or place from it directly. */
  hold: Pile | null;
  score: number;
  status: Status;
  /** Serializable PRNG state, so undo restores the generator exactly. */
  rngState: number;
  moves: number;
  /** Placements since the last completion; feeds generator easement. */
  sinceCompletion: number;
}

/**
 * A game plus its single-step undo snapshot. The snapshot is the exact
 * state before the most recent placement (board, tray, hold, score,
 * generator RNG, status). Undoing consumes it; the next placement
 * re-arms it. Free, unlimited over the course of a game, one step deep.
 */
export interface Game {
  state: GameState;
  undoSnapshot: GameState | null;
}

export type Source = { kind: 'tray'; index: number } | { kind: 'hold' };

/** Events emitted by a placement, in resolution order, for animation. */
export type GameEvent =
  | { type: 'placed'; cell: Axial; source: Source; pile: Pile }
  | { type: 'merge'; from: Axial; to: Axial; color: ColorId; count: number }
  | {
      type: 'complete';
      cell: Axial;
      color: ColorId;
      count: number;
      points: number;
      /** 0 for the first completion of a placement, +1 per chain step. */
      chain: number;
    }
  | { type: 'dealt'; tray: (Pile | null)[] }
  | { type: 'won' }
  | { type: 'lost' };

/** Chips of one color needed on top of a pile to complete and clear. */
export const COMPLETE_AT = 10;

/** Points bonus per chain step beyond the first completion in a placement. */
export const CHAIN_BONUS = 5;

export function cellKey(c: Axial): string {
  return `${c.q},${c.r}`;
}

export function parseKey(key: string): Axial {
  const [q, r] = key.split(',').map(Number);
  return { q: q ?? 0, r: r ?? 0 };
}

export function topColor(pile: Pile): ColorId | null {
  return pile.chips.length > 0 ? pile.chips[pile.chips.length - 1]! : null;
}

/** Number of same-color chips on top of the pile. */
export function topRun(pile: Pile): number {
  const chips = pile.chips;
  if (chips.length === 0) return 0;
  const color = chips[chips.length - 1];
  let n = 0;
  for (let i = chips.length - 1; i >= 0 && chips[i] === color; i--) n++;
  return n;
}

export function clonePile(pile: Pile): Pile {
  return { chips: [...pile.chips] };
}

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}
