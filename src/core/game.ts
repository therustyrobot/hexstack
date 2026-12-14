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
 * Merge rule: whenever adjacent piles share a top color, they merge —
 * anywhere on the board, not just around the placed pile. After each
 * placement, resolution runs to a global fixpoint: repeatedly merge an
 * adjacent matching pair (the larger top run collects; ties go to the
 * most recently placed/changed pile), and when no pair matches, clear
 * any top run of COMPLETE_AT or more, scoring it. Clearing exposes the
 * color underneath, which may match a neighbor and merge again — that's
 * the chain, and it earns CHAIN_BONUS per step past the first
 * completion. Resolution ends only when no adjacent tops match and no
 * run is completable, so matching columns never sit unmerged.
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
  // board biases tops toward colors already in play, so early
  // placements have targets — but a prefilled pile never starts with a
  // top color matching an occupied neighbor, so the board begins at
  // the merge fixpoint instead of cascading on the first placement.
  const cells = rng.shuffle([...params.shape]);
  const prefillCount = Math.round(params.shape.length * params.prefillRatio);
  for (let i = 0; i < prefillCount; i++) {
    const cell = cells[i]!;
    const neighborTops = new Set(
      neighbors(cell)
        .map((n) => board[cellKey(n)])
        .filter((p): p is Pile => !!p && p.chips.length > 0)
        .map((p) => topColor(p)),
    );
    let pile = dealPile(rng, genContext(state));
    for (let attempt = 0; attempt < 12 && neighborTops.has(topColor(pile)); attempt++) {
      pile = dealPile(rng, genContext(state));
    }
    board[cellKey(cell)] = pile;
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

/**
 * Resolve the board to a fixpoint after a placement: merge adjacent
 * matching top colors anywhere on the board until none remain, clearing
 * completable runs (which may expose new matches) along the way.
 *
 * Deterministic ordering, so animation and tests are stable:
 * - Pair choice: prefer a pair touching the most recently changed pile
 *   (the placed pile first), then the larger combined top run, then
 *   shape order.
 * - Collector choice within a pair: the larger top run collects; ties
 *   go to the most recently changed pile, then shape order.
 * - Merges resolve before completions, so a run that can still grow by
 *   merging does; completions then clear most-recent first.
 *
 * Termination: every merge removes one color segment from the board
 * (the donor's top run) and every completion removes one too.
 */
function resolveMerges(
  state: GameState,
  placed: Axial,
  events: GameEvent[],
): { completions: number } {
  let chain = 0;
  let completions = 0;
  const shape = state.params.shape;
  const order = new Map(shape.map((c, i) => [cellKey(c), i]));
  // Recency of last change per cell; higher = more recent.
  const recency = new Map<string, number>();
  let tick = 0;
  recency.set(cellKey(placed), ++tick);
  const recent = (key: string) => recency.get(key) ?? 0;

  for (;;) {
    // Find the best adjacent pair sharing a top color.
    let best: {
      a: Axial;
      b: Axial;
      color: number;
      rank: [number, number, number, number];
    } | null = null;
    for (const cell of shape) {
      const pile = state.board[cellKey(cell)];
      if (!pile || pile.chips.length === 0) continue;
      const color = topColor(pile)!;
      for (const n of neighbors(cell)) {
        const nKey = cellKey(n);
        // Each unordered pair once; skip off-board neighbors.
        if ((order.get(nKey) ?? -1) <= order.get(cellKey(cell))!) continue;
        const neighbor = state.board[nKey];
        if (!neighbor || neighbor.chips.length === 0) continue;
        if (topColor(neighbor) !== color) continue;
        const rank: [number, number, number, number] = [
          Math.max(recent(cellKey(cell)), recent(nKey)),
          topRun(pile) + topRun(neighbor),
          -order.get(cellKey(cell))!,
          -order.get(nKey)!,
        ];
        if (!best || compareRank(rank, best.rank) > 0) {
          best = { a: cell, b: n, color, rank };
        }
      }
    }

    if (best) {
      const { a, b, color } = best;
      const pileA = state.board[cellKey(a)]!;
      const pileB = state.board[cellKey(b)]!;
      const runA = topRun(pileA);
      const runB = topRun(pileB);
      // Larger top run collects; tie -> most recently changed; then shape order.
      const aCollects =
        runA !== runB
          ? runA > runB
          : recent(cellKey(a)) !== recent(cellKey(b))
            ? recent(cellKey(a)) > recent(cellKey(b))
            : order.get(cellKey(a))! < order.get(cellKey(b))!;
      const collectorCell = aCollects ? a : b;
      const donorCell = aCollects ? b : a;
      const collector = aCollects ? pileA : pileB;
      const donor = aCollects ? pileB : pileA;
      const count = topRun(donor);
      donor.chips.length -= count;
      for (let i = 0; i < count; i++) collector.chips.push(color);
      if (donor.chips.length === 0) state.board[cellKey(donorCell)] = null;
      events.push({
        type: 'merge',
        from: donorCell,
        to: collectorCell,
        color,
        count,
      });
      recency.set(cellKey(collectorCell), ++tick);
      // The donor's newly exposed top is the freshest change.
      recency.set(cellKey(donorCell), ++tick);
      continue;
    }

    // No matching pair anywhere: clear a completable run, if any.
    let target: { cell: Axial; rank: [number, number, number] } | null = null;
    for (const cell of shape) {
      const pile = state.board[cellKey(cell)];
      if (!pile || pile.chips.length === 0) continue;
      const run = topRun(pile);
      if (run < COMPLETE_AT) continue;
      const rank: [number, number, number] = [
        recent(cellKey(cell)),
        run,
        -order.get(cellKey(cell))!,
      ];
      if (!target || compareRank(rank, target.rank) > 0) {
        target = { cell, rank };
      }
    }
    if (!target) break;

    const pile = state.board[cellKey(target.cell)]!;
    const color = topColor(pile)!;
    const run = topRun(pile);
    pile.chips.length -= run;
    const points = run + chain * CHAIN_BONUS;
    state.score += points;
    events.push({
      type: 'complete',
      cell: target.cell,
      color,
      count: run,
      points,
      chain,
    });
    chain++;
    completions++;
    if (pile.chips.length === 0) state.board[cellKey(target.cell)] = null;
    recency.set(cellKey(target.cell), ++tick);
    // Loop: the exposed color may match a neighbor.
  }

  return { completions };
}

function compareRank(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return 0;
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
