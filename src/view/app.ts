import {
  canPlace,
  canUndo,
  newGame,
  pileAt,
  place,
  swapHold,
  undo,
} from '../core/game';
import {
  cellKey,
  clonePile,
  cloneState,
  type Axial,
  type Game,
  type GameEvent,
  type GameState,
  type Source,
} from '../core/types';
import { SoundFx } from './audio';
import { axialToPoint, computeLayout, type Layout, type Point } from './layout';
import { draw, type ViewState } from './renderer';

interface Save {
  unlocked: number;
  levelIndex: number;
  soundOn: boolean;
  best: Record<string, number>;
}

const SAVE_KEY = 'hexstack-save-v1';

function loadSave(): Save {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Save>;
      return {
        unlocked: parsed.unlocked ?? 0,
        levelIndex: parsed.levelIndex ?? 0,
        soundOn: parsed.soundOn ?? true,
        best: parsed.best ?? {},
      };
    }
  } catch {
    // Corrupt/blocked storage: play with defaults.
  }
  return { unlocked: 0, levelIndex: 0, soundOn: true, best: {} };
}

interface Step {
  duration: number;
  start: (now: number) => void;
  update?: (now: number, t: number) => void;
  end?: () => void;
  startedAt?: number;
}

interface PointerTrack {
  id: number;
  source: Source;
  startPos: Point;
  pointerType: string;
  active: boolean;
}

function randomSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function sameSource(a: Source | null, b: Source): boolean {
  if (!a || a.kind !== b.kind) return false;
  return a.kind === 'hold' || (b.kind === 'tray' && a.index === b.index);
}

export function mountApp(root: HTMLElement): void {
  root.innerHTML = `
    <header>
      <div class="title-row">
        <h1>Hexstack</h1>
        <div class="level-info" id="level-info"></div>
      </div>
      <div class="score-row">
        <div class="score-bar"><div class="score-fill" id="score-fill"></div></div>
        <div class="score-text" id="score-text"></div>
      </div>
      <div class="buttons">
        <button id="undo-btn" type="button">↩ Undo</button>
        <button id="restart-btn" type="button">Restart</button>
        <button id="levels-btn" type="button">Levels</button>
        <button id="sound-btn" type="button"></button>
      </div>
    </header>
    <main id="stage">
      <canvas id="game-canvas"></canvas>
      <div class="level-panel" id="level-panel" hidden>
        <h3>Levels</h3>
        <div class="level-grid" id="level-grid"></div>
      </div>
      <div class="overlay" id="overlay" hidden>
        <div class="overlay-card">
          <h2 id="overlay-title"></h2>
          <p id="overlay-text"></p>
          <div class="overlay-buttons">
            <button id="overlay-undo" type="button">↩ Undo last move</button>
            <button id="overlay-primary" type="button" class="primary"></button>
          </div>
        </div>
      </div>
    </main>
    <footer>
      Drag piles onto the board. Adjacent piles with matching top colors merge;
      10 of a kind clears. Undo is always free.
    </footer>
  `;

  const $ = <T extends HTMLElement>(id: string) =>
    root.querySelector<T>(`#${id}`)!;
  const stage = $<HTMLElement>('stage');
  const canvas = $<HTMLCanvasElement>('game-canvas');
  const ctx = canvas.getContext('2d')!;
  const levelInfo = $('level-info');
  const scoreFill = $('score-fill');
  const scoreText = $('score-text');
  const undoBtn = $<HTMLButtonElement>('undo-btn');
  const restartBtn = $<HTMLButtonElement>('restart-btn');
  const levelsBtn = $<HTMLButtonElement>('levels-btn');
  const soundBtn = $<HTMLButtonElement>('sound-btn');
  const overlay = $('overlay');
  const overlayTitle = $('overlay-title');
  const overlayText = $('overlay-text');
  const overlayUndo = $<HTMLButtonElement>('overlay-undo');
  const overlayPrimary = $<HTMLButtonElement>('overlay-primary');
  const levelPanel = $('level-panel');
  const levelGrid = $('level-grid');

  const save = loadSave();
  const sound = new SoundFx();
  sound.enabled = save.soundOn;

  let game: Game = newGame(save.levelIndex, randomSeed());
  let layout: Layout = computeLayout(360, 520, game.state.params.shape);
  let canvasW = 360;
  let canvasH = 520;

  const view: ViewState = {
    display: cloneState(game.state),
    selected: null,
    drag: null,
    hoverCell: null,
    hoverValid: false,
    flyers: [],
    particles: [],
    floaters: [],
    settleCell: null,
    settleStart: 0,
    dealtStart: 0,
    now: performance.now(),
  };

  let stepQueue: Step[] = [];
  let currentStep: Step | null = null;
  let track: PointerTrack | null = null;

  const animating = () => currentStep !== null || stepQueue.length > 0;

  function persist(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    } catch {
      // Storage unavailable (private mode etc.) — play session-only.
    }
  }

  function updateHud(): void {
    const { state } = game;
    levelInfo.textContent = `Level ${state.levelIndex + 1} · ${state.params.name}`;
    scoreText.textContent = `${state.score} / ${state.params.scoreGoal}`;
    scoreFill.style.width = `${Math.min(100, (state.score / state.params.scoreGoal) * 100)}%`;
    // Undo is always visible; it just disables when there's nothing to undo.
    undoBtn.disabled = !canUndo(game);
    overlayUndo.disabled = !canUndo(game);
    soundBtn.textContent = sound.enabled ? 'Sound: On' : 'Sound: Off';
  }

  function relayout(): void {
    layout = computeLayout(canvasW, canvasH, game.state.params.shape);
  }

  function resize(): void {
    const rect = stage.getBoundingClientRect();
    canvasW = Math.max(280, rect.width);
    canvasH = Math.max(380, rect.height);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvasW * dpr);
    canvas.height = Math.round(canvasH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    relayout();
  }

  function cancelAnimation(): void {
    stepQueue = [];
    currentStep = null;
    view.flyers = [];
    view.particles = [];
    view.floaters = [];
    view.drag = null;
    view.hoverCell = null;
  }

  function startLevel(index: number): void {
    cancelAnimation();
    game = newGame(index, randomSeed());
    view.display = cloneState(game.state);
    view.selected = null;
    view.settleCell = null;
    view.dealtStart = performance.now();
    overlay.hidden = true;
    levelPanel.hidden = true;
    save.levelIndex = index;
    persist();
    relayout();
    updateHud();
  }

  function showOverlay(kind: 'won' | 'lost'): void {
    const { state } = game;
    if (kind === 'won') {
      overlayTitle.textContent = 'Level complete!';
      overlayText.textContent = `Score ${state.score} — goal ${state.params.scoreGoal} reached in ${state.moves} moves.`;
      overlayPrimary.textContent = 'Next level';
    } else {
      overlayTitle.textContent = 'Board full';
      overlayText.textContent =
        'No room left. Undo that last placement, or retry the level.';
      overlayPrimary.textContent = 'Retry level';
    }
    overlay.hidden = false;
    updateHud();
  }

  function enqueue(step: Step): void {
    stepQueue.push(step);
  }

  function animateEvents(events: GameEvent[], finalState: GameState): void {
    let chainSoFar = 0;
    for (const ev of events) {
      switch (ev.type) {
        case 'placed':
          enqueue({
            duration: 130,
            start: (now) => {
              if (ev.source.kind === 'hold') view.display.hold = null;
              else view.display.tray[ev.source.index] = null;
              view.display.board[cellKey(ev.cell)] = clonePile(ev.pile);
              view.settleCell = cellKey(ev.cell);
              view.settleStart = now;
              sound.place();
            },
          });
          break;
        case 'merge': {
          const chain = chainSoFar;
          enqueue({
            duration: 300,
            start: (now) => {
              const src = view.display.board[cellKey(ev.from)];
              if (src) {
                src.chips.length = Math.max(0, src.chips.length - ev.count);
                if (src.chips.length === 0)
                  view.display.board[cellKey(ev.from)] = null;
              }
              const from = axialToPoint(ev.from, layout.hexSize, layout.boardOrigin);
              const to = axialToPoint(ev.to, layout.hexSize, layout.boardOrigin);
              for (let i = 0; i < ev.count; i++) {
                view.flyers.push({
                  from,
                  to,
                  color: ev.color,
                  start: now + i * 32,
                  duration: 240,
                  size: layout.hexSize * 0.34,
                });
              }
              sound.merge(chain);
            },
            end: () => {
              const dst = view.display.board[cellKey(ev.to)];
              if (dst) {
                for (let i = 0; i < ev.count; i++) dst.chips.push(ev.color);
              }
            },
          });
          break;
        }
        case 'complete': {
          chainSoFar = ev.chain + 1;
          enqueue({
            duration: 380,
            start: (now) => {
              const pile = view.display.board[cellKey(ev.cell)];
              if (pile) {
                pile.chips.length = Math.max(0, pile.chips.length - ev.count);
                if (pile.chips.length === 0)
                  view.display.board[cellKey(ev.cell)] = null;
              }
              const p = axialToPoint(ev.cell, layout.hexSize, layout.boardOrigin);
              for (let i = 0; i < 16; i++) {
                const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.4;
                const speed = 70 + Math.random() * 130;
                view.particles.push({
                  x: p.x,
                  y: p.y - layout.hexSize * 0.4,
                  vx: Math.cos(angle) * speed,
                  vy: Math.sin(angle) * speed - 90,
                  color: ev.color,
                  start: now,
                  duration: 620,
                });
              }
              view.floaters.push({
                x: p.x,
                y: p.y - layout.hexSize * 0.9,
                text: `+${ev.points}`,
                start: now,
                duration: 750,
              });
              sound.complete(ev.chain);
            },
          });
          break;
        }
        case 'dealt':
          enqueue({
            duration: 240,
            start: (now) => {
              view.display.tray = ev.tray.map((p) => (p ? clonePile(p) : null));
              view.dealtStart = now;
            },
          });
          break;
        case 'won':
          enqueue({
            duration: 60,
            start: () => {
              sound.win();
              showOverlay('won');
            },
          });
          break;
        case 'lost':
          enqueue({
            duration: 60,
            start: () => {
              sound.lose();
              showOverlay('lost');
            },
          });
          break;
      }
    }
    // Guarantee the display lands exactly on the logical state.
    enqueue({
      duration: 0,
      start: () => {
        view.display = cloneState(finalState);
        view.settleCell = null;
      },
    });
  }

  function doPlace(source: Source, cell: Axial): void {
    const { game: next, events } = place(game, source, cell);
    if (events.length === 0) {
      sound.invalid();
      return;
    }
    game = next;
    view.selected = null;
    view.drag = null;
    view.hoverCell = null;
    if (next.state.status === 'won') {
      save.unlocked = Math.max(save.unlocked, next.state.levelIndex + 1);
      const key = String(next.state.levelIndex);
      save.best[key] = Math.max(save.best[key] ?? 0, next.state.score);
      persist();
    }
    updateHud();
    animateEvents(events, next.state);
  }

  function doUndo(): void {
    if (!canUndo(game)) return;
    sound.unlock();
    cancelAnimation();
    game = undo(game);
    view.display = cloneState(game.state);
    view.selected = null;
    overlay.hidden = true;
    sound.undo();
    updateHud();
  }

  function doSwap(trayIndex: number): void {
    game = swapHold(game, trayIndex);
    view.display = cloneState(game.state);
    view.selected = null;
    view.drag = null;
    view.hoverCell = null;
    sound.swap();
    updateHud();
  }

  // ---- hit testing -------------------------------------------------------

  function canvasPos(e: PointerEvent): Point {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function slotAt(pos: Point): Source | null {
    const dist = (p: Point) => Math.hypot(p.x - pos.x, p.y - pos.y);
    if (dist(layout.holdSlot.center) <= layout.holdSlot.radius * 1.15) {
      return { kind: 'hold' };
    }
    for (let i = 0; i < layout.traySlots.length; i++) {
      const slot = layout.traySlots[i]!;
      if (dist(slot.center) <= slot.radius * 1.15) {
        return { kind: 'tray', index: i };
      }
    }
    return null;
  }

  function cellAt(pos: Point): Axial | null {
    let best: Axial | null = null;
    let bestDist = layout.hexSize * 1.2;
    for (const cell of game.state.params.shape) {
      const p = axialToPoint(cell, layout.hexSize, layout.boardOrigin);
      const d = Math.hypot(p.x - pos.x, p.y - pos.y);
      if (d < bestDist) {
        bestDist = d;
        best = cell;
      }
    }
    return best;
  }

  function ghostPos(pos: Point, pointerType: string): Point {
    // Lift the ghost above the finger so the target cell stays visible.
    const lift =
      pointerType === 'touch' ? layout.hexSize * 1.7 : layout.hexSize * 0.45;
    return { x: pos.x, y: pos.y - lift };
  }

  // ---- pointer input -----------------------------------------------------

  canvas.addEventListener('pointerdown', (e) => {
    sound.unlock();
    levelPanel.hidden = true;
    if (animating() || game.state.status !== 'playing') return;
    const pos = canvasPos(e);
    const slot = slotAt(pos);

    if (slot && pileAt(game.state, slot)) {
      track = {
        id: e.pointerId,
        source: slot,
        startPos: pos,
        pointerType: e.pointerType,
        active: false,
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    if (view.selected) {
      // Tap-to-place with the selected pile.
      if (slot) {
        // Tapped an empty/other slot: swap into hold or from hold.
        if (view.selected.kind === 'tray' && slot.kind === 'hold') {
          doSwap(view.selected.index);
          return;
        }
        if (view.selected.kind === 'hold' && slot.kind === 'tray') {
          doSwap(slot.index);
          return;
        }
      }
      const cell = cellAt(pos);
      if (cell) {
        if (canPlace(game.state, view.selected, cell)) {
          doPlace(view.selected, cell);
        } else {
          sound.invalid();
        }
        return;
      }
      view.selected = null;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!track || e.pointerId !== track.id) return;
    const pos = canvasPos(e);
    if (
      !track.active &&
      Math.hypot(pos.x - track.startPos.x, pos.y - track.startPos.y) > 8
    ) {
      track.active = true;
      view.selected = null;
    }
    if (track.active) {
      const pile = pileAt(game.state, track.source);
      if (!pile) return;
      const gp = ghostPos(pos, track.pointerType);
      view.drag = { pile, pos: gp, source: track.source };
      const cell = cellAt(gp);
      view.hoverCell = cell;
      view.hoverValid = cell
        ? canPlace(game.state, track.source, cell)
        : false;
    }
  });

  function endPointer(e: PointerEvent, cancelled: boolean): void {
    if (!track || e.pointerId !== track.id) return;
    const finished = track;
    track = null;
    const pos = canvasPos(e);

    if (cancelled) {
      view.drag = null;
      view.hoverCell = null;
      return;
    }

    if (!finished.active) {
      // Tap: toggle selection.
      if (sameSource(view.selected, finished.source)) {
        view.selected = null;
      } else {
        view.selected = finished.source;
        sound.select();
      }
      return;
    }

    // Drop.
    const gp = ghostPos(pos, finished.pointerType);
    const cell = cellAt(gp);
    if (cell && canPlace(game.state, finished.source, cell)) {
      doPlace(finished.source, cell);
      return;
    }
    const slot = slotAt(pos);
    if (slot && finished.source.kind === 'tray' && slot.kind === 'hold') {
      doSwap(finished.source.index);
      return;
    }
    if (slot && finished.source.kind === 'hold' && slot.kind === 'tray') {
      doSwap(slot.index);
      return;
    }
    if (cell) sound.invalid();
    // Animate the ghost back to its slot.
    const pile = pileAt(game.state, finished.source);
    const from = view.drag?.pos ?? gp;
    const slotCenter =
      finished.source.kind === 'hold'
        ? layout.holdSlot.center
        : layout.traySlots[finished.source.index]!.center;
    view.hoverCell = null;
    if (pile) {
      enqueue({
        duration: 170,
        start: () => {
          view.drag = { pile, pos: from, source: finished.source };
        },
        update: (_now, t) => {
          if (view.drag) {
            view.drag.pos = {
              x: from.x + (slotCenter.x - from.x) * t,
              y: from.y + (slotCenter.y - from.y) * t,
            };
          }
        },
        end: () => {
          view.drag = null;
        },
      });
    } else {
      view.drag = null;
    }
  }

  canvas.addEventListener('pointerup', (e) => endPointer(e, false));
  canvas.addEventListener('pointercancel', (e) => endPointer(e, true));

  // ---- buttons & keyboard ------------------------------------------------

  undoBtn.addEventListener('click', doUndo);
  overlayUndo.addEventListener('click', doUndo);
  restartBtn.addEventListener('click', () => {
    sound.unlock();
    startLevel(game.state.levelIndex);
  });
  overlayPrimary.addEventListener('click', () => {
    sound.unlock();
    if (game.state.status === 'won') startLevel(game.state.levelIndex + 1);
    else startLevel(game.state.levelIndex);
  });
  soundBtn.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    save.soundOn = sound.enabled;
    persist();
    sound.unlock();
    if (sound.enabled) sound.select();
    updateHud();
  });
  levelsBtn.addEventListener('click', () => {
    sound.unlock();
    if (!levelPanel.hidden) {
      levelPanel.hidden = true;
      return;
    }
    levelGrid.innerHTML = '';
    const count = Math.max(8, save.unlocked + 1);
    for (let i = 0; i < count; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = String(i + 1);
      btn.disabled = i > save.unlocked;
      if (i === game.state.levelIndex) btn.className = 'current';
      btn.addEventListener('click', () => startLevel(i));
      levelGrid.appendChild(btn);
    }
    levelPanel.hidden = false;
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      doUndo();
    } else if (e.key === 'u' || e.key === 'U') {
      doUndo();
    } else if (e.key === 'r' || e.key === 'R') {
      startLevel(game.state.levelIndex);
    } else if (e.key === 'Escape') {
      view.selected = null;
      levelPanel.hidden = true;
    }
  });

  // ---- main loop ----------------------------------------------------------

  function tick(now: number): void {
    view.now = now;
    // Advance animation steps.
    for (;;) {
      if (!currentStep) {
        const next = stepQueue.shift();
        if (!next) break;
        currentStep = next;
        currentStep.startedAt = now;
        currentStep.start(now);
        if (currentStep.duration > 0) break;
      }
      const elapsed = now - (currentStep.startedAt ?? now);
      if (elapsed >= currentStep.duration) {
        currentStep.end?.();
        currentStep = null;
        continue;
      }
      currentStep.update?.(now, elapsed / currentStep.duration);
      break;
    }
    view.flyers = view.flyers.filter((f) => now - f.start < f.duration + 60);
    view.particles = view.particles.filter(
      (p) => now - p.start < p.duration,
    );
    view.floaters = view.floaters.filter((f) => now - f.start < f.duration);
    draw(ctx, layout, view);
    requestAnimationFrame(tick);
  }

  new ResizeObserver(resize).observe(stage);
  resize();
  view.dealtStart = performance.now();
  updateHud();
  requestAnimationFrame(tick);
}
