import type { ShapeId } from './types';

const SHAPE_FREQUENCIES: Record<string, number> = {
  // 2D
  triangle: 329.63, // E4
  square: 349.23, // F4
  diamond: 392.0, // G4
  hexagon: 440.0, // A4
  circle: 493.88, // B4
  cross: 293.66, // D4
  // 3D
  cube: 440.0, // A4
  tetrahedron: 392.0, // G4
  octahedron: 493.88, // B4
  prism: 523.25, // C5
  // 4D
  tesseract: 523.25, // C5
  pentachoron: 587.33, // D5
  hexadecachoron: 659.25, // E5
  // 5D
  penteract: 659.25, // E5
  hexateron: 698.46, // F5
  // 6D
  hexeract: 783.99, // G5
  hexacross: 880.0, // A5
  // 7D
  hepteract: 987.77, // B5
  octazetton: 1046.5, // C6
  // Mythic / Fantasy
  'penrose-tribar': 466.16, // Bb4
  'klein-portal': 554.37, // C#5
  'hyperbolic-eye': 622.25, // Eb5
  'chrono-spiral': 739.99, // F#5
  'phase-rift': 830.61, // Ab5
  'aether-sigil': 932.33, // Bb5
  // Fibonacci & Custom
  'fib-tri-3': 392.0, // G4
  'fib-tri-4': 523.25, // C5
  'fib-tri-5': 634.0, // ~Golden harmonic
};

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playShapeSelect(shapeId: ShapeId, active: boolean, matchCount: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const baseFreq = SHAPE_FREQUENCIES[shapeId] ?? 440;
    const jitter = 0.98 + Math.random() * 0.04;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = active ? 'triangle' : 'sine';
    const startFreq = active ? baseFreq * jitter : baseFreq * 0.75;
    const endFreq = active ? baseFreq * (matchCount > 0 ? 1.25 : 0.9) * jitter : baseFreq * 0.6;

    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.14);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playBitFlip(newVal: 0 | 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pitch = (newVal === 1 ? 660 : 440) * (0.95 + Math.random() * 0.1);

    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * (newVal === 1 ? 1.15 : 0.88), now + 0.06);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playSynthesisChord(shapeId: ShapeId): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const root = SHAPE_FREQUENCIES[shapeId] ?? 440;
    const ratios = [1, 1.25, 1.5];

    ratios.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.035;
      osc.frequency.setValueAtTime(root * ratio, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playFieldShuffle(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [261.63, 329.63, 392.0];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.03;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.045, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  public playSectorClear(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const chord = [392.0, 493.88, 587.33, 783.99];
    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.07;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.08, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }
}
