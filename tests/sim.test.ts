import { describe, expect, it } from 'vitest';
import { freeCellCount, newGame, place } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { parseKey, type Game, type Source } from '../src/core/types';

/**
 * Tuning simulation: a greedy bot plays full levels so we can check the
 * generator produces the intended feel — completions every few
 * placements, wins achievable but not automatic, rare random-death.
 * The bot is deliberately mediocre (one-ply greedy, never uses hold),
 * so a human should do at least this well.
 */

interface SimResult {
  won: boolean;
  moves: number;
  completions: number;
  score: number;
}

function greedyMove(game: Game, rng: Rng): Game {
  const { state } = game;
  const sources: Source[] = [];
  state.tray.forEach((p, i) => {
    if (p) sources.push({ kind: 'tray', index: i });
  });
  if (state.hold) sources.push({ kind: 'hold' });
  const empties = Object.entries(state.board)
    .filter(([, p]) => p === null)
    .map(([key]) => parseKey(key));

  let best: { game: Game; value: number } | null = null;
  for (const source of sources) {
    for (const cell of empties) {
      const { game: next, events } = place(game, source, cell);
      const completions = events.filter((e) => e.type === 'complete').length;
      const mergeChips = events.reduce(
        (sum, e) => sum + (e.type === 'merge' ? e.count : 0),
        0,
      );
      const value =
        (next.state.score - state.score) * 20 +
        completions * 50 +
        mergeChips * 2 +
        freeCellCount(next.state) +
        rng.next() * 0.5; // tie-break jitter
      if (!best || value > best.value) best = { game: next, value };
    }
  }
  return best!.game;
}

function casualMove(game: Game, rng: Rng): Game {
  // Human proxy: mostly greedy, but 30% of placements are careless.
  if (rng.next() >= 0.3) return greedyMove(game, rng);
  const { state } = game;
  const sources: Source[] = [];
  state.tray.forEach((p, i) => {
    if (p) sources.push({ kind: 'tray', index: i });
  });
  if (state.hold) sources.push({ kind: 'hold' });
  const empties = Object.entries(state.board)
    .filter(([, p]) => p === null)
    .map(([key]) => parseKey(key));
  const source = sources[rng.int(sources.length)]!;
  const cell = empties[rng.int(empties.length)]!;
  return place(game, source, cell).game;
}

function playLevel(levelIndex: number, seed: number): SimResult {
  let game = newGame(levelIndex, seed);
  const rng = new Rng(seed ^ 0xabcdef);
  let completions = 0;
  let guard = 0;
  while (game.state.status === 'playing' && guard++ < 400) {
    const before = game.state.score;
    game = casualMove(game, rng);
    if (game.state.score > before) completions++;
  }
  return {
    won: game.state.status === 'won',
    moves: game.state.moves,
    completions,
    score: game.state.score,
  };
}

function runBatch(levelIndex: number, games: number) {
  const results: SimResult[] = [];
  for (let seed = 1; seed <= games; seed++) {
    results.push(playLevel(levelIndex, seed * 7919));
  }
  const wins = results.filter((r) => r.won).length;
  const avg = (f: (r: SimResult) => number) =>
    results.reduce((s, r) => s + f(r), 0) / results.length;
  return {
    winRate: wins / results.length,
    avgMoves: avg((r) => r.moves),
    avgCompletions: avg((r) => r.completions),
    avgScore: avg((r) => r.score),
  };
}

describe('simulation tuning', () => {
  it(
    'level 1 is winnable but not automatic for a casual bot',
    () => {
      const stats = runBatch(0, 150);
      console.log('level 1 sim:', stats);
      expect(stats.winRate).toBeGreaterThan(0.55);
      // Completions should land every few placements.
      expect(stats.avgMoves / Math.max(1, stats.avgCompletions)).toBeLessThan(6);
    },
    60_000,
  );

  it(
    'level 4 (5 colors) stays playable',
    () => {
      const stats = runBatch(3, 100);
      console.log('level 4 sim:', stats);
      expect(stats.winRate).toBeGreaterThan(0.3);
      expect(stats.winRate).toBeLessThan(0.98);
      expect(stats.avgMoves / Math.max(1, stats.avgCompletions)).toBeLessThan(7);
    },
    60_000,
  );
});

describe('tension', () => {
  it(
    'failure is reachable when levels run long (casual bot, level 4 params, 3x goal)',
    () => {
      let wins = 0;
      const games = 60;
      for (let seed = 1; seed <= games; seed++) {
        let game = newGame(3, seed * 104729);
        game = {
          ...game,
          state: {
            ...game.state,
            params: { ...game.state.params, scoreGoal: game.state.params.scoreGoal * 3 },
          },
        };
        const rng = new Rng(seed ^ 0x1234);
        let guard = 0;
        while (game.state.status === 'playing' && guard++ < 400) {
          game = casualMove(game, rng);
        }
        if (game.state.status === 'won') wins++;
      }
      console.log('level 4 params, 3x goal winRate:', wins / games);
      // The generator is deliberately helpful (calm game), but a long
      // level must still be losable or the fail state is decorative.
      expect(wins / games).toBeLessThan(0.9);
    },
    120_000,
  );
});
