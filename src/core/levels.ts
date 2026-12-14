import { basinShape, blockShape, donutShape, hexagonShape } from './hex';
import type { LevelParams } from './types';

/**
 * Levels are generator parameter sets, not authored boards: a shape, a
 * color count, a score goal, and how full the board starts. Eight
 * hand-tuned sets form the MVP curve; beyond them the curve loops with
 * rising goals so play never runs out. Goals were set against greedy-bot
 * simulation (tests/sim.test.ts): winnable, not automatic.
 */
const CURVE: LevelParams[] = [
  { name: 'Grove', shape: hexagonShape(2), colors: 4, scoreGoal: 80, prefillRatio: 0.37 },
  { name: 'Grove', shape: hexagonShape(2), colors: 4, scoreGoal: 110, prefillRatio: 0.37 },
  { name: 'Meadow', shape: blockShape(5, 5), colors: 4, scoreGoal: 130, prefillRatio: 0.36 },
  { name: 'Meadow', shape: blockShape(5, 5), colors: 5, scoreGoal: 200, prefillRatio: 0.52 },
  { name: 'Grove', shape: hexagonShape(2), colors: 5, scoreGoal: 220, prefillRatio: 0.5 },
  { name: 'Donut', shape: donutShape(2, 0), colors: 5, scoreGoal: 160, prefillRatio: 0.39 },
  { name: 'Meadow', shape: blockShape(5, 5), colors: 5, scoreGoal: 260, prefillRatio: 0.48 },
  { name: 'Basin', shape: basinShape(3), colors: 5, scoreGoal: 340, prefillRatio: 0.44 },
];

export const CURVE_LENGTH = CURVE.length;

export function levelParams(index: number): LevelParams {
  const loop = Math.floor(index / CURVE_LENGTH);
  const base = CURVE[index % CURVE_LENGTH]!;
  if (loop === 0) return base;
  return {
    ...base,
    scoreGoal: base.scoreGoal + loop * 40,
    prefillRatio: Math.min(0.5, base.prefillRatio + loop * 0.02),
  };
}
