import { describe, expect, it } from 'vitest';
import { canUndo, place, swapHold, undo } from '../src/core/game';
import { hexagonShape } from '../src/core/hex';
import { cellKey } from '../src/core/types';
import { makeGame, pileOf } from './helpers';

/**
 * Aaron's requirement: a free, single-move undo for accidental
 * placements, always available — including from won/lost states.
 */
describe('undo', () => {
  it('is unavailable before any placement', () => {
    const game = makeGame();
    expect(canUndo(game)).toBe(false);
    expect(undo(game)).toBe(game);
  });

  it('restores the exact prior state: board, tray, hold, score, RNG', () => {
    const game = makeGame({
      board: { '1,0': pileOf([2, 2], [1, 4]) },
      tray: [pileOf([0, 3], [1, 8]), pileOf([3, 4]), null],
      hold: pileOf([2, 5]),
      score: 40,
      rngState: 987654,
    });
    const before = structuredClone(game.state);

    const { game: placed } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(placed.state).not.toEqual(before);
    expect(canUndo(placed)).toBe(true);

    const restored = undo(placed);
    expect(restored.state).toEqual(before);
    expect(canUndo(restored)).toBe(false);
  });

  it('restores generator state: replaying the placement deals identically', () => {
    // Tray has one pile left, so the placement triggers a deal of 3.
    const game = makeGame({
      tray: [pileOf([1, 3]), null, null],
      rngState: 424242,
    });
    const first = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    const dealtFirst = structuredClone(first.game.state.tray);

    const restored = undo(first.game);
    const second = place(restored, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(second.game.state.tray).toEqual(dealtFirst);
    expect(second.game.state).toEqual(first.game.state);
  });

  it('works from the lost state (accidental game-ending placement)', () => {
    const shape = hexagonShape(2);
    const board: Record<string, ReturnType<typeof pileOf>> = {};
    for (const cell of shape) {
      if (cell.q === 0 && cell.r === 0) continue;
      board[cellKey(cell)] = pileOf([2, 3]);
    }
    const game = makeGame({ board, tray: [pileOf([1, 3]), null, null] });
    const before = structuredClone(game.state);

    const { game: lost } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(lost.state.status).toBe('lost');
    expect(canUndo(lost)).toBe(true);

    const restored = undo(lost);
    expect(restored.state.status).toBe('playing');
    expect(restored.state).toEqual(before);
  });

  it('works from the won state', () => {
    const game = makeGame({
      board: { '1,0': pileOf([1, 6]) },
      tray: [pileOf([1, 5]), null, null],
      scoreGoal: 10,
    });
    const { game: won } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(won.state.status).toBe('won');

    const restored = undo(won);
    expect(restored.state.status).toBe('playing');
    expect(restored.state.score).toBe(0);
  });

  it('is one step only, and re-arms on the next placement', () => {
    const game = makeGame();
    const p1 = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 }).game;
    const u1 = undo(p1);
    expect(canUndo(u1)).toBe(false);
    expect(undo(u1)).toBe(u1); // second undo: no-op

    const p2 = place(u1, { kind: 'tray', index: 1 }, { q: 1, r: 0 }).game;
    expect(canUndo(p2)).toBe(true);
    const u2 = undo(p2);
    expect(u2.state).toEqual(u1.state);
  });

  it('hold swaps do not consume or clear the undo snapshot', () => {
    const game = makeGame({
      tray: [pileOf([1, 3]), pileOf([2, 3]), pileOf([3, 3])],
      hold: null,
    });
    const before = structuredClone(game.state);
    const placed = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 }).game;
    const swapped = swapHold(placed, 1);
    expect(swapped.state.hold).toEqual(pileOf([2, 3]));
    expect(canUndo(swapped)).toBe(true);

    // Undo still targets the placement, restoring pre-placement hold/tray.
    const restored = undo(swapped);
    expect(restored.state).toEqual(before);
  });

  it('undoing a hold placement returns the pile to the hold slot', () => {
    const game = makeGame({ hold: pileOf([1, 4]) });
    const placed = place(game, { kind: 'hold' }, { q: 0, r: 0 }).game;
    expect(placed.state.hold).toBeNull();
    const restored = undo(placed);
    expect(restored.state.hold).toEqual(pileOf([1, 4]));
    expect(restored.state.board['0,0']).toBeNull();
  });
});
