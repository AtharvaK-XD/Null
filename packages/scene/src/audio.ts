import type { NullEvent } from '@null/protocol';

/**
 * Synthesised UI sounds (no audio files). Off by default; the host calls
 * `enable()` after a user gesture (browser autoplay rules).
 */
export class VaultAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private hum: OscillatorNode | null = null;
  private lastAt = new Map<string, number>();

  enable(volume = 0.35): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    // Room tone: low filtered hum, barely audible.
    const hum = ctx.createOscillator();
    hum.frequency.value = 50;
    const hg = ctx.createGain();
    hg.gain.value = 0.015;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 140;
    hum.connect(lp).connect(hg).connect(master);
    hum.start();
    this.ctx = ctx;
    this.master = master;
    this.hum = hum;
  }

  disable(): void {
    this.hum?.stop();
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
    this.hum = null;
  }

  setVolume(v: number): void {
    if (this.master) this.master.gain.value = v;
  }

  /** Map events to sounds, rate-limited per kind. */
  onEvents(events: readonly NullEvent[]): void {
    for (const e of events) {
      if (e.type === 'run.starting') this.play('dock');
      else if (e.type === 'approval.requested') this.play('chime');
      else if (e.type === 'run.tool.call') this.play('click');
      else if (e.type === 'run.completed') this.play('tone');
      else if (e.type === 'run.failed') this.play('thud');
    }
  }

  play(kind: 'dock' | 'click' | 'chime' | 'tone' | 'thud'): void {
    const ctx = this.ctx;
    const out = this.master;
    if (!ctx || !out) return;
    const now = performance.now();
    const min = kind === 'click' ? 60 : 250;
    if (now - (this.lastAt.get(kind) ?? 0) < min) return;
    this.lastAt.set(kind, now);
    const t = ctx.currentTime;
    const env = (g: GainNode, peak: number, attack: number, decay: number) => {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    };
    const osc = (type: OscillatorType, f: number, peak: number, a: number, d: number, f2?: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
      const g = ctx.createGain();
      env(g, peak, a, d);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + a + d + 0.05);
    };
    switch (kind) {
      case 'dock':
        osc('sine', 90, 0.4, 0.01, 0.5, 45);
        osc('triangle', 1800, 0.05, 0.002, 0.08);
        break;
      case 'click': {
        const len = Math.floor(ctx.sampleRate * 0.012);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2500;
        const g = ctx.createGain();
        g.gain.value = 0.12;
        src.connect(hp).connect(g).connect(out);
        src.start(t);
        break;
      }
      case 'chime':
        osc('sine', 880, 0.18, 0.005, 1.2);
        osc('sine', 1320, 0.08, 0.005, 0.9);
        break;
      case 'tone':
        osc('sine', 523.25, 0.14, 0.01, 0.6);
        osc('sine', 783.99, 0.1, 0.01, 0.8);
        break;
      case 'thud':
        osc('sine', 70, 0.5, 0.005, 0.35, 40);
        break;
    }
  }
}
