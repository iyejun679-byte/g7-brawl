import { DuelAudioEngine } from './audio';
import { FxSystem } from './fx';
import { renderArenaFrame, type FighterTag } from './renderer';
import { ARENAS, CLASS_SPECS, WORLD_H, WORLD_W, getFighterHeight } from './rules';
import { DuelSimulation } from './simulation';
import type {
  DuelHudSnapshot,
  FighterCommandInput,
  FighterId,
  FighterState,
  GamePhase,
  MatchConfig,
  SimEvent,
  SkillSlot,
  TacticalPerk,
} from './types';

export class Duel2DEngine {
  private mountEl: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private resizeObserver: ResizeObserver;
  public readonly audio = new DuelAudioEngine();

  private sim: DuelSimulation;

  private onHudUpdate: (snap: DuelHudSnapshot) => void;
  private onMatchOver: (winner: FighterId, snap: DuelHudSnapshot) => void;
  private onPhaseChange: (phase: GamePhase, snap: DuelHudSnapshot) => void;

  private readonly fx = new FxSystem(this.audio);

  private keysHeld = new Set<string>();
  private keysJustPressed = new Set<string>();
  private mouseLeftDown = false;
  private mouseLeftJustPressed = false;
  private mouseClientX = 0;
  private mouseClientY = 0;
  private cursorWorldX = 950;
  private cursorWorldY = 660;
  private hasMouseMoved = false;

  private camX = WORLD_W * 0.5;
  private camY = WORLD_H * 0.54;
  private camZoom = 1.0;

  private frameId = 0;
  private isHeadless =
    typeof navigator !== 'undefined' &&
    (Boolean(navigator.webdriver) || /HeadlessChrome/i.test(navigator.userAgent));
  private lastTime = performance.now();
  private elapsed = 0;
  private hudEmitAccum = 0;
  private disposed = false;

  constructor(
    mountEl: HTMLElement,
    initialConfig: MatchConfig,
    callbacks: {
      onHudUpdate: (snap: DuelHudSnapshot) => void;
      onMatchOver: (winner: FighterId, snap: DuelHudSnapshot) => void;
      onPhaseChange: (phase: GamePhase, snap: DuelHudSnapshot) => void;
    },
    initialPhase: GamePhase = 'title',
  ) {
    this.mountEl = mountEl;
    this.onHudUpdate = callbacks.onHudUpdate;
    this.onMatchOver = callbacks.onMatchOver;
    this.onPhaseChange = callbacks.onPhaseChange;

    this.sim = new DuelSimulation(initialConfig, initialPhase);
    document.body.dataset.state = initialPhase;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'block w-full h-full cursor-crosshair';
    this.canvas.dataset.testid = 'duel-2d-canvas';
    this.mountEl.appendChild(this.canvas);
    const context = this.canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('2D canvas context unavailable');
    }
    this.ctx = context;

    this.resizeCanvas();
    this.resizeObserver = new ResizeObserver(() => this.resizeCanvas());
    this.resizeObserver.observe(this.mountEl);

    this.bindEvents();
    this.tick();
  }

  private resizeCanvas() {
    const rect = this.mountEl.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, Math.round(rect.width || window.innerWidth));
    const h = Math.max(240, Math.round(rect.height || window.innerHeight));
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public setPhase(next: GamePhase) {
    this.sim.phase = next;
    document.body.dataset.state = next;
    if (next !== 'playing') {
      this.keysHeld.clear();
      this.keysJustPressed.clear();
      this.mouseLeftDown = false;
    }
    this.emitHud();
  }

  public startNewMatch(config: MatchConfig) {
    this.audio.unlock();
    this.resetMatch(config, 'playing');
  }

  public selectDraftPerk(perkId: TacticalPerk['id']) {
    if (this.sim.phase !== 'round_draft') return;
    this.sim.selectDraftPerk(perkId, 'p1');
    this.consumeSimEvents(this.sim.drainEvents());
    document.body.dataset.state = 'playing';
    this.onPhaseChange('playing', this.buildHudSnapshot());
  }

  public triggerPlayerSkill(slot: SkillSlot) {
    if (this.sim.phase !== 'playing') return;
    this.sim.triggerSkill('p1', slot);
    this.consumeSimEvents(this.sim.drainEvents());
    this.emitHud();
  }

  public toggleMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.emitHud();
    return next;
  }

  public resetMatch(config: MatchConfig, nextPhase: GamePhase) {
    this.sim.resetMatch(config, nextPhase);
    this.sim.drainEvents();
    this.fx.clear();
    this.camX = WORLD_W * 0.5;
    this.camY = WORLD_H * 0.54;
    this.camZoom = 1.0;
    document.body.dataset.state = nextPhase;
    this.emitHud();
  }

  private bindEvents() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleBlur);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  private handleContextMenu = (e: MouseEvent) => {
    if (this.sim.phase === 'playing') e.preventDefault();
  };

  private handleBlur = () => {
    this.keysHeld.clear();
    this.keysJustPressed.clear();
    this.mouseLeftDown = false;
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

    if (this.sim.phase === 'playing') {
      if (e.code === 'Escape') {
        e.preventDefault();
        this.onPhaseChange('paused', this.buildHudSnapshot());
        return;
      }
      if (e.code === 'KeyM') {
        this.toggleMute();
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
    } else if (this.sim.phase === 'paused' && e.code === 'Escape') {
      e.preventDefault();
      this.onPhaseChange('playing', this.buildHudSnapshot());
      return;
    }

    if (!this.keysHeld.has(e.code)) {
      this.keysJustPressed.add(e.code);
    }
    this.keysHeld.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keysHeld.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent) => {
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.hasMouseMoved = true;
  };

  private handleMouseDown = (e: MouseEvent) => {
    this.audio.unlock();
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.hasMouseMoved = true;
    if (e.button === 0) {
      if (!this.mouseLeftDown) this.mouseLeftJustPressed = true;
      this.mouseLeftDown = true;
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseLeftDown = false;
  };

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    const baseScale = Math.min(w / WORLD_W, h / WORLD_H);
    const scale = baseScale * this.camZoom;
    const sx = clientX - rect.left - w * 0.5;
    const sy = clientY - rect.top - h * 0.5;
    return {
      x: sx / scale + this.camX,
      y: sy / scale + this.camY,
    };
  }

  private tick = () => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += rawDt;

    if (this.hasMouseMoved) {
      const worldPt = this.screenToWorld(this.mouseClientX, this.mouseClientY);
      this.cursorWorldX = worldPt.x;
      this.cursorWorldY = worldPt.y;
    }

    if (this.sim.phase === 'playing' || this.sim.phase === 'title') {
      const prevPhase = this.sim.phase;
      const p1Cmd =
        this.sim.phase === 'playing'
          ? this.sim.config.mode === 'local2p'
            ? this.readLocalP1KeyboardCommand()
            : this.readMouseAimedCommand(this.sim.p1)
          : undefined;
      const p2Cmd =
        this.sim.phase === 'playing' && this.sim.config.mode === 'local2p'
          ? this.readLocalP2KeyboardCommand()
          : undefined;

      this.sim.step(rawDt, p1Cmd, p2Cmd);
      this.consumeSimEvents(this.sim.drainEvents());
      this.fx.step(rawDt);
      this.updateCamera(rawDt);

      const nextPhase = this.sim.phase as GamePhase;
      if (nextPhase !== prevPhase) {
        document.body.dataset.state = nextPhase;
        const hud = this.buildHudSnapshot();
        this.onHudUpdate(hud);
        if (nextPhase === 'gameover' && this.sim.winnerId) {
          this.onMatchOver(this.sim.winnerId, hud);
        } else {
          this.onPhaseChange(nextPhase, hud);
        }
      }
    }

    const rect = this.canvas.getBoundingClientRect();
    const viewW = rect.width || window.innerWidth;
    const viewH = rect.height || window.innerHeight;
    const shakeMag = this.sim.trauma * this.sim.trauma * 14;
    const shakeX = (Math.random() - 0.5) * 2 * shakeMag;
    const shakeY = (Math.random() - 0.5) * 2 * shakeMag;

    renderArenaFrame(this.ctx, viewW, viewH, {
      arena: ARENAS[this.sim.config.arenaId],
      fighters: this.sim.fighters,
      tag: this.tag,
      crates: this.sim.crates,
      barrels: this.sim.barrels,
      pickups: this.sim.pickups,
      projectiles: this.sim.projectiles,
      particles: this.fx.particles,
      callouts: this.fx.callouts,
      capture: this.captureView(),
      camera: {
        x: this.camX,
        y: this.camY,
        zoom: this.camZoom,
        shakeX,
        shakeY,
      },
      cursorWorldX: this.cursorWorldX,
      cursorWorldY: this.cursorWorldY,
      showCursorReticle: this.sim.phase === 'playing' && this.sim.config.mode !== 'local2p',
      reticleFighter: this.sim.p1,
      elapsed: this.elapsed,
    });

    this.keysJustPressed.clear();
    this.mouseLeftJustPressed = false;

    if (this.sim.phase === 'playing') {
      this.hudEmitAccum += rawDt;
      const emitInterval = this.isHeadless ? 0.22 : 0.08;
      if (this.hudEmitAccum >= emitInterval) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    }

    if (this.isHeadless) {
      const delay =
        this.sim.phase === 'paused' ||
        this.sim.phase === 'gameover' ||
        this.sim.phase === 'round_draft'
          ? 240
          : 90;
      this.frameId = window.setTimeout(this.tick, delay);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private readMouseAimedCommand(fighter: typeof this.sim.p1): FighterCommandInput {
    const moveDir: -1 | 0 | 1 =
      this.keysHeld.has('KeyD') && !this.keysHeld.has('KeyA')
        ? 1
        : this.keysHeld.has('KeyA') && !this.keysHeld.has('KeyD')
          ? -1
          : 0;
    const jump = this.keysJustPressed.has('KeyW') || this.keysJustPressed.has('Space');
    const crouch = this.keysHeld.has('KeyS');
    const roll = this.keysJustPressed.has('ShiftLeft');
    const skills: [boolean, boolean] = [
      this.keysJustPressed.has('KeyQ'),
      this.keysJustPressed.has('KeyE'),
    ];
    const skillEHeld = this.keysHeld.has('KeyE');

    const shoulderY = fighter.y - getFighterHeight(fighter) * 0.62;
    const aimAngle = Math.atan2(this.cursorWorldY - shoulderY, this.cursorWorldX - fighter.x);
    const attackHeld = this.mouseLeftDown || this.keysHeld.has('KeyF');
    const attackJustPressed = this.mouseLeftJustPressed || this.keysJustPressed.has('KeyF');

    return {
      moveDir,
      jump,
      crouch,
      roll,
      aimAngle,
      attackHeld,
      attackJustPressed,
      skills,
      skillEHeld,
    };
  }

  private readLocalP1KeyboardCommand(): FighterCommandInput {
    // Strictly Left Zone: WASD move/jump/crouch, F attack, Q/E skills, Left Shift roll
    const moveDir: -1 | 0 | 1 =
      this.keysHeld.has('KeyD') && !this.keysHeld.has('KeyA')
        ? 1
        : this.keysHeld.has('KeyA') && !this.keysHeld.has('KeyD')
          ? -1
          : 0;
    const jump = this.keysJustPressed.has('KeyW');
    const crouch = this.keysHeld.has('KeyS');
    const roll = this.keysJustPressed.has('ShiftLeft');
    const skills: [boolean, boolean] = [
      this.keysJustPressed.has('KeyQ'),
      this.keysJustPressed.has('KeyE'),
    ];
    const dx = this.sim.p2.x - this.sim.p1.x;
    const dy = this.sim.p2.y - 45 - (this.sim.p1.y - 45);
    const aimAngle = Math.atan2(dy, dx || this.sim.p1.facing);
    return {
      moveDir,
      jump,
      crouch,
      roll,
      aimAngle,
      attackHeld: this.keysHeld.has('KeyF'),
      attackJustPressed: this.keysJustPressed.has('KeyF'),
      skills,
      skillEHeld: this.keysHeld.has('KeyE'),
    };
  }

  private readLocalP2KeyboardCommand(): FighterCommandInput {
    // Strictly Right Zone (2-key G/H gap from P1): Arrows move/jump/crouch, J attack, K/L skills, Right Shift roll
    const moveDir: -1 | 0 | 1 =
      this.keysHeld.has('ArrowRight') && !this.keysHeld.has('ArrowLeft')
        ? 1
        : this.keysHeld.has('ArrowLeft') && !this.keysHeld.has('ArrowRight')
          ? -1
          : 0;
    const jump = this.keysJustPressed.has('ArrowUp');
    const crouch = this.keysHeld.has('ArrowDown');
    const roll = this.keysJustPressed.has('ShiftRight');
    const skills: [boolean, boolean] = [
      this.keysJustPressed.has('KeyK'),
      this.keysJustPressed.has('KeyL'),
    ];
    const dx = this.sim.p1.x - this.sim.p2.x;
    const dy = this.sim.p1.y - 45 - (this.sim.p2.y - 45);
    const aimAngle = Math.atan2(dy, dx || this.sim.p2.facing);
    return {
      moveDir,
      jump,
      crouch,
      roll,
      aimAngle,
      attackHeld: this.keysHeld.has('KeyJ'),
      attackJustPressed: this.keysJustPressed.has('KeyJ'),
      skills,
      skillEHeld: this.keysHeld.has('KeyL'),
    };
  }

  private consumeSimEvents(events: SimEvent[]) {
    const onTitle = this.sim.phase === 'title';
    this.fx.consume(onTitle ? events.filter((ev) => ev.type !== 'callout') : events, {
      camX: this.camX,
      halfW: WORLD_W * 0.5,
    });
  }

  private updateCamera(dt: number) {
    if (this.sim.phase === 'title') {
      this.camX += (WORLD_W * 0.5 - this.camX) * dt * 2;
      this.camY += (WORLD_H * 0.53 - this.camY) * dt * 2;
      this.camZoom += (1.0 - this.camZoom) * dt * 2;
      return;
    }

    const fighters = this.sim.p3 ? [this.sim.p1, this.sim.p2, this.sim.p3] : [this.sim.p1, this.sim.p2];
    const alive = fighters.filter((f) => !f.ko);
    const tracked = alive.length > 0 ? alive : fighters;

    let minX = tracked[0].x;
    let maxX = tracked[0].x;
    let sumX = 0;
    let sumY = 0;
    for (const f of tracked) {
      if (f.x < minX) minX = f.x;
      if (f.x > maxX) maxX = f.x;
      sumX += f.x;
      sumY += f.y;
    }
    const midX = sumX / tracked.length;
    const midY = sumY / tracked.length - 60;
    let targetZoom = this.sim.p3 ? 0.99 : 1.05;
    const spanX = maxX - minX;
    if (spanX > 920) targetZoom = 0.94;
    else if (spanX < 420 && !this.sim.p3) targetZoom = 1.13;

    this.camX += (midX - this.camX) * Math.min(1, dt * 6.5);
    this.camY += (midY - this.camY) * Math.min(1, dt * 6.5);
    this.camZoom += (targetZoom - this.camZoom) * Math.min(1, dt * 5.5);

    const halfVisW = (WORLD_W * 0.5) / this.camZoom;
    const halfVisH = (WORLD_H * 0.5) / this.camZoom;
    this.camX = Math.max(halfVisW, Math.min(WORLD_W - halfVisW, this.camX));
    this.camY = Math.max(halfVisH, Math.min(WORLD_H - halfVisH, this.camY));
  }

  private tag = (f: FighterState): FighterTag => {
    const name = CLASS_SPECS[f.cls].nameKo;
    if (f.id === 'p1') return { label: `P1 ${name}`, color: '#0284c7', hp: '#10b981', isSelf: false };
    if (f.id === 'p3') return { label: `AI3 ${name}`, color: '#d97706', hp: '#f59e0b', isSelf: false };
    const prefix = this.sim.config.mode === 'local2p' ? 'P2' : 'AI2';
    return { label: `${prefix} ${name}`, color: '#dc2626', hp: '#ef4444', isSelf: false };
  };

  private captureView() {
    const o = this.sim.captureOwner;
    const p = this.sim.captureProgress;
    const by = o ?? (p > 0 ? 'p1' : p < 0 ? 'p2' : null);
    return {
      color: by === 'p1' ? '#38bdf8' : by === 'p2' ? '#ef4444' : by === 'p3' ? '#f59e0b' : '#94a3b8',
      label: o === 'p1' ? 'P1 점령' : o === 'p3' ? 'AI 3 점령' : o ? '상대 점령' : null,
      progress: Math.abs(p) / 100,
    };
  }

  private buildHudSnapshot(): DuelHudSnapshot {
    return this.sim.buildHudSnapshot(this.audio.isMuted(), 'p1');
  }

  private emitHud() {
    this.onHudUpdate(this.buildHudSnapshot());
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleBlur);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.audio.dispose();
    if (this.canvas.parentNode === this.mountEl) {
      this.mountEl.removeChild(this.canvas);
    }
  }
}
