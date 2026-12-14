import { describe, expect, it } from 'vitest';
import { dealPile, type GenContext } from '../src/core/generator';
import { Rng } from '../src/core/rng';
import { topColor } from '../src/core/types';

function ctx(overrides: Partial<GenContext> = {}): GenContext {
  return {
    colors: 4,
    boardTops: [],
    freeCells: 12,
    totalCells: 19,
    sinceCompletion: 0,
    ...overrides,
  };
}

function distinctRuns(chips: number[]): number {
  let runs = 0;
  for (let i = 0; i < chips.length; i++) {
    if (i === 0 || chips[i] !== chips[i - 1]) runs++;
  }
  return runs;
}

describe('generator', () => {
  it('deals valid piles: 3-7 chips, 1-3 colors, colors in range', () => {
    const rng = new Rng(7);
    const context = ctx({
      boardTops: [
        { color: 0, run: 3 },
        { color: 2, run: 5 },
      ],
    });
    for (let i = 0; i < 1000; i++) {
      const pile = dealPile(rng, context);
      expect(pile.chips.length).toBeGreaterThanOrEqual(3);
      expect(pile.chips.length).toBeLessThanOrEqual(7);
      expect(distinctRuns(pile.chips)).toBeLessThanOrEqual(3);
      for (const c of pile.chips) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThan(4);
      }
    }
  });

  it('is deterministic for a given seed', () => {
    const context = ctx({ boardTops: [{ color: 1, run: 4 }] });
    const a = new Rng(99);
    const b = new Rng(99);
    const seqA = Array.from({ length: 50 }, () => dealPile(a, context));
    const seqB = Array.from({ length: 50 }, () => dealPile(b, context));
    expect(seqA).toEqual(seqB);
    expect(a.state).toBe(b.state);
  });

  it('biases dealt top color toward board tops', () => {
    const rng = new Rng(1234);
    const context = ctx({ boardTops: [{ color: 2, run: 6 }] });
    let matches = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      if (topColor(dealPile(rng, context)) === 2) matches++;
    }
    // Uniform would be 25%; bias should push this clearly above.
    // (Threshold lowered from 0.4 when base bias was cut for the
    // global-merge retune; expected rate is ~0.39.)
    expect(matches / n).toBeGreaterThan(0.34);
  });

  it('eases off multi-color piles when the board is tight', () => {
    const multiFraction = (freeCells: number): number => {
      const rng = new Rng(555);
      const context = ctx({ freeCells, boardTops: [{ color: 0, run: 3 }] });
      let multi = 0;
      const n = 2000;
      for (let i = 0; i < n; i++) {
        if (distinctRuns(dealPile(rng, context).chips) > 1) multi++;
      }
      return multi / n;
    };
    const loose = multiFraction(17);
    const tight = multiFraction(3);
    expect(tight).toBeLessThan(loose - 0.08);
  });

  it('bias strengthens as free cells run low', () => {
    const matchFraction = (freeCells: number): number => {
      const rng = new Rng(777);
      const context = ctx({ freeCells, boardTops: [{ color: 3, run: 4 }] });
      let matches = 0;
      const n = 2000;
      for (let i = 0; i < n; i++) {
        if (topColor(dealPile(rng, context)) === 3) matches++;
      }
      return matches / n;
    };
    expect(matchFraction(3)).toBeGreaterThan(matchFraction(17));
  });
});
