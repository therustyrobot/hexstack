import { describe, expect, it } from 'vitest';
import { canPlace, newGame, place, swapHold, undo } from '../src/core/game';
import { hexagonShape, neighbors } from '../src/core/hex';
import { Rng } from '../src/core/rng';
import { cellKey, topColor, type Pile, type Source } from '../src/core/types';
import { coloredBoard, makeGame, pileOf } from './helpers';

function expectFixpoint(board: Record<string, Pile | null>): void {
  for (const [key, pile] of Object.entries(board)) {
    if (!pile || pile.chips.length === 0) continue;
    const [q, r] = key.split(',').map(Number);
    for (const n of neighbors({ q: q!, r: r! })) {
      const other = board[cellKey(n)];
      if (!other || other.chips.length === 0) continue;
      expect(topColor(other)).not.toBe(topColor(pile));
    }
  }
}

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

describe('global merge fixpoint (regression)', () => {
  it('merges three mutually adjacent same-top piles left unmerged (2/2/8)', () => {
    // Aaron's screenshot: red tops of 2, 2, and 8 sitting adjacent and
    // unmerged because none of them was the placed pile. A placement
    // elsewhere must now resolve them: 8 collects both 2s and completes.
    const game = makeGame({
      board: {
        '0,0': pileOf([0, 8]),
        '1,0': pileOf([1, 2], [0, 2]),
        '0,1': pileOf([3, 2], [0, 2]),
      },
      tray: [pileOf([2, 3]), null, null],
      score: 77,
      scoreGoal: 80,
    });
    const { game: after, events } = place(
      game,
      { kind: 'tray', index: 0 },
      { q: -2, r: 2 }, // far from the red cluster
    );

    const merges = events.filter((e) => e.type === 'merge');
    expect(merges).toHaveLength(2);
    expect(merges.every((e) => e.type === 'merge' && e.to.q === 0 && e.to.r === 0)).toBe(true);
    const complete = events.find((e) => e.type === 'complete');
    expect(complete).toMatchObject({ cell: { q: 0, r: 0 }, color: 0, count: 12 });
    expect(after.state.board['0,0']).toBeNull();
    expect(after.state.board['1,0']).toEqual(pileOf([1, 2]));
    expect(after.state.board['0,1']).toEqual(pileOf([3, 2]));
    expect(after.state.score).toBe(77 + 12);
    expect(after.state.status).toBe('won');
    expectFixpoint(after.state.board);

    // Undo still restores the exact pre-placement state, unmerged reds included.
    expect(undo(after).state).toEqual(game.state);
  });

  it('completion exposes a top matching a neighbor, neither pile placed', () => {
    const game = makeGame({
      board: {
        '0,0': pileOf([0, 4], [1, 6]), // red under blue
        '1,0': pileOf([0, 3]), // red top waiting
        '0,1': pileOf([1, 5]), // blue top
      },
      tray: [pileOf([1, 5]), null, null],
    });
    // Placed blue flows into 0,0, which also pulls 0,1's blue, completes
    // for 16, and exposes red — which then merges with 1,0's red even
    // though neither red pile was placed.
    const { game: after, events } = place(
      game,
      { kind: 'tray', index: 0 },
      { q: -1, r: 0 },
    );

    expect(events.map((e) => e.type)).toEqual([
      'placed',
      'merge', // placed blue 5 into 0,0
      'merge', // 0,1 blue 5 into 0,0
      'complete', // blue 16 clears at 0,0, red exposed
      'merge', // 1,0 red 3 into 0,0
      'dealt',
    ]);
    expect(after.state.score).toBe(16);
    expect(after.state.board['0,0']).toEqual(pileOf([0, 7]));
    expect(after.state.board['1,0']).toBeNull();
    expect(after.state.board['0,1']).toBeNull();
    expect(after.state.board['-1,0']).toBeNull();
    expectFixpoint(after.state.board);
  });

  it('a merge exposing matching tops between non-placed piles cascades', () => {
    const game = makeGame({
      board: {
        '0,0': pileOf([0, 3], [1, 2]), // red under blue
        '1,0': pileOf([0, 3]), // red top
        '0,1': pileOf([1, 4]), // blue top, not adjacent to placement
      },
      tray: [pileOf([1, 3]), null, null],
    });
    // Placed blue pulls 0,0's blue out, exposing red next to 1,0's red;
    // those two non-placed piles must merge without further input.
    const { game: after, events } = place(
      game,
      { kind: 'tray', index: 0 },
      { q: -1, r: 0 },
    );

    expect(events.map((e) => e.type)).toEqual(['placed', 'merge', 'merge', 'dealt']);
    expect(after.state.board['-1,0']).toEqual(pileOf([1, 5]));
    expect(after.state.board['0,0']).toEqual(pileOf([0, 6]));
    expect(after.state.board['1,0']).toBeNull();
    expect(after.state.board['0,1']).toEqual(pileOf([1, 4]));
    expectFixpoint(after.state.board);
  });

  it('board is at the merge fixpoint after every placement in real games', () => {
    for (const levelIndex of [0, 3, 7]) {
      for (let seed = 1; seed <= 12; seed++) {
        let game = newGame(levelIndex, seed * 31337);
        expectFixpoint(game.state.board); // prefill starts resolved
        const rng = new Rng(seed ^ 0xbeef);
        let guard = 0;
        while (game.state.status === 'playing' && guard++ < 300) {
          const sources: Source[] = game.state.tray
            .map((p, i) => (p ? { kind: 'tray' as const, index: i } : null))
            .filter((s) => s !== null);
          if (game.state.hold) sources.push({ kind: 'hold' });
          const empties = game.state.params.shape.filter(
            (c) => game.state.board[cellKey(c)] === null,
          );
          if (sources.length === 0 || empties.length === 0) break;
          const source = sources[rng.int(sources.length)]!;
          const cell = empties[rng.int(empties.length)]!;
          game = place(game, source, cell).game;
          expectFixpoint(game.state.board);
        }
      }
    }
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
    // Proper 3-coloring: no adjacent tops match, so nothing merges.
    // (The old version of this test used green tops everywhere, which
    // only stayed put under the old placed-pile-only merge rule.)
    const game = makeGame({
      board: coloredBoard(),
      tray: [pileOf([0, 3]), null, null], // center neighbors are colors 1 and 2
    });
    const { game: after, events } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(events.map((e) => e.type)).toEqual(['placed', 'dealt', 'lost']);
    expect(after.state.status).toBe('lost');
  });

  it('win takes precedence when the goal is reached on a full board', () => {
    const game = makeGame({
      board: coloredBoard({
        '1,0': pileOf([3, 2], [1, 5]), // blue top next to placement
        '0,-1': pileOf([3, 1], [1, 3]), // blue top on the other side
        '-1,1': pileOf([1, 1], [3, 3]), // keep this neighbor non-blue
      }),
      tray: [pileOf([0, 2], [1, 5]), null, null], // blue completes, red remains
      scoreGoal: 10,
    });
    const { game: after } = place(game, { kind: 'tray', index: 0 }, { q: 0, r: 0 });
    expect(after.state.score).toBe(13); // 5 + 5 + 3 blue chips
    // Board is completely full, yet reaching the goal wins.
    expect(Object.values(after.state.board).every((p) => p !== null)).toBe(true);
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
