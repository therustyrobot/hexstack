import { describe, expect, it } from 'vitest';
import { canPlace, newGame, place, swapHold } from '../src/core/game';
import { hexagonShape } from '../src/core/hex';
import { cellKey } from '../src/core/types';
import { makeGame, pileOf } from './helpers';

describe('merge resolution', () => {
  it('pulls only the matching top run from a neighbor', () => {
    const game = makeGame({
      board: { '1,0': pileOf([2, 2], [1, 3]) }, // green below, blue top
      tray: [pileOf([1, 4]), pileOf([0, 3]), pileOf([3, 3])],
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });

    expect(after.state.board['0,0']).toEqual(pileOf([1, 7]));
    expect(after.state.board['1,0']).toEqual(pileOf([2, 2]));
    expect(events.map((e) => e.type)).toEqual(['placed', 'merge']);
  });

  it('empties a neighbor whose whole pile flows in', () => {
    const game = makeGame({
      board: { '1,0': pileOf([1, 3]) },
      tray: [pileOf([1, 4]), pileOf([0, 3]), pileOf([3, 3])],
    });
    const { game: after } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.board['1,0']).toBeNull();
    expect(after.state.board['0,0']).toEqual(pileOf([1, 7]));
  });

  it('merges from multiple neighbors in one placement', () => {
    const game = makeGame({
      board: {
        '1,0': pileOf([1, 2]),
        '0,1': pileOf([3, 1], [1, 2]),
        '-1,0': pileOf([2, 5]), // different top: untouched
      },
      tray: [pileOf([1, 3]), null, null],
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.board['0,0']).toEqual(pileOf([1, 7]));
    expect(after.state.board['1,0']).toBeNull();
    expect(after.state.board['0,1']).toEqual(pileOf([3, 1]));
    expect(after.state.board['-1,0']).toEqual(pileOf([2, 5]));
    expect(events.filter((e) => e.type === 'merge')).toHaveLength(2);
  });

  it('does not merge when top colors differ', () => {
    const game = makeGame({
      board: { '1,0': pileOf([2, 6]) },
      tray: [pileOf([1, 4]), pileOf([0, 3]), pileOf([3, 3])],
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.board['0,0']).toEqual(pileOf([1, 4]));
    expect(events.map((e) => e.type)).toEqual(['placed']);
  });
});

describe('completion', () => {
  it('clears a top run of 10+, scores it, and frees the cell', () => {
    const game = makeGame({
      board: { '1,0': pileOf([1, 6]) },
      tray: [pileOf([1, 5]), null, null],
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.board['0,0']).toBeNull();
    expect(after.state.score).toBe(11); // 6 + 5 chips cleared
    const complete = events.find((e) => e.type === 'complete');
    expect(complete).toMatchObject({ color: 1, count: 11, points: 11, chain: 0 });
  });

  it('chains: completion exposes a new top color that merges and completes', () => {
    const game = makeGame({
      board: {
        '1,0': pileOf([2, 2], [1, 4]), // blue top flows in first
        '0,1': pileOf([3, 1], [0, 7]), // red top waits underneath
      },
      // Placed pile: red below, blue on top.
      tray: [pileOf([0, 3], [1, 8]), pileOf([3, 3]), pileOf([2, 3])],
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });

    expect(events.map((e) => e.type)).toEqual([
      'placed',
      'merge', // blue 4 in -> run of 12
      'complete', // blue clears, red exposed
      'merge', // red 7 in -> run of 10
      'complete', // red clears with chain bonus
    ]);
    // 12 for blue + (10 + 5 chain bonus) for red.
    expect(after.state.score).toBe(27);
    expect(after.state.board['0,0']).toBeNull();
    expect(after.state.board['1,0']).toEqual(pileOf([2, 2]));
    expect(after.state.board['0,1']).toEqual(pileOf([3, 1]));
  });

  it('keeps chips below a completed run', () => {
    const game = makeGame({
      board: { '1,0': pileOf([1, 5]) },
      tray: [pileOf([0, 2], [1, 5]), null, null],
    });
    const { game: after } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.board['0,0']).toEqual(pileOf([0, 2]));
    expect(after.state.score).toBe(10);
  });
});

describe('win / lose', () => {
  it('wins when the score goal is reached', () => {
    const game = makeGame({
      board: { '1,0': pileOf([1, 6]) },
      tray: [pileOf([1, 5]), null, null],
      scoreGoal: 10,
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.status).toBe('won');
    expect(events.at(-1)).toEqual({ type: 'won' });
  });

  it('loses when the board fills with no completion', () => {
    const shape = hexagonShape(2);
    const board: Record<string, ReturnType<typeof pileOf>> = {};
    for (const cell of shape) {
      if (cell.q === 0 && cell.r === 0) continue;
      board[cellKey(cell)] = pileOf([2, 3]); // green tops everywhere
    }
    const game = makeGame({
      board,
      tray: [pileOf([1, 3]), null, null], // blue: matches nothing
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.status).toBe('lost');
    expect(events.at(-1)).toEqual({ type: 'lost' });
  });

  it('win takes precedence when the goal is reached on a full board', () => {
    const shape = hexagonShape(2);
    const board: Record<string, ReturnType<typeof pileOf>> = {};
    for (const cell of shape) {
      if (cell.q === 0 && cell.r === 0) continue;
      board[cellKey(cell)] = pileOf([2, 3]);
    }
    board['1,0'] = pileOf([2, 1], [1, 5]); // blue top next to placement
    const game = makeGame({
      board,
      tray: [pileOf([0, 2], [1, 5]), null, null], // completes blue, red remains
      scoreGoal: 10,
    });
    const { game: after } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.score).toBe(10);
    expect(after.state.status).toBe('won');
  });
});

describe('placement rules', () => {
  it('rejects occupied and off-board cells', () => {
    const game = makeGame({ board: { '0,0': pileOf([1, 3]) } });
    expect(canPlace(game.state, { kind: 'tray', index: 0 }, { q: 0, r: 0 })).toBe(false);
    expect(canPlace(game.state, { kind: 'tray', index: 0 }, { q: 9, r: 9 })).toBe(false);
    expect(canPlace(game.state, { kind: 'tray', index: 0 }, { q: 1, r: 0 })).toBe(true);
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after).toBe(game);
    expect(events).toEqual([]);
  });

  it('refills the tray with 3 dealt piles when emptied', () => {
    const game = makeGame({ tray: [pileOf([1, 3]), null, null] });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.tray.every((p) => p !== null)).toBe(true);
    expect(events.some((e) => e.type === 'dealt')).toBe(true);
  });

  it('places from the hold slot', () => {
    const game = makeGame({ hold: pileOf([1, 4]) });
    const { game: after } = place(game, { kind: 'hold' }, { q: 0, r: 0 });
    expect(after.state.hold).toBeNull();
    expect(after.state.board['0,0']).toEqual(pileOf([1, 4]));
  });

  it('swapHold exchanges tray and hold piles', () => {
    const game = makeGame({
      tray: [pileOf([1, 3]), pileOf([2, 3]), null],
      hold: pileOf([0, 5]),
    });
    const after = swapHold(game, 1);
    expect(after.state.tray[1]).toEqual(pileOf([0, 5]));
    expect(after.state.hold).toEqual(pileOf([2, 3]));
  });
});

describe('newGame', () => {
  it('deals a tray, prefills some cells, and is deterministic per seed', () => {
    const a = newGame(0, 42);
    const b = newGame(0, 42);
    expect(a.state).toEqual(b.state);
    expect(a.state.tray.every((p) => p !== null)).toBe(true);
    const occupied = Object.values(a.state.board).filter(Boolean).length;
    expect(occupied).toBeGreaterThan(0);
    expect(occupied).toBeLessThan(a.state.params.shape.length);
    expect(a.state.status).toBe('playing');
    expect(a.undoSnapshot).toBeNull();
  });
});
