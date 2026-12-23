import { getBrawlArena, getBrawlSpawns } from './brawlArena.ts';
import { CLASS_ORDER, CLASS_SPECS, computeAiCommand, createFighter } from './rules.ts';
import { DuelSimulation } from './simulation.ts';
import type {
  ArenaId,
  ArenaSpec,
  Difficulty,
  FighterClass,
  FighterCommandInput,
  FighterId,
  FighterState,
  SkillSlot,
} from './types.ts';

export const MAX_PLAYERS = 11;
export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;
export const RESPAWN_SEC = 3;
export const SPAWN_SHIELD_SEC = 1.6;
export const COUNTDOWN_SEC = 3;
const KO_HEAL = 30;
const PROP_RESPAWN_SEC = 22;
const HISTORY_TICKS = 24;
const MAX_REWIND_SEC = 0.25;

export interface BrawlConfig {
  arenaId: ArenaId;
  minutes: number;
  difficulty: Difficulty;
}

export interface BrawlEntry {
  id: FighterId;
  isBot: boolean;
  cls: FighterClass;
  kos: number;
  deaths: number;
  damage: number;
  streak: number;
  bestStreak: number;
  respawnTimer: number;
  lastHitBy: FighterId | null;
  lastHitAgo: number;
}

export interface BrawlRank {
  id: FighterId;
  rank: number;
  cls: FighterClass;
  kos: number;
  deaths: number;
  damage: number;
  bestStreak: number;
}

export interface KoRecord {
  killer: FighterId | null;
  victim: FighterId;
  streak: number;
}

export function neutralCommand(aimAngle = 0): FighterCommandInput {
  return {
    moveDir: 0,
    jump: false,
    crouch: false,
    roll: false,
    aimAngle,
    attackHeld: false,
    attackJustPressed: false,
    skills: [false, false],
    skillEHeld: false,
  };
}

/** True while another player decides where this body goes, so the client must not guess ahead. */
export function isScripted(f: FighterState): boolean {
  return f.mjGrabbedById !== null || f.mjGrabTimer > 0 || f.mjStompPhase !== 'none';
}

/**
 * Free-for-all match for up to 11 fighters with respawns and a clock.
 * Runs on the server as the only authority. The client reuses `predict` for its own fighter.
 */
export class BrawlSimulation extends DuelSimulation {
  public entries = new Map<FighterId, BrawlEntry>();
  public koLog: KoRecord[] = [];
  public tick = 0;
  public timeLeft = 0;
  public countdown = 0;
  public captureBy: FighterId | null = null;
  public over = false;
  public brawl: BrawlConfig;

  private propTimers = new Map<string, number>();
  private history = new Map<FighterId, Array<{ x: number; y: number }>>();
  /** How far in the past each player sees the others, in seconds. */
  public viewLag = new Map<FighterId, number>();
  private nowhere: FighterState;

  constructor(cfg: BrawlConfig) {
    super(
      {
        mode: 'online',
        difficulty: cfg.difficulty,
        arenaId: cfg.arenaId,
        p1Class: 'sean',
        p2Class: 'andy',
        p3Class: 'mj',
        roundsToWin: 1,
      },
      'title',
    );
    this.brawl = cfg;
    this.nowhere = createFighter('nobody', 'sean', true, -9999, 0);
    this.nowhere.ko = true;
    while (this.projectiles.length < 96) this.projectiles.push({ ...this.projectiles[0], active: false });
    this.startMatch(cfg);
  }

  protected override get arena(): ArenaSpec {
    return getBrawlArena(this.config.arenaId);
  }

  public startMatch(cfg: BrawlConfig) {
    this.brawl = cfg;
    this.config = { ...this.config, arenaId: cfg.arenaId, difficulty: cfg.difficulty };
    const arena = this.arena;
    this.crates = arena.crates.map((c) => ({ ...c, destroyed: false }));
    this.barrels = arena.barrels.map((b) => ({ ...b, exploded: false }));
    this.pickups = arena.pickupSpots.map((p, i) => ({
      id: `pk_${i}`,
      x: p.x,
      y: p.y,
      kind: p.kind,
      active: true,
      respawnTimer: 0,
    }));
    for (const pr of this.projectiles) pr.active = false;
    this.propTimers.clear();
    this.history.clear();
    this.events = [];
    this.koLog = [];
    this.captureOwner = null;
    this.captureProgress = 0;
    this.captureBy = null;
    this.airdropTimer = 9;
    this.seanSpinTickTimer = {};
    this.timeLeft = cfg.minutes * 60;
    this.countdown = COUNTDOWN_SEC;
    this.over = false;
    this.phase = 'playing';
    this.fighters = [];
    const everyone = [...this.entries.values()];
    this.entries.clear();
    for (const e of everyone) this.addFighter(e.id, e.cls, e.isBot);
  }

  public addFighter(id: FighterId, cls: FighterClass, isBot: boolean) {
    this.removeFighter(id);
    this.entries.set(id, {
      id,
      isBot,
      cls,
      kos: 0,
      deaths: 0,
      damage: 0,
      streak: 0,
      bestStreak: 0,
      respawnTimer: 0,
      lastHitBy: null,
      lastHitAgo: 99,
    });
    this.spawn(id);
  }

  public removeFighter(id: FighterId) {
    const f = this.fighters.find((o) => o.id === id);
    if (f) this.releaseGrabsAround(f);
    this.fighters = this.fighters.filter((o) => o.id !== id);
    this.entries.delete(id);
    this.history.delete(id);
    this.viewLag.delete(id);
    for (const pr of this.projectiles) if (pr.ownerId === id) pr.active = false;
    if (this.captureOwner === id) this.captureOwner = null;
  }

  /** Picks a new character. It takes effect right away before the match, otherwise at the next respawn. */
  public setClass(id: FighterId, cls: FighterClass) {
    const e = this.entries.get(id);
    if (!e || !CLASS_ORDER.includes(cls)) return;
    e.cls = cls;
    if (this.countdown > 0) this.spawn(id);
  }

  private spawn(id: FighterId) {
    const e = this.entries.get(id);
    if (!e) return;
    const others = this.fighters.filter((o) => o.id !== id && !o.ko);
    const spots = getBrawlSpawns(this.config.arenaId);
    let best = spots[0];
    let bestScore = -Infinity;
    for (const s of spots) {
      let near = 2000;
      for (const o of others) near = Math.min(near, Math.hypot(o.x - s.x, o.y - s.y));
      const score = near + Math.random() * 120;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    const f = createFighter(id, e.cls, e.isBot, best.x, best.y);
    f.facing = best.x < this.worldW * 0.5 ? 1 : -1;
    f.aimAngle = f.facing === 1 ? 0 : Math.PI;
    f.rollDir = f.facing;
    f.invulnTimer = SPAWN_SHIELD_SEC;
    e.respawnTimer = 0;
    e.lastHitBy = null;
    e.lastHitAgo = 99;
    const i = this.fighters.findIndex((o) => o.id === id);
    if (i >= 0) this.fighters[i] = f;
    else this.fighters.push(f);
    this.history.delete(id);
  }

  protected override getNearestOpponent(f: FighterState): FighterState {
    let best: FighterState | null = null;
    let bestDist = Infinity;
    for (const o of this.fighters) {
      if (o.id === f.id || o.ko) continue;
      // Protected fighters are poor targets, so treat them as further away.
      const d = Math.hypot(o.x - f.x, o.y - f.y) + (o.invulnTimer > 0 ? 500 : 0);
      if (d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    return best ?? this.nowhere;
  }

  protected override onDamage(attacker: FighterState, target: FighterState, amount: number) {
    const a = this.entries.get(attacker.id);
    if (a && attacker.id !== target.id) a.damage += amount;
    const t = this.entries.get(target.id);
    if (t && attacker.id !== target.id) {
      t.lastHitBy = attacker.id;
      t.lastHitAgo = 0;
    }
  }

  protected override onKo(attacker: FighterState | null, target: FighterState) {
    const t = this.entries.get(target.id);
    if (!t) return;
    this.releaseGrabsAround(target);
    // A barrel nobody owns still credits whoever hit the victim moments ago.
    let killerId = attacker && attacker.id !== target.id ? attacker.id : null;
    if (!killerId && t.lastHitBy && t.lastHitAgo < 4) killerId = t.lastHitBy;
    const k = killerId ? this.entries.get(killerId) : undefined;
    t.deaths++;
    t.streak = 0;
    t.respawnTimer = RESPAWN_SEC;
    if (k) {
      k.kos++;
      k.streak++;
      k.bestStreak = Math.max(k.bestStreak, k.streak);
      const kf = this.fighters.find((o) => o.id === k.id);
      if (kf && !kf.ko) {
        kf.hp = Math.min(kf.maxHp, kf.hp + KO_HEAL);
        this.emit({
          type: 'callout',
          x: kf.x,
          y: kf.y - 150,
          text: k.streak >= 3 ? `${k.streak}연속 KO!!` : 'KO! +30 HP',
          color: '#fde047',
          scale: k.streak >= 3 ? 1.5 : 1.2,
          to: kf.id,
        });
      }
    }
    this.koLog.push({ killer: k ? k.id : null, victim: target.id, streak: k ? k.streak : 0 });
  }

  // ---- Lag compensation: check hits against where the attacker saw everyone ----

  private rewound(attacker: FighterState, fn: () => void) {
    const lag = Math.min(MAX_REWIND_SEC, this.viewLag.get(attacker.id) ?? 0);
    const back = Math.round(lag * TICK_RATE);
    if (back <= 0 || attacker.isBot) return fn();
    const saved: Array<[FighterState, number, number, number, number]> = [];
    for (const o of this.fighters) {
      if (o.id === attacker.id || o.ko) continue;
      const h = this.history.get(o.id);
      if (!h || h.length === 0) continue;
      const past = h[Math.max(0, h.length - back)];
      saved.push([o, o.x, o.y, past.x, past.y]);
      o.x = past.x;
      o.y = past.y;
    }
    fn();
    for (const [o, x, y, px, py] of saved) {
      if (o.x === px && o.y === py) {
        o.x = x;
        o.y = y;
      }
    }
  }

  protected override executeMeleeHitCheck(f: FighterState, enemy: FighterState, power: number) {
    this.rewound(f, () => super.executeMeleeHitCheck(f, enemy, power));
  }

  protected override activateSkill(f: FighterState, enemy: FighterState, slot: SkillSlot, charge = 0) {
    this.rewound(f, () => super.activateSkill(f, enemy, slot, charge));
  }

  // ---- Main loop ----

  public stepMatch(cmds: Map<FighterId, FighterCommandInput>) {
    const dt = TICK_DT;
    this.tick++;
    if (this.over) return;
    this.hitstopTimer = 0; // A freeze that is fun in a duel would stall ten other players.

    if (this.countdown > 0) {
      this.countdown = Math.max(0, this.countdown - dt);
      if (this.countdown === 0) this.emit({ type: 'round_horn', victory: true });
    } else {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
    }
    const frozen = this.countdown > 0;

    for (const e of this.entries.values()) {
      e.lastHitAgo += dt;
      if (e.respawnTimer > 0) {
        e.respawnTimer = Math.max(0, e.respawnTimer - dt);
        if (e.respawnTimer === 0) this.spawn(e.id);
      }
    }

    // Copy the list: a knockout can replace entries while we iterate.
    for (const f of [...this.fighters]) {
      const target = this.getNearestOpponent(f);
      let cmd = cmds.get(f.id) ?? neutralCommand(f.aimAngle);
      if (f.isBot) {
        cmd =
          target === this.nowhere
            ? neutralCommand(f.aimAngle)
            : computeAiCommand(f, target, this.brawl.difficulty, this.arena.platforms, dt);
      }
      if (frozen) cmd = neutralCommand(cmd.aimAngle);
      this.control(f, target, cmd);
    }

    for (const f of this.fighters) {
      this.mark(f.x, f.y - 40, f.id);
      this.stepSeanWhirlwind(f, dt);
    }
    this.stepCaptureZone(dt);
    this.stepPickups(dt);
    this.stepProjectiles(dt);
    this.stepProps(dt);

    for (const f of this.fighters) {
      let h = this.history.get(f.id);
      if (!h) this.history.set(f.id, (h = []));
      h.push({ x: f.x, y: f.y });
      if (h.length > HISTORY_TICKS) h.shift();
    }

    if (this.timeLeft <= 0) {
      this.over = true;
      this.emit({ type: 'round_horn', victory: true });
    }
  }

  private control(f: FighterState, target: FighterState, cmd: FighterCommandInput) {
    // Attacking gives up spawn protection.
    if (f.invulnTimer > 0 && (cmd.attackHeld || cmd.attackJustPressed || cmd.skills[0] || cmd.skills[1])) {
      f.invulnTimer = 0;
    }
    this.applyFighterCommand(f, target, cmd, TICK_DT);
  }

  /** Client side: advance our own fighter by one tick without touching anyone else. */
  public predict(f: FighterState, cmd: FighterCommandInput) {
    // Skills depend on other players, so only the server decides them.
    this.control(f, this.nowhere, { ...cmd, skills: [false, false], skillEHeld: false });
  }

  protected override stepCaptureZone(dt: number) {
    const cz = this.arena.captureZone;
    const inZone = this.fighters.filter(
      (f) => !f.ko && f.x >= cz.x && f.x <= cz.x + cz.w && f.y >= cz.y && f.y <= cz.y + cz.h + 15,
    );
    if (inZone.length === 1 && inZone[0].id !== this.captureOwner) {
      const f = inZone[0];
      if (this.captureBy !== f.id) {
        this.captureBy = f.id;
        this.captureProgress = 0;
      }
      this.captureProgress = Math.min(100, this.captureProgress + 34 * dt);
      if (this.captureProgress >= 100) {
        this.captureOwner = f.id;
        this.captureBy = null;
        this.mark(cz.x + cz.w * 0.5, cz.y, f.id);
        this.emit({ type: 'pickup' });
        this.emit({
          type: 'callout',
          x: cz.x + cz.w * 0.5,
          y: cz.y - 14,
          text: '중앙 다리 점령! 보호막·쿨타임 보너스',
          color: '#fbbf24',
          scale: 1.05,
        });
      }
    } else if (inZone.length === 0 && this.captureProgress > 0 && this.captureBy) {
      this.captureProgress = Math.max(0, this.captureProgress - 20 * dt);
    }
    const owner = this.fighters.find((f) => f.id === this.captureOwner);
    if (owner?.ko) this.captureOwner = null;
    else if (owner) owner.shield = Math.min(owner.maxShield, owner.shield + 4.5 * dt);
  }

  /** Desks and cola drums come back so a long match keeps its toys. */
  private stepProps(dt: number) {
    for (const c of this.crates) {
      if (!c.destroyed) continue;
      const t = (this.propTimers.get(c.id) ?? PROP_RESPAWN_SEC) - dt;
      this.propTimers.set(c.id, t);
      if (t <= 0) {
        c.destroyed = false;
        c.hp = c.maxHp;
        this.propTimers.delete(c.id);
      }
    }
    for (const b of this.barrels) {
      if (!b.exploded) continue;
      const t = (this.propTimers.get(b.id) ?? PROP_RESPAWN_SEC) - dt;
      this.propTimers.set(b.id, t);
      if (t <= 0) {
        b.exploded = false;
        b.hp = b.maxHp;
        this.propTimers.delete(b.id);
      }
    }
  }

  public ranking(): BrawlRank[] {
    const list = [...this.entries.values()].sort(
      (a, b) => b.kos - a.kos || a.deaths - b.deaths || b.damage - a.damage,
    );
    return list.map((e, i) => ({
      id: e.id,
      rank: i + 1,
      cls: e.cls,
      kos: e.kos,
      deaths: e.deaths,
      damage: Math.round(e.damage),
      bestStreak: e.bestStreak,
    }));
  }

  public drainKos(): KoRecord[] {
    const out = this.koLog;
    this.koLog = [];
    return out;
  }
}

export function classLabel(cls: FighterClass): string {
  return CLASS_SPECS[cls].nameKo;
}
