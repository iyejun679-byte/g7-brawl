import type { FighterClass } from './types';

export type SkillSoundKind =
  | 'spin'
  | 'throw'
  | 'laces'
  | 'frenzy'
  | 'stomp'
  | 'grab'
  | 'ai_mimic'
  | 'choke'
  | 'quad'
  | 'golf_shot'
  | 'laptop_break'
  | 'laptop_reload'
  | 'counter'
  | 'counter_parry'
  | 'jukppang_windup'
  | 'jukppang_hit'
  | 'chopstick_reload'
  | 'explosion';

export class DuelAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;

  public unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.72;
    // Eleven people hitting at once must not clip.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    this.masterGain.connect(limiter);
    limiter.connect(this.ctx.destination);

    const len = this.ctx.sampleRate * 1.5;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
  }

  private spotGain = 1;
  private spotPan = 0;
  private spotNode: AudioNode | null = null;

  /** Volume and left/right position for the sounds played next. */
  public setSpot(gain: number, pan: number) {
    this.spotGain = gain;
    this.spotPan = Math.max(-1, Math.min(1, pan));
    this.spotNode = null;
  }

  private get bus(): AudioNode {
    const master = this.masterGain!;
    if (!this.ctx || (this.spotGain === 1 && this.spotPan === 0)) return master;
    if (!this.spotNode) {
      const g = this.ctx.createGain();
      g.gain.value = this.spotGain;
      if (typeof this.ctx.createStereoPanner === 'function') {
        const p = this.ctx.createStereoPanner();
        p.pan.value = this.spotPan;
        g.connect(p);
        p.connect(master);
      } else {
        g.connect(master);
      }
      this.spotNode = g;
    }
    return this.spotNode;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playMeleeSwing(cls: FighterClass, power = 0) {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    const startHz =
      cls === 'andy'
        ? 1450
        : cls === 'sean'
          ? 850
          : cls === 'jun'
            ? 520 + power * 450
            : cls === 'mj'
              ? 420
              : 1200;
    f.frequency.setValueAtTime(startHz, now);
    f.frequency.exponentialRampToValueAtTime(startHz * 0.45, now + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(cls === 'jun' ? 0.22 + power * 0.15 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    src.connect(f);
    f.connect(g);
    g.connect(this.bus);
    src.start(now);
    src.stop(now + 0.16);
  }

  public playMeleeImpact(cls: FighterClass, heavy = false) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = cls === 'andy' ? 'square' : cls === 'ian' ? 'sine' : 'triangle';
    const baseHz =
      cls === 'andy' ? 540 : cls === 'sean' ? 320 : cls === 'jun' ? 680 : cls === 'ian' ? 760 : 180;
    o.frequency.setValueAtTime(heavy ? baseHz * 1.35 : baseHz, now);
    o.frequency.exponentialRampToValueAtTime(55, now + 0.13);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.34 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.15);
  }

  public playSkill(kind: SkillSoundKind) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (kind === 'explosion' || kind === 'stomp' || kind === 'laptop_break' || kind === 'jukppang_hit') {
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const f = this.ctx.createBiquadFilter();
        f.type = kind === 'laptop_break' ? 'highpass' : 'lowpass';
        f.frequency.setValueAtTime(
          kind === 'laptop_break' ? 920 : kind === 'jukppang_hit' ? 760 : 520,
          now,
        );
        f.frequency.exponentialRampToValueAtTime(
          kind === 'laptop_break' ? 280 : kind === 'jukppang_hit' ? 90 : 65,
          now + 0.36,
        );
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(kind === 'jukppang_hit' ? 0.46 : 0.36, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        src.connect(f);
        f.connect(g);
        g.connect(this.bus);
        src.start(now);
        src.stop(now + 0.4);
      }
      if (kind === 'jukppang_hit') {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(210, now);
        o.frequency.exponentialRampToValueAtTime(42, now + 0.22);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        o.connect(g);
        g.connect(this.bus);
        o.start(now);
        o.stop(now + 0.25);
      }
      return;
    }

    const chordMap: Record<string, number[]> = {
      spin: [440, 587, 740],
      throw: [620, 410],
      laces: [780, 390, 260],
      frenzy: [330, 495, 660, 880],
      grab: [220, 310],
      ai_mimic: [540, 720, 960],
      choke: [240, 190],
      quad: [290, 440],
      golf_shot: [940, 1280],
      laptop_reload: [440, 660, 880],
      counter: [520, 780],
      counter_parry: [880, 1175, 1568],
      jukppang_windup: [190, 250, 340],
      chopstick_reload: [880, 1160],
    };
    const notes = chordMap[kind] || [480, 640];
    notes.forEach((hz, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const o = this.ctx.createOscillator();
      o.type = kind === 'frenzy' || kind === 'laces' ? 'sawtooth' : 'triangle';
      o.frequency.setValueAtTime(hz, now + idx * 0.05);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, now + idx * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.05 + 0.14);
      o.connect(g);
      g.connect(this.bus);
      o.start(now + idx * 0.05);
      o.stop(now + idx * 0.05 + 0.15);
    });
  }

  public playHit(heavy: boolean) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(heavy ? 1420 : 880, now);
    o.frequency.exponentialRampToValueAtTime(heavy ? 540 : 340, now + 0.08);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.22 : 0.13, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.1);
  }

  public playRollOrJump(isRoll: boolean) {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(isRoll ? 520 : 380, now);
    f.frequency.exponentialRampToValueAtTime(1150, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    src.connect(f);
    f.connect(g);
    g.connect(this.bus);
    src.start(now);
    src.stop(now + 0.16);
  }

  public playCrateBreak() {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(750, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(f);
    f.connect(g);
    g.connect(this.bus);
    src.start(now);
    src.stop(now + 0.23);
  }

  public playPickup() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [660, 880].forEach((hz, i) => {
      if (!this.ctx || !this.masterGain) return;
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(hz, now + i * 0.06);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.1, now + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.12);
      o.connect(g);
      g.connect(this.bus);
      o.start(now + i * 0.06);
      o.stop(now + i * 0.06 + 0.13);
    });
  }

  public playRoundHorn(victory: boolean) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = victory ? [523.25, 659.25, 783.99] : [392, 311.13];
    notes.forEach((hz, i) => {
      if (!this.ctx || !this.masterGain) return;
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(hz, now + i * 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, now + i * 0.11);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.34);
      o.connect(g);
      g.connect(this.bus);
      o.start(now + i * 0.11);
      o.stop(now + i * 0.11 + 0.35);
    });
  }

  public dispose() {
    try {
      void this.ctx?.close();
    } catch {
      // ignore close errors
    }
  }
}
