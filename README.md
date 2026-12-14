# Hexstack

A calm hexa-sort puzzle for the browser. Drag piles of colored chips onto a
hex board; adjacent piles with matching top colors merge, and a pile that
reaches 10 chips of one color clears and scores. Reach the level's score
goal to win; if the board fills up, you lose — but undo is always free.

This is milestone 1 (playable core) of a stripped-down clone plan based on
static analysis of a commercial hexa-sort game (see `../rea-findings.md`).
Everything that isn't the core game was deliberately left out: no ads, no
IAP, no accounts, no social, no events, no popups, no analytics, no network
calls. Progress and settings save to `localStorage` only.

Clean-room: mechanics and architecture only. Name, palette, sounds, board
shapes, level parameters, and tuning numbers are all original.

## Run it

```sh
npm install
npm run dev            # dev server (Vite), http://localhost:5173
npm run dev -- --host  # also reachable from your phone on the same network
npm test               # unit + simulation tests (Vitest)
npm run build          # typecheck + production build to dist/
npm run preview        # serve the production build locally
```

The built `dist/` is fully static (23 KB JS, ~9 KB gzipped) and can be
served by any static host, e.g. `python3 -m http.server -d dist 8000`.
No backend, works offline once loaded.

## How to play

- Drag a pile from the tray (or tap it, then tap a cell) onto an empty hex.
  On touch, the pile floats above your finger so the target stays visible.
- Adjacent piles sharing a **top color** merge: their top runs flow into the
  pile you placed. The badge on each pile shows its top-run count.
- A top run of **10+** clears and scores. The color exposed underneath can
  merge and clear again — chains earn a small bonus.
- One **hold slot**: drag a tray pile onto it to swap, or place from it
  directly.
- **Undo** (button, `Ctrl/Cmd+Z`, or `U`) restores the exact state before
  your last placement — board, tray, hold, score, and even the pile
  generator's RNG, so re-dealt piles come out identical. It works from the
  win/lose screens too. One step deep, free, unlimited, no confirmation.
  The next placement re-arms it. Hold swaps are free and self-reversing, so
  they don't consume the undo.
- 8 levels (4 shapes, 4→5 colors, rising goals), then the curve loops with
  higher goals. Levels are generator parameter sets, not authored boards.

## Architecture

TypeScript, split into a pure-logic core and a thin view:

```
src/core/    types, hex math, seeded RNG, adaptive pile generator,
             level parameter sets, game rules (place / merge / undo)
src/view/    layout geometry, Canvas renderer, WebAudio synth, app glue
             (input state machine, animation queue, HUD, save/load)
tests/       rule tests, undo tests, generator tests, bot simulations
```

Core functions are pure: `place(game, source, cell)` returns a new game plus
an ordered event list (`placed`, `merge`, `complete`, `dealt`, `won`,
`lost`) that the view animates step by step. Undo is a full state snapshot
taken before each placement — the simplest correct implementation, and it
makes "restore exactly, including generator state" trivially true.

**Stack choice: plain Canvas 2D, not PixiJS.** The game is vector hexagons
and chip stacks with a handful of tweens; there's no sprite atlas, scene
graph, or particle system that needs a framework. Canvas keeps the bundle
tiny, gives exact control over animation order (important for readable
merge chains), and the hex hit-testing math was needed anyway. The DOM
handles HUD/buttons for accessibility. If milestone 2 adds heavy effects,
PixiJS can slot in behind the same core.

**Generator tuning** is validated by bot simulation in `tests/sim.test.ts`:
a casual bot (greedy with 30% careless placements, a human proxy) wins
level 1 ~99% of the time (calm intro), level 4 ~87%, with a completion
every ~3 placements; at triple-length goals its win rate drops to ~72%, so
failure is reachable on long levels. The generator biases dealt top colors
toward board tops and eases off multi-color piles as the board fills —
help arrives when space gets tight, which is what keeps the game calm
instead of random.

## Deliberately left for milestone 2

- Game-feel pass: richer chip-flow animation, haptics, colorblind palette
  option, music.
- Progression depth: more board shapes, tutorial, color unlock pacing,
  special tiles (split-color, color-lock, waiting tile).
- A seeded daily board and an endless free-play mode (both local, no server).
- Packaging decision: stay web/PWA, wrap for Android (Capacitor), or port
  the view layer to Godot for iOS + Android — the core ports as-is.
