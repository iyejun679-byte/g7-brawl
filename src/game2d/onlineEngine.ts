import { DuelAudioEngine } from './audio';
import { BrawlSimulation, TICK_DT, isScripted, neutralCommand } from './brawl';
import { BRAWL_W, getBrawlArena } from './brawlArena';
import { FxSystem } from './fx';
import { renderArenaFrame, type FighterTag } from './renderer';
import { CLASS_SPECS, LAPTOP_ORDER, WORLD_H, WORLD_W, createFighter, getFighterHeight } from './rules';
import type {
  ArenaId, CoverCrate, ExplosiveBarrel, FighterClass, FighterCommandInput, FighterState, Projectile, SimEvent,
} from './types';
import {
  PLAYER_COLORS, blendFighter, copyOwned, decodeSnapshot, encodeInput, fid, quantizeAim, slotOf,
  type SeqCommand, type SnapFighter, type Snapshot,
} from '../net/protocol';

export interface TouchInput {
  move: -1 | 0 | 1;
  down: boolean;
  attack: boolean;
  e: boolean;
}

export interface OnlineHudState {
  timeLeft: number;
  countdown: number;
  respawn: number;
  ko: boolean;
  killer: number | null;
  self: null | {
    cls: FighterClass;
    hp: number;
    maxHp: number;
    shield: number;
    rollReady: boolean;
    ammo: string;
    status: string;
    skills: Array<{ key: 'Q' | 'E'; name: string; color: string; cd: number; max: number; ready: boolean }>;
  };
  board: Array<{ slot: number; kos: number; deaths: number; cls: FighterClass }>;
  feed: Array<{ id: number; killer: number | null; victim: number; streak: number }>;
  waiting: boolean;
}

interface Timed {
  snap: Snapshot;
  time: number;
}

const blank = () => createFighter('f0', 'sean', false, 0, 0);

/**
 * Draws an online match. The server decides everything. This class hides the delay:
 * your own fighter moves at once and is corrected quietly, everyone else is shown a moment
 * in the past, blended between two snapshots.
 */
export class OnlineEngine {
  public readonly audio = new DuelAudioEngine();
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private fx = new FxSystem(this.audio);
  private ro: ResizeObserver;
  private raf = 0;
  private dead = false;
  private dpr = 1;

  private arenaId: ArenaId = 'wms_courtyard';
  private crates: CoverCrate[] = [];
  private barrels: ExplosiveBarrel[] = [];

  // Snapshots
  private buf: Timed[] = [];
  private clock: number | null = null; // server time minus local time, seconds
  private jitter = 0.01;
  private delay = 0.1;
  private waitingEvents: Array<{ time: number; ev: SimEvent }> = [];

  // Prediction
  private sim: BrawlSimulation;
  private pred: FighterState | null = null;
  private prevX = 0;
  private prevY = 0;
  private offX = 0;
  private offY = 0;
  private pending: SeqCommand[] = [];
  private unsent: SeqCommand[] = [];
  private seq = 1;
  private acc = 0;
  private serverSelf: FighterState | null = null;

  // Drawn fighters, one steady object per slot
  private shown = new Map<number, FighterState>();
  private order: FighterState[] = [];
  private board: SnapFighter[] = [];
  private names = new Map<number, string>();
  private feed: OnlineHudState['feed'] = [];
  private feedId = 1;
  private killer: number | null = null;

  // Input
  private held = new Set<string>();
  private edge = new Set<string>();
  private mouseDown = false;
  private mouseEdge = false;
  private mx = 0;
  private my = 0;
  private mouseSeen = false;
  public touch: TouchInput | null = null;
  private curX = 0;
  private curY = 0;

  private camX = BRAWL_W / 2;
  private camY = 560;
  private zoom = 1.25;
  private trauma = 0;
  private last = performance.now();
  private elapsed = 0;
  private hudAt = 0;
  private slowFrames = 0;
  private wasAt: number | null = null;

  constructor(
    private mount: HTMLElement,
    private selfSlot: number,
    private send: (d: Uint8Array) => void,
    private getRtt: () => number,
    private onHud: (h: OnlineHudState) => void,
  ) {
    this.sim = new BrawlSimulation({ arenaId: this.arenaId, minutes: 3, difficulty: 'normal' });
    this.canvas.className = 'block w-full h-full cursor-crosshair touch-none';
    this.canvas.dataset.testid = 'online-canvas';
    mount.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(mount);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseAll);
    document.addEventListener('visibilitychange', this.releaseAll);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('contextmenu', this.noMenu);
    this.frame();
  }

  public setArena(id: ArenaId) {
    this.arenaId = id;
    const a = getBrawlArena(id);
    this.crates = a.crates.map((c) => ({ ...c, destroyed: false }));
    this.barrels = a.barrels.map((b) => ({ ...b, exploded: false }));
    this.sim.entries.clear();
    this.sim.startMatch({ arenaId: id, minutes: 3, difficulty: 'normal' });
    this.buf = [];
    this.clock = null;
    this.pred = null;
    this.pending = [];
    this.unsent = [];
    this.waitingEvents = [];
    this.shown.clear();
    this.feed = [];
    this.killer = null;
    this.fx.clear();
  }

  public setNames(list: Array<{ slot: number; name: string }>) {
    this.names = new Map(list.map((p) => [p.slot, p.name]));
  }

  public press(code: 'KeyW' | 'ShiftLeft' | 'KeyQ' | 'KeyE') {
    this.edge.add(code);
  }

  public pressAttack() {
    this.mouseEdge = true;
  }

  // ---------------------------------------------------------------- network in

  public onSnapshot(data: Uint8Array) {
    const snap = decodeSnapshot(data, blank);
    const time = snap.tick * TICK_DT;
    const now = performance.now() / 1000;
    const newest = this.buf[this.buf.length - 1];
    if (newest && snap.tick <= newest.snap.tick) {
      if (snap.tick > newest.snap.tick - 600) return;
      this.buf = []; // A new match restarted the clock.
      this.clock = null;
    }

    const sample = time - now;
    if (this.clock === null || Math.abs(sample - this.clock) > 0.5) {
      this.clock = sample;
    } else {
      const d = sample - this.clock;
      this.jitter += (Math.abs(d) - this.jitter) * 0.05;
      this.clock += d * (d > 0 ? 0.1 : 0.03);
      const goal = Math.min(0.26, 0.065 + this.jitter * 3);
      this.delay += (goal - this.delay) * 0.03;
    }
    this.buf.push({ snap, time });
    if (this.buf.length > 40) this.buf.shift();

    snap.crateHp.forEach((r, i) => {
      const c = this.crates[i];
      if (c) { c.hp = r * c.maxHp; c.destroyed = r <= 0; }
    });
    snap.barrelHp.forEach((r, i) => {
      const b = this.barrels[i];
      if (b) { b.hp = r * b.maxHp; b.exploded = r <= 0; }
    });
    this.board = snap.fighters;

    const me = fid(this.selfSlot);
    for (const ev of snap.events) {
      const aboutMe = ev.by === me || (ev.type === 'callout' && ev.to === me);
      if (aboutMe) this.play([ev]);
      else this.waitingEvents.push({ time, ev });
    }
    for (const k of snap.kos) {
      const row = { id: this.feedId++, killer: k.killer ? slotOf(k.killer) : null, victim: slotOf(k.victim), streak: k.streak };
      this.feed = [...this.feed.slice(-4), row];
      const id = row.id;
      setTimeout(() => { this.feed = this.feed.filter((f) => f.id !== id); }, 5500);
      if (k.victim === me) this.killer = row.killer;
    }
    if (snap.self) this.reconcile(snap);
    else { this.pred = null; this.serverSelf = null; }
  }

  private reconcile(snap: Snapshot) {
    const server = snap.self!;
    this.serverSelf = server;
    this.pending = this.pending.filter((c) => c.seq > snap.ack);
    const old = this.pred ? { x: this.pred.x + this.offX, y: this.pred.y + this.offY } : null;
    const p = this.pred ?? blank();
    copyOwned(p, server);
    this.pred = p;
    this.sim.fighters = [p];
    if (!isScripted(server)) {
      for (const c of this.pending) this.sim.predict(p, snap.countdown > 0 ? neutralCommand(c.cmd.aimAngle) : c.cmd);
    }
    this.sim.drainEvents(); // Replayed steps have already been seen and heard.
    if (old) {
      this.offX = old.x - p.x;
      this.offY = old.y - p.y;
      if (Math.hypot(this.offX, this.offY) > 240) this.offX = this.offY = 0;
    } else {
      this.offX = this.offY = 0;
      this.camX = p.x;
      this.camY = p.y - 120;
    }
    this.prevX = p.x;
    this.prevY = p.y;
  }

  // ---------------------------------------------------------------- input

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.code === 'KeyM') this.audio.setMuted(!this.audio.isMuted());
    if (!e.repeat) this.edge.add(e.code);
    this.held.add(e.code);
    this.audio.unlock();
  };
  private onKeyUp = (e: KeyboardEvent) => { this.held.delete(e.code); };
  private releaseAll = () => {
    this.held.clear();
    this.edge.clear();
    this.mouseDown = false;
  };
  private noMenu = (e: Event) => e.preventDefault();
  private onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    this.mx = e.clientX;
    this.my = e.clientY;
    this.mouseSeen = true;
  };
  private onDown = (e: PointerEvent) => {
    this.audio.unlock();
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    this.onMove(e);
    this.mouseDown = true;
    this.mouseEdge = true;
  };
  private onUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 0) this.mouseDown = false;
  };

  private nearestFoe(): FighterState | null {
    if (!this.pred) return null;
    let best: FighterState | null = null;
    let bd = 900;
    for (const f of this.shown.values()) {
      if (f.ko || slotOf(f.id) === this.selfSlot) continue;
      const d = Math.hypot(f.x - this.pred.x, f.y - this.pred.y) + (f.invulnTimer > 0 ? 300 : 0);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }

  private readCommand(): FighterCommandInput {
    const t = this.touch;
    const L = this.held.has('KeyA') || this.held.has('ArrowLeft') || t?.move === -1;
    const R = this.held.has('KeyD') || this.held.has('ArrowRight') || t?.move === 1;
    const move: -1 | 0 | 1 = L === R ? 0 : L ? -1 : 1;
    const f = this.pred!;
    const sy = f.y - getFighterHeight(f) * 0.62;
    let aim: number;
    if (t || !this.mouseSeen) {
      // Touch and keyboard-only players aim at the closest opponent.
      const foe = this.nearestFoe();
      const close = foe && Math.hypot(foe.x - f.x, foe.y - f.y) < (CLASS_SPECS[f.cls].rangedBasic ? 700 : 260);
      aim = close ? Math.atan2(foe.y - 42 - sy, foe.x - f.x) : move < 0 ? Math.PI : move > 0 ? 0 : f.facing > 0 ? 0 : Math.PI;
    } else {
      aim = Math.atan2(this.curY - sy, this.curX - f.x);
    }
    const down = this.held.has('KeyS') || this.held.has('ArrowDown') || !!t?.down;
    const hit = (...c: string[]) => c.some((k) => this.edge.has(k));
    const cmd: FighterCommandInput = {
      moveDir: move,
      jump: hit('KeyW', 'Space', 'ArrowUp'),
      crouch: down,
      roll: hit('ShiftLeft', 'ShiftRight'),
      aimAngle: quantizeAim(aim),
      attackHeld: this.mouseDown || this.held.has('KeyF') || !!t?.attack,
      attackJustPressed: this.mouseEdge || hit('KeyF'),
      skills: [hit('KeyQ'), hit('KeyE')],
      skillEHeld: this.held.has('KeyE') || !!t?.e,
    };
    this.edge.clear();
    this.mouseEdge = false;
    return cmd;
  }

  // ---------------------------------------------------------------- frame

  private frame = () => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now();
    const raw = (now - this.last) / 1000;
    const dt = Math.min(0.1, raw);
    this.last = now;
    this.elapsed += dt;
    this.watchSpeed(raw);

    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    const scale = Math.min(w / WORLD_W, h / WORLD_H) * this.zoom;
    if (this.mouseSeen) {
      const rect = this.canvas.getBoundingClientRect();
      this.curX = (this.mx - rect.left - w / 2) / scale + this.camX;
      this.curY = (this.my - rect.top - h / 2) / scale + this.camY;
    }

    const live = this.buf.length > 0;
    const latest = live ? this.buf[this.buf.length - 1].snap : null;
    if (latest && this.pred) {
      this.acc = Math.min(this.acc + dt, 0.25);
      while (this.acc >= TICK_DT) {
        this.acc -= TICK_DT;
        this.stepSelf(latest);
      }
    }
    const fade = Math.exp(-dt * 11);
    this.offX *= fade;
    this.offY *= fade;

    const t = live && this.clock !== null ? now / 1000 + this.clock - this.delay : 0;
    if (live) this.blend(t, dt);
    const due = this.waitingEvents.filter((e) => e.time <= t);
    if (due.length) {
      this.waitingEvents = this.waitingEvents.filter((e) => e.time > t);
      this.play(due.map((e) => e.ev));
    }

    this.fx.step(dt);
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    this.moveCamera(dt, w, h);

    if (live && latest) this.draw(w, h, latest, t);
    if (now - this.hudAt > 90) {
      this.hudAt = now;
      this.emitHud(latest);
    }
  };

  /** Chromebooks and old phones: drop resolution and particles before dropping frames. */
  private watchSpeed(raw: number) {
    if (raw > 0.2) return;
    this.slowFrames = Math.max(0, this.slowFrames + (raw > 0.024 ? 1 : -0.6));
    if (this.slowFrames > 70 && this.fx.quality > 0.4) {
      this.slowFrames = 0;
      this.fx.quality = this.dpr > 1 ? 0.7 : 0.4;
      this.resize(this.dpr > 1 ? 1 : 0.8);
    }
  }

  private resize(cap = this.fx.quality < 1 ? this.dpr : 2) {
    this.dpr = Math.min(cap, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round((this.mount.clientWidth || 640) * this.dpr));
    this.canvas.height = Math.max(1, Math.round((this.mount.clientHeight || 360) * this.dpr));
  }

  private stepSelf(latest: Snapshot) {
    const p = this.pred!;
    const cmd = this.readCommand();
    const c = { seq: this.seq++, cmd };
    this.pending.push(c);
    if (this.pending.length > 90) this.pending.shift();
    this.unsent.push(c);
    this.prevX = p.x;
    this.prevY = p.y;
    if (!isScripted(p)) this.sim.predict(p, latest.countdown > 0 ? neutralCommand(cmd.aimAngle) : cmd);
    this.play(this.sim.drainEvents().filter((e) => OWN.has(e.type)), true);
    if (this.unsent.length >= 2) {
      this.send(encodeInput(this.unsent, this.delay + this.getRtt() / 1000));
      this.unsent = [];
    }
  }

  private blend(t: number, dt: number) {
    const b = this.buf;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].time > t) i--;
    const next = b[i];
    const prev = b[Math.max(0, i - 1)];
    const span = next.time - prev.time;
    const k = span > 0 ? Math.max(0, Math.min(1, (t - prev.time) / span)) : 1;

    this.order = [];
    const alive = new Set<number>();
    for (const nf of next.snap.fighters) {
      alive.add(nf.slot);
      const pf = prev.snap.fighters.find((o) => o.slot === nf.slot) ?? nf;
      let out = this.shown.get(nf.slot);
      if (!out) {
        out = blank();
        out.trailHp = nf.state.hp;
        this.shown.set(nf.slot, out);
      }
      out.id = nf.state.id;
      const trail = out.trailHp;
      blendFighter(out, pf.state, nf.state, k);

      if (nf.slot === this.selfSlot && this.pred && this.serverSelf && !isScripted(this.serverSelf)) {
        const mix = this.acc / TICK_DT;
        copyOwned(out, this.pred);
        out.x = this.prevX + (this.pred.x - this.prevX) * mix + this.offX;
        out.y = this.prevY + (this.pred.y - this.prevY) * mix + this.offY;
      } else if (nf.slot === this.selfSlot && this.pred) {
        this.offX = out.x - this.pred.x;
        this.offY = out.y - this.pred.y;
      }
      out.trailHp = trail < out.hp ? out.hp : trail + (out.hp - trail) * Math.min(1, dt * 4.5);
      this.order.push(out);
    }
    for (const s of this.shown.keys()) if (!alive.has(s)) this.shown.delete(s);
  }

  private play(events: SimEvent[], own = false) {
    if (!events.length) return;
    const me = fid(this.selfSlot);
    this.fx.consume(events, {
      selfId: me,
      camX: this.camX,
      halfW: WORLD_W / 2 / this.zoom,
      skip: own ? undefined : (ev) => ev.by === me && OWN.has(ev.type),
      shake: (v) => { this.trauma = Math.min(1, this.trauma + v); },
    });
  }

  private moveCamera(dt: number, w: number, h: number) {
    const me = this.shown.get(this.selfSlot);
    const base = Math.min(w / WORLD_W, h / WORLD_H);
    // Show about 1,280 px of the stage. Tall phones zoom in more so fighters stay readable.
    const goal = Math.max(1.25, Math.min(2.6, w / (1280 * base) > 1.4 ? 1.25 : (h / base / WORLD_H) * 1.25));
    this.zoom += (goal - this.zoom) * Math.min(1, dt * 4);
    if (me) {
      const look = this.mouseSeen && !this.touch ? Math.max(-150, Math.min(150, (this.curX - me.x) * 0.2)) : me.facing * 60;
      this.camX += (me.x + look - this.camX) * Math.min(1, dt * 7);
      this.camY += (me.y - 90 - this.camY) * Math.min(1, dt * 6);
    }
    const s = base * this.zoom;
    const hw = w / s / 2;
    const hh = h / s / 2;
    this.camX = hw * 2 >= BRAWL_W ? BRAWL_W / 2 : Math.max(hw, Math.min(BRAWL_W - hw, this.camX));
    this.camY = hh * 2 >= WORLD_H ? WORLD_H / 2 : Math.max(hh, Math.min(WORLD_H - hh, this.camY));
  }

  private leader(): number {
    let best = -1;
    let kos = 0;
    let deaths = 0;
    for (const f of this.board) {
      if (f.kos > kos || (f.kos === kos && kos > 0 && f.deaths < deaths)) {
        best = f.slot;
        kos = f.kos;
        deaths = f.deaths;
      }
    }
    return best;
  }

  private draw(w: number, h: number, latest: Snapshot, t: number) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const arena = getBrawlArena(this.arenaId);
    const lead = this.leader();
    const tag = (f: FighterState): FighterTag => {
      const s = slotOf(f.id);
      const self = s === this.selfSlot;
      return {
        label: this.names.get(s) ?? CLASS_SPECS[f.cls].nameKo,
        color: PLAYER_COLORS[s] ?? '#94a3b8',
        hp: self ? '#22c55e' : '#ef4444',
        isSelf: self,
        crown: s === lead,
      };
    };
    const owner = latest.captureOwner ?? latest.captureBy;
    const ownSlot = owner ? slotOf(owner) : -1;
    const shake = this.trauma * this.trauma * 13;
    const me = this.shown.get(this.selfSlot);
    renderArenaFrame(ctx, w, h, {
      arena,
      fighters: this.order,
      tag,
      crates: this.crates,
      barrels: this.barrels,
      pickups: latest.pickups,
      projectiles: this.projectilesAt(t),
      particles: this.fx.particles,
      callouts: this.fx.callouts,
      capture: {
        color: owner ? PLAYER_COLORS[ownSlot] : '#94a3b8',
        label: latest.captureOwner ? `${this.names.get(ownSlot) ?? ''} 점령 중` : null,
        progress: latest.captureProgress / 100,
      },
      camera: {
        x: this.camX, y: this.camY, zoom: this.zoom,
        shakeX: (Math.random() - 0.5) * 2 * shake, shakeY: (Math.random() - 0.5) * 2 * shake,
      },
      cursorWorldX: this.curX,
      cursorWorldY: this.curY,
      showCursorReticle: this.mouseSeen && !this.touch && !!me,
      reticleFighter: me,
      elapsed: this.elapsed,
      dpr: this.dpr,
    });
    this.drawRadar(w, h);
  }

  private projectilesAt(t: number): Projectile[] {
    const b = this.buf;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].time > t) i--;
    const next = b[i];
    const prev = b[Math.max(0, i - 1)];
    const out: Projectile[] = [];
    const make = (p: Snapshot['projectiles'][number], x: number, y: number) => {
      out.push({
        active: true, ownerId: fid(p.owner), kind: p.kind, laptopKind: LAPTOP_ORDER[p.laptop], x, y,
        prevX: x - p.vx * 0.018, prevY: y - p.vy * 0.018, vx: p.vx, vy: p.vy, rotation: t * 16,
        damage: 0, knockback: 0, bouncesLeft: 0, life: 1,
      });
    };
    for (const p of next.snap.projectiles) {
      const a = prev.snap.projectiles.find((o) => o.slot === p.slot && o.gen === p.gen);
      if (a && next !== prev) {
        const k = Math.max(0, Math.min(1, (t - prev.time) / (next.time - prev.time)));
        make(p, a.x + (p.x - a.x) * k, a.y + (p.y - a.y) * k);
      } else if (t > prev.time + 0.02 || t >= next.time) {
        const d = Math.min(0, t - next.time);
        make(p, p.x + p.vx * d, p.y + p.vy * d);
      }
    }
    return out;
  }

  /** Thin strip showing where everyone is on the wide stage. */
  private drawRadar(w: number, h: number) {
    const ctx = this.ctx;
    const rw = Math.min(320, w * 0.4);
    const x = (w - rw) / 2;
    const y = h - 20;
    ctx.save();
    ctx.fillStyle = 'rgba(15,23,42,0.6)';
    ctx.beginPath();
    ctx.roundRect(x - 8, y - 7, rw + 16, 14, 7);
    ctx.fill();
    for (const f of this.order) {
      if (f.ko) continue;
      const s = slotOf(f.id);
      const self = s === this.selfSlot;
      ctx.fillStyle = PLAYER_COLORS[s] ?? '#fff';
      ctx.beginPath();
      ctx.arc(x + (f.x / BRAWL_W) * rw, y, self ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      if (self) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private emitHud(s: Snapshot | null) {
    const f = this.pred;
    let self: OnlineHudState['self'] = null;
    if (f) {
      const spec = CLASS_SPECS[f.cls];
      const ammo =
        f.cls === 'sean' ? (f.seanLaptopReloadTimer > 0 ? '새 노트북 꺼내는 중' : `노트북 ${f.seanLaptopHp}/5`)
          : f.cls === 'ian' ? (f.ianReloadTimer > 0 ? '젓가락 뜯는 중' : `젓가락 ${f.ianChopsticks}/20`)
            : f.cls === 'jun' ? `골프공 ${f.junBalls}/3` : '';
      const status =
        f.concussedTimer > 0 ? '어질어질' : f.lacesTiedTimer > 0 ? '신발끈 묶임' : f.slowedTimer > 0 ? '느려짐'
          : f.speedBoostTimer > 0 ? '가속!' : f.invulnTimer > 0 ? '보호 중' : '';
      self = {
        cls: f.cls, hp: Math.ceil(f.hp), maxHp: f.maxHp, shield: Math.round(f.shield), rollReady: f.rollCooldown <= 0,
        ammo, status,
        skills: spec.skills.map((sk, i) => ({
          key: sk.keyHint,
          name: f.cls === 'ian' && i === 0 ? `복제: ${f.ianAiMimicLabel}` : sk.nameKo,
          color: sk.color,
          cd: f.skillCooldowns[i],
          max: sk.cooldown,
          ready: f.skillCooldowns[i] <= 0 && !(f.cls === 'jun' && i === 1 && f.junBalls <= 0),
        })),
      };
    }
    if (f && !f.ko) this.killer = null;
    this.onHud({
      timeLeft: s?.timeLeft ?? 0,
      countdown: s?.countdown ?? 0,
      respawn: s?.respawn ?? 0,
      ko: f?.ko ?? false,
      killer: this.killer,
      self,
      board: this.board
        .map((b) => ({ slot: b.slot, kos: b.kos, deaths: b.deaths, cls: b.state.cls }))
        .sort((a, b) => b.kos - a.kos || a.deaths - b.deaths || a.slot - b.slot),
      feed: this.feed,
      waiting: !s,
    });
  }

  /** For automated checks: how far the drawn fighter sits from the server's truth. */
  public debug() {
    const jump = this.pred ? Math.hypot(this.offX, this.offY) : 0;
    this.wasAt = this.pred?.x ?? null;
    return { delay: this.delay, jitter: this.jitter, pending: this.pending.length, correction: jump, x: this.wasAt, fighters: this.order.length, quality: this.fx.quality, dpr: this.dpr };
  }

  public dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.releaseAll);
    document.removeEventListener('visibilitychange', this.releaseAll);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.audio.dispose();
    this.canvas.remove();
  }
}

/** Effects of our own movement are played by prediction, so the server's echo is dropped. */
const OWN = new Set<SimEvent['type']>(['melee_swing', 'roll_jump', 'dust']);
