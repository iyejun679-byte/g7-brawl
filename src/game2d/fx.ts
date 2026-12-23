import type { DuelAudioEngine } from './audio';
import { GROUND_Y } from './rules';
import type { CoverCrate, FighterId, FloatingCallout, Particle, SimEvent } from './types';

const PARTICLES = 420;
const CALLOUTS = 32;

type NewParticle = Omit<Particle, 'active' | 'life' | 'angle'>;

export interface FxView {
  /** Your fighter. Set only online, where numbers about other people are toned down. */
  selfId?: FighterId;
  camX: number;
  halfW: number;
  /** Events our own prediction has already played. */
  skip?: (ev: SimEvent) => boolean;
  shake?: (amount: number) => void;
}

/** Particles, floating text and sound for simulation events. Shared by offline and online play. */
export class FxSystem {
  public readonly particles: Particle[] = [];
  public readonly callouts: FloatingCallout[] = [];
  private pi = 0;
  private ci = 0;
  /** Weaker devices draw fewer particles. */
  public quality = 1;

  constructor(private audio: DuelAudioEngine) {
    for (let i = 0; i < PARTICLES; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, size: 3, color: '#fff', alpha: 1, life: 0, maxLife: 1,
        gravity: 0, bounce: false, spin: 0, angle: 0, kind: 'spark',
      });
    }
    for (let i = 0; i < CALLOUTS; i++) {
      this.callouts.push({ active: false, x: 0, y: 0, vy: -42, text: '', color: '#fff', life: 0, maxLife: 0.85, scale: 1 });
    }
  }

  public clear() {
    for (const p of this.particles) p.active = false;
    for (const c of this.callouts) c.active = false;
  }

  public consume(events: SimEvent[], view: FxView) {
    for (const ev of events) {
      if (view.skip?.(ev)) continue;
      const online = view.selfId !== undefined;
      const mine = online && ev.by === view.selfId;
      const at = ev.at ?? { x: view.camX, y: 0 };
      const off = (at.x - view.camX) / Math.max(1, view.halfW);
      const audible = !online || Math.abs(off) < 1.5;
      const visible = !online || Math.abs(off) < 1.25;

      if (audible) {
        if (online) this.audio.setSpot(Math.max(0.12, 1 - Math.abs(off) * 0.62) * (mine ? 1 : 0.72), off * 0.7);
        else this.audio.setSpot(1, 0);
        this.sound(ev);
      }
      if (visible) this.show(ev, view);
    }
    this.audio.setSpot(1, 0);
  }

  private sound(ev: SimEvent) {
    const a = this.audio;
    switch (ev.type) {
      case 'melee_swing': a.playMeleeSwing(ev.cls, ev.power); break;
      case 'melee_impact': a.playMeleeImpact(ev.cls, ev.heavy); break;
      case 'hit': a.playHit(ev.heavy); break;
      case 'skill_sound': a.playSkill(ev.kind as Parameters<DuelAudioEngine['playSkill']>[0]); break;
      case 'roll_jump': a.playRollOrJump(ev.isRoll); break;
      case 'crate_break': a.playCrateBreak(); break;
      case 'pickup': a.playPickup(); break;
      case 'round_horn': a.playRoundHorn(ev.victory); break;
    }
  }

  private show(ev: SimEvent, view: FxView) {
    switch (ev.type) {
      case 'hit': {
        const near = view.selfId === undefined || ev.by === view.selfId;
        view.shake?.(ev.heavy ? (near ? 0.42 : 0.16) : near ? 0.18 : 0.05);
        break;
      }
      case 'skill_sound':
        if (ev.kind === 'explosion' || ev.kind === 'stomp' || ev.kind === 'jukppang_hit') view.shake?.(0.55);
        break;
      case 'particle': this.spawn(ev.particle); break;
      case 'callout': {
        if (view.selfId !== undefined) {
          const isNumber = ev.to !== undefined && /^(-\d|방어막)/.test(ev.text);
          const aboutMe = ev.by === view.selfId || ev.to === view.selfId;
          if (isNumber && !aboutMe) break; // Ten other fights would bury the screen in digits.
          this.callout(ev.x, ev.y, ev.text, ev.color, aboutMe ? ev.scale : ev.scale * 0.8);
          break;
        }
        this.callout(ev.x, ev.y, ev.text, ev.color, ev.scale);
        break;
      }
      case 'keycaps': this.keycaps(ev.x, ev.y, ev.count); break;
      case 'sparks': this.sparks(ev.x, ev.y, ev.color, ev.count); break;
      case 'impact_burst': this.impact(ev.x, ev.y, ev.pushDir, ev.count); break;
      case 'dust': this.dust(ev.x, ev.y, ev.count); break;
      case 'concussion_stars': this.stars(ev.x, ev.y); break;
      case 'crate_shatter': this.crate(ev.crate); break;
      case 'laptop_shatter': this.laptop(ev.x, ev.y); break;
    }
  }

  private spawn(o: NewParticle) {
    const p = this.particles[this.pi];
    this.pi = (this.pi + 1) % PARTICLES;
    Object.assign(p, o);
    p.active = true;
    p.life = o.maxLife;
    p.angle = o.kind === 'flash' ? Math.random() * 0.8 : Math.random() * Math.PI * 2;
  }

  private many(n: number, make: (i: number) => NewParticle) {
    const k = Math.max(1, Math.round(n * this.quality));
    for (let i = 0; i < k; i++) this.spawn(make(i));
  }

  public sparks(x: number, y: number, color: string, count: number) {
    this.many(count, () => {
      const a = Math.random() * Math.PI * 2;
      const s = 90 + Math.random() * 250;
      return {
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, size: 2.5 + Math.random() * 2.5, color, alpha: 1,
        maxLife: 0.25 + Math.random() * 0.2, gravity: 650, bounce: false, spin: 6, kind: 'spark',
      };
    });
  }

  /** Comic-book impact: one bright burst, then little stars flying off. */
  private impact(x: number, y: number, dir: number, count: number) {
    const big = count >= 14;
    this.spawn({
      x, y, vx: 0, vy: 0, size: big ? 46 : 28, color: big ? '#fde047' : '#ffffff', alpha: 1,
      maxLife: big ? 0.22 : 0.15, gravity: 0, bounce: false, spin: 0, kind: 'flash',
    });
    this.many(Math.ceil(count * 0.6), (i) => {
      const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.9 + dir * 0.45;
      const s = 130 + Math.random() * 260;
      return {
        x, y, vx: Math.cos(a) * s + dir * 80, vy: Math.sin(a) * s - 40, size: 3 + Math.random() * 3.4,
        color: i % 3 === 0 ? '#fb923c' : i % 3 === 1 ? '#fde047' : '#ffffff', alpha: 1,
        maxLife: 0.4 + Math.random() * 0.25, gravity: 820, bounce: true, spin: (Math.random() - 0.5) * 18, kind: 'star',
      };
    });
  }

  private keycaps(x: number, y: number, count: number) {
    this.many(count, (i) => ({
      x, y, vx: (Math.random() - 0.5) * 260, vy: -140 - Math.random() * 140, size: 4.5,
      color: i % 2 === 0 ? '#e2e8f0' : '#38bdf8', alpha: 1, maxLife: 0.65, gravity: 950, bounce: true,
      spin: (Math.random() - 0.5) * 16, kind: 'keycap',
    }));
  }

  private stars(x: number, y: number) {
    this.many(7, () => ({
      x: x + (Math.random() - 0.5) * 32, y: y - 10, vx: (Math.random() - 0.5) * 110, vy: -120 - Math.random() * 90,
      size: 5.5, color: '#facc15', alpha: 1, maxLife: 0.7, gravity: 220, bounce: false, spin: 10, kind: 'star',
    }));
  }

  public dust(x: number, y: number, count: number) {
    this.many(count, () => ({
      x: x + (Math.random() - 0.5) * 24, y: y - 4, vx: (Math.random() - 0.5) * 140, vy: -30 - Math.random() * 75,
      size: 4 + Math.random() * 5, color: '#f1f5f9', alpha: 0.55, maxLife: 0.35 + Math.random() * 0.25,
      gravity: -40, bounce: false, spin: 3, kind: 'dust',
    }));
  }

  private crate(cr: CoverCrate) {
    this.many(14, () => ({
      x: cr.x + Math.random() * cr.w, y: cr.y + Math.random() * cr.h, vx: (Math.random() - 0.5) * 340,
      vy: -120 - Math.random() * 230, size: 6 + Math.random() * 6,
      color: cr.kind === 'locker' ? '#64748b' : cr.kind === 'soda_crate' ? '#38bdf8' : '#c99560', alpha: 1,
      maxLife: 0.7, gravity: 1050, bounce: true, spin: (Math.random() - 0.5) * 14, kind: 'debris',
    }));
  }

  private laptop(x: number, y: number) {
    const colors = ['#94a3b8', '#334155', '#38bdf8', '#0f172a', '#e0f2fe', '#ef4444'];
    this.many(14, (i) => ({
      x: x + (Math.random() - 0.5) * 12, y: y + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 380,
      vy: -140 - Math.random() * 240, size: 4 + Math.random() * 5.5, color: colors[i % colors.length], alpha: 1,
      maxLife: 0.55 + Math.random() * 0.25, gravity: 980, bounce: true, spin: (Math.random() - 0.5) * 20, kind: 'debris',
    }));
    this.many(5, () => ({
      x: x + (Math.random() - 0.5) * 16, y: y - 4, vx: (Math.random() - 0.5) * 110, vy: -45 - Math.random() * 60,
      size: 7 + Math.random() * 5, color: '#94a3b8', alpha: 0.45, maxLife: 0.42 + Math.random() * 0.2,
      gravity: -50, bounce: false, spin: 2, kind: 'smoke',
    }));
  }

  public confetti(x: number, y: number, spread: number, count: number) {
    const colors = ['#0ea5e9', '#ef4444', '#f5b800', '#22c55e', '#a855f7', '#ec4899'];
    this.many(count, (i) => ({
      x: x + (Math.random() - 0.5) * spread, y: y - Math.random() * 60, vx: (Math.random() - 0.5) * 160,
      vy: 20 + Math.random() * 90, size: 5 + Math.random() * 4, color: colors[i % colors.length], alpha: 1,
      maxLife: 2.4 + Math.random(), gravity: 70, bounce: false, spin: (Math.random() - 0.5) * 12, kind: 'confetti',
    }));
  }

  private callout(x: number, y: number, text: string, color: string, scale: number) {
    let cy = y;
    for (let pass = 0; pass < 5; pass++) {
      const clash = this.callouts.some((o) => o.active && Math.abs(o.x - x) < 180 && Math.abs(o.y - cy) < 30);
      if (!clash) break;
      cy -= 30;
    }
    const c = this.callouts[this.ci];
    this.ci = (this.ci + 1) % CALLOUTS;
    Object.assign(c, { active: true, x, y: cy, vy: -44, text, color, maxLife: 0.95, life: 0.95, scale });
  }

  public step(dt: number) {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dt;
      if (p.kind === 'confetti') {
        p.vy = Math.min(p.vy, 150);
        p.vx += Math.sin(p.life * 5 + p.x * 0.05) * 90 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      if (p.bounce && p.y >= GROUND_Y) {
        p.y = GROUND_Y;
        p.vy = -Math.abs(p.vy) * 0.42;
        p.vx *= 0.75;
      }
    }
    for (const c of this.callouts) {
      if (!c.active) continue;
      c.life -= dt;
      c.y += c.vy * dt;
      if (c.life <= 0) c.active = false;
    }
  }
}
