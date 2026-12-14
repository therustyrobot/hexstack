import { dealPile, type GenContext } from './generator';
import { neighbors } from './hex';
import { levelParams } from './levels';
import { Rng } from './rng';
import {
  CHAIN_BONUS,
  COMPLETE_AT,
  cellKey,
  clonePile,
  cloneState,
  topColor,
  topRun,
  type Axial,
  type Game,
  type GameEvent,
  type GameState,
  type Pile,
  type Source,
} from './types';

/**
 * Game rules. All functions are pure: they take a Game and return a new
 * Game plus the events that happened, in resolution order, so the view
 * can animate exactly what the logic did.
 *
 * Merge rule: the placed pile is the collector. Neighboring piles whose
 * top color matches the collector's top color flow their whole top run
 * into it. When the collector's top run reaches COMPLETE_AT it clears
 * and scores; the color exposed underneath becomes the new top and can
 * pull from neighbors again — that's the chain. Resolution repeats
 * until nothing merges and nothing completes.
 *
 * Undo: place() snapshots the exact pre-placement state (board, tray,
 * hold, score, generator RNG, status). undo() restores it wholesale —
 * including from won/lost, so an accidental game-ending placement is
 * always recoverable. One step deep; undoing consumes the snapshot and
 * the next placement re-arms it. Hold swaps are free and reversible by
 * swapping back, so they don't touch the snapshot.
 */

export function boardTops(state: GameState): GenContext['boardTops'] {
  const tops: GenContext['boardTops'] = [];
  for (const pile of Object.values(state.board)) {
    if (pile && pile.chips.length > 0) {
      tops.push({ color: topColor(pile)!, run: topRun(pile) });
    }
  }
  return tops;
}

export function freeCellCount(state: GameState): number {
  let n = 0;
  for (const pile of Object.values(state.board)) if (!pile) n++;
  return n;
}

function genContext(state: GameState): GenContext {
  return {
    colors: state.params.colors,
    boardTops: boardTops(state),
    freeCells: freeCellCount(state),
    totalCells: state.params.shape.length,
    sinceCompletion: state.sinceCompletion,
  };
}

export function newGame(levelIndex: number, seed: number): Game {
  const params = levelParams(levelIndex);
  const rng = new Rng(seed);
  const board: Record<string, Pile | null> = {};
  for (const cell of params.shape) board[cellKey(cell)] = null;

  const state: GameState = {
    levelIndex,
    params,
    board,
    tray: [null, null, null],
    hold: null,
    score: 0,
    status: 'playing',
    rngState: rng.state,
    moves: 0,
    sinceCompletion: 0,
  };

  // Pre-occupy a fraction of cells. Generating against the growing
  // board clusters matching tops, so early placements have targets.
  const cells = rng.shuffle([...params.shape]);
  const prefillCount = Math.round(params.shape.length * params.prefillRatio);
  for (let i = 0; i < prefillCount; i++) {
    const cell = cells[i]!;
    board[cellKey(cell)] = dealPile(rng, genContext(state));
  }

  for (let i = 0; i < state.tray.length; i++) {
    state.tray[i] = dealPile(rng, genContext(state));
  }
  state.rngState = rng.state;
  return { state, undoSnapshot: null };
}

export function pileAt(state: GameState, source: Source): Pile | null {
  return source.kind === 'hold' ? state.hold : (state.tray[source.index] ?? null);
}

export function canPlace(state: GameState, source: Source, cell: Axial): boolean {
  if (state.status !== 'playing') return false;
  if (!pileAt(state, source)) return false;
  const key = cellKey(cell);
  return key in state.board && state.board[key] === null;
}

function resolveMerges(
  state: GameState,
  placed: Axial,
  events: GameEvent[],
): { completions: number } {
  let chain = 0;
  let completions = 0;

  for (;;) {
    const collector = state.board[cellKey(placed)];
    if (!collector || collector.chips.length === 0) break;
    const color = topColor(collector)!;

    // Pull matching top runs from every neighbor, in direction order.
    let merged = false;
    for (const n of neighbors(placed)) {
      const neighbor = state.board[cellKey(n)];
      if (!neighbor || neighbor.chips.length === 0) continue;
      if (topColor(neighbor) !== color) continue;
      const count = topRun(neighbor);
      neighbor.chips.length -= count;
      for (let i = 0; i < count; i++) collector.chips.push(color);
      if (neighbor.chips.length === 0) state.board[cellKey(n)] = null;
      events.push({ type: 'merge', from: n, to: placed, color, count });
      merged = true;
    }
    if (merged) continue;

    // Nothing left to pull: complete if the top run is big enough.
    const run = topRun(collector);
    if (run >= COMPLETE_AT) {
      collector.chips.length -= run;
      const points = run + chain * CHAIN_BONUS;
      state.score += points;
      events.push({
        type: 'complete',
        cell: placed,
        color,
        count: run,
        points,
        chain,
      });
      chain++;
      completions++;
      if (collector.chips.length === 0) {
        state.board[cellKey(placed)] = null;
        break;
      }
      continue; // exposed color may merge or complete again
    }
    break;
  }

  return { completions };
}

export function place(
  game: Game,
  source: Source,
  cell: Axial,
): { game: Game; events: GameEvent[] } {
  if (!canPlace(game.state, source, cell)) return { game, events: [] };

  // Snapshot first: this is the undo point, exact and complete.
  const undoSnapshot = cloneState(game.state);
  const state = cloneState(game.state);
  const events: GameEvent[] = [];

  const pile = pileAt(state, source)!;
  if (source.kind === 'hold') state.hold = null;
  else state.tray[source.index] = null;
  state.board[cellKey(cell)] = pile;
  state.moves++;
  events.push({ type: 'placed', cell, source, pile: clonePile(pile) });

  const { completions } = resolveMerges(state, cell, events);
  state.sinceCompletion =
    completions > 0 ? 0 : state.sinceCompletion + 1;

  // Refill the tray when it's been emptied.
  const trayEmpty: boolean = state.tray.every((p) => p === null);
  if (trayEmpty) {
    const rng = new Rng(state.rngState);
    for (let i = 0; i < state.tray.length; i++) {
      state.tray[i] = dealPile(rng, genContext(state));
    }
    state.rngState = rng.state;
    events.push({ type: 'dealt', tray: state.tray.map((p) => p && clonePile(p)) });
  }

  if (state.score >= state.params.scoreGoal) {
    state.status = 'won';
    events.push({ type: 'won' });
  } else if (freeCellCount(state) === 0) {
    state.status = 'lost';
    events.push({ type: 'lost' });
  }

  return { game: { state, undoSnapshot }, events };
}

/**
 * Swap a tray pile with the hold slot. Free and self-reversing, so it
 * deliberately does not create or clear the undo snapshot.
 */
export function swapHold(game: Game, trayIndex: number): Game {
  if (game.state.status !== 'playing') return game;
  const state = cloneState(game.state);
  const trayPile = state.tray[trayIndex] ?? null;
  state.tray[trayIndex] = state.hold;
  state.hold = trayPile;
  return { state, undoSnapshot: game.undoSnapshot };
}

export function canUndo(game: Game): boolean {
  return game.undoSnapshot !== null;
}

/**
 * Restore the exact state before the last placement. Works from won
 * and lost too. Consumes the snapshot; a second undo is a no-op until
 * the next placement re-arms it.
 */
export function undo(game: Game): Game {
  if (!game.undoSnapshot) return game;
  return { state: game.undoSnapshot, undoSnapshot: null };
}
