import { hexagonShape } from '../src/core/hex';
import {
  cellKey,
  type Axial,
  type Game,
  type GameState,
  type Pile,
} from '../src/core/types';

/**
 * Board filled (except center) with a proper 3-coloring — (q + 2r) mod 3
 * changes across every hex edge — so no adjacent tops match and nothing
 * auto-merges. For full-board win/lose setups.
 */
export function coloredBoard(
  except: Record<string, Pile> = {},
): Record<string, Pile> {
  const board: Record<string, Pile> = {};
  for (const cell of hexagonShape(2)) {
    if (cell.q === 0 && cell.r === 0) continue;
    board[cellKey(cell)] = pileOf([(((cell.q + 2 * cell.r) % 3) + 3) % 3, 3]);
  }
  return { ...board, ...except };
}

/** Build a pile from [color, count] runs, bottom first. */
export function pileOf(...runs: [number, number][]): Pile {
  const chips: number[] = [];
  for (const [color, count] of runs) {
    for (let i = 0; i < count; i++) chips.push(color);
  }
  return { chips };
}

export interface StateOptions {
  /** Occupied cells: "q,r" -> pile. All other shape cells start empty. */
  board?: Record<string, Pile>;
  tray?: (Pile | null)[];
  hold?: Pile | null;
  score?: number;
  scoreGoal?: number;
  colors?: number;
  shape?: Axial[];
  rngState?: number;
}

/** Hand-craft a game state for rule tests. Default board: hex radius 2. */
export function makeGame(opts: StateOptions = {}): Game {
  const shape = opts.shape ?? hexagonShape(2);
  const board: Record<string, Pile | null> = {};
  for (const cell of shape) board[cellKey(cell)] = null;
  for (const [key, pile] of Object.entries(opts.board ?? {})) {
    board[key] = pile;
  }
  const state: GameState = {
    levelIndex: 0,
    params: {
      name: 'Test',
      shape,
      colors: opts.colors ?? 4,
      scoreGoal: opts.scoreGoal ?? 1000,
      prefillRatio: 0,
    },
    board,
    tray: opts.tray ?? [pileOf([0, 3]), pileOf([1, 3]), pileOf([2, 3])],
    hold: opts.hold ?? null,
    score: opts.score ?? 0,
    status: 'playing',
    rngState: opts.rngState ?? 12345,
    moves: 0,
    sinceCompletion: 0,
  };
  return { state, undoSnapshot: null };
}
