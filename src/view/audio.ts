/**
 * Tiny WebAudio synth — no audio assets, everything is oscillators.
 * Soft, calm blips; pitch rises with merge chains. Created lazily on
 * first user gesture to satisfy autoplay policies.
 */
export class SoundFx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;

  /** Call from a pointer/key handler so the context may start. */
  unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.16;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    delay = 0,
    glideTo?: number,
    volume = 1,
  ): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + duration);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  select(): void {
    this.tone(620, 0.07, 'sine', 0, undefined, 0.35);
  }

  place(): void {
    this.tone(210, 0.13, 'sine', 0, 140, 0.9);
    this.tone(420, 0.06, 'triangle', 0, undefined, 0.3);
  }

  merge(chain: number): void {
    const base = 480 + chain * 90;
    this.tone(base, 0.16, 'sine', 0, base * 1.5, 0.55);
  }

  complete(chain: number): void {
    const base = 660 + chain * 110;
    this.tone(base, 0.22, 'sine', 0, undefined, 0.7);
    this.tone(base * 1.5, 0.3, 'sine', 0.07, undefined, 0.6);
  }

  invalid(): void {
    this.tone(160, 0.1, 'triangle', 0, 120, 0.4);
  }

  undo(): void {
    this.tone(700, 0.16, 'sine', 0, 420, 0.5);
  }

  swap(): void {
    this.tone(520, 0.1, 'sine', 0, 680, 0.4);
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) =>
      this.tone(f, 0.32, 'sine', i * 0.11, undefined, 0.65),
    );
  }

  lose(): void {
    this.tone(330, 0.35, 'sine', 0, 220, 0.55);
    this.tone(220, 0.45, 'sine', 0.16, 165, 0.5);
  }
}
