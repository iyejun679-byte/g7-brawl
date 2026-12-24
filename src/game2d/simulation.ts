import {
  ARENAS,
  CLASS_SPECS,
  FIGHTER_RADIUS,
  GRAVITY,
  GROUND_Y,
  LAPTOP_LABEL_KO,
  TACTICAL_PERKS,
  WORLD_W,
  checkMatchWinner,
  computeAiCommand,
  computeEffectiveAttackCooldown,
  computeEffectiveMeleeDamage,
  computeEffectiveMoveSpeed,
  computeIncomingDamage,
  createFighter,
  getFighterHeight,
  pickNextLaptopKind,
  pickNextMimicSkill,
  resolveMeleeHitbox,
  resolvePlatformLanding,
  resolveProjectileHit,
} from './rules.ts';
import type {
  ArenaSpec,
  CoverCrate,
  DuelHudSnapshot,
  ExplosiveBarrel,
  FighterClass,
  FighterCommandInput,
  FighterId,
  FighterState,
  GamePhase,
  InjuryZone,
  MatchConfig,
  MatchStats,
  MimicSkillId,
  PickupItem,
  Projectile,
  SimEvent,
  SkillSlot,
  SupplyKind,
  TacticalPerk,
} from './types.ts';

const PROJECTILE_POOL_SIZE = 32;

const ROUND_MISSIONS = ['', '', ''];

export class DuelSimulation {
  public phase: GamePhase = 'title';
  public config: MatchConfig;

  /** Everyone in the match. Offline modes hold 2-3 fighters, online up to 11. */
  public fighters: FighterState[] = [];
  public get p1(): FighterState {
    return this.fighters[0];
  }
  public set p1(f: FighterState) {
    this.fighters[0] = f;
  }
  public get p2(): FighterState {
    return this.fighters[1];
  }
  public set p2(f: FighterState) {
    this.fighters[1] = f;
  }
  public get p3(): FighterState | null {
    return this.fighters[2] ?? null;
  }
  public set p3(f: FighterState | null) {
    if (f) this.fighters[2] = f;
    else this.fighters.length = Math.min(this.fighters.length, 2);
  }
  public crates: CoverCrate[] = [];
  public barrels: ExplosiveBarrel[] = [];
  public pickups: PickupItem[] = [];
  public projectiles: Projectile[] = [];

  public captureOwner: FighterId | null = null;
  public captureProgress = 0;

  public roundNumber = 1;
  public p1Wins = 0;
  public p2Wins = 0;
  public p3Wins = 0;
  public p1Streak = 0;
  public p1Perks: TacticalPerk['id'][] = [];
  public p2Perks: TacticalPerk['id'][] = [];
  public p3Perks: TacticalPerk['id'][] = [];
  public draftOptions: TacticalPerk[] = [];
  public roundBannerText: string | null = null;
  public roundGraceTimer = 0;
  public roundOverTimer = 0;
  public winnerId: FighterId | null = null;

  public hitstopTimer = 0;
  public trauma = 0;
  protected airdropTimer = 11.5;
  protected seanSpinTickTimer: Record<FighterId, number> = {};

  public stats: MatchStats = {
    p1Attacks: 0,
    p1Hits: 0,
    p1Damage: 0,
    p1SkillsUsed: 0,
    p1Captures: 0,
    p2Damage: 0,
    elapsedSec: 0,
  };

  public events: SimEvent[] = [];

  constructor(config: MatchConfig, initialPhase: GamePhase = 'title') {
    this.config = { ...config };
    for (let i = 0; i < PROJECTILE_POOL_SIZE; i++) {
      this.projectiles.push({
        active: false,
        ownerId: 'p1',
        kind: 'laptop',
        x: 0,
        y: 0,
        prevX: 0,
        prevY: 0,
        vx: 0,
        vy: 0,
        rotation: 0,
        damage: 0,
        knockback: 0,
        bouncesLeft: 0,
        life: 0,
      });
    }
    this.resetMatch(config, initialPhase);
  }

  public drainEvents(): SimEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Position and author stamped on every event emitted until the next call to `mark`. */
  protected ctxX = 0;
  protected ctxY = 0;
  protected ctxBy: FighterId | undefined = undefined;

  protected mark(x: number, y: number, by?: FighterId) {
    this.ctxX = x;
    this.ctxY = y;
    this.ctxBy = by;
  }

  protected emit(ev: SimEvent) {
    ev.at = { x: this.ctxX, y: this.ctxY };
    ev.by = this.ctxBy;
    this.events.push(ev);
  }

  protected get arena(): ArenaSpec {
    return ARENAS[this.config.arenaId];
  }

  protected get worldW(): number {
    return this.arena.width ?? WORLD_W;
  }

  /** Called once whenever a fighter is knocked out. `attacker` is null for accidents. */
  protected onKo(_attacker: FighterState | null, _target: FighterState) {}

  protected onDamage(_attacker: FighterState, _target: FighterState, _amount: number) {}

  /** A held fighter must never hold someone else, or two grabbers freeze each other forever. */
  protected releaseGrabsAround(target: FighterState) {
    if (target.mjGrabTimer > 0) {
      const victim = this.fighters.find((o) => o.id === target.mjGrabTargetId);
      if (victim && victim.mjGrabbedById === target.id) victim.mjGrabbedById = null;
      target.mjGrabTimer = 0;
      target.mjGrabTargetId = null;
    }
    if (target.mjGrabbedById) {
      const holder = this.fighters.find((o) => o.id === target.mjGrabbedById);
      if (holder) {
        holder.mjGrabTimer = 0;
        holder.mjGrabTargetId = null;
      }
      target.mjGrabbedById = null;
    }
  }

  /** Who MJ's leap homes in on: the nearest downed fighter in reach, else the nearest enemy in reach. */
  protected stompTargetX(f: FighterState, enemy: FighterState): number {
    let best: FighterState | null = null;
    for (const o of this.fighters) {
      if (o.id === f.id || o.ko || o.knockedDownTimer <= 0) continue;
      if (Math.abs(o.x - f.x) > 320) continue;
      if (!best || Math.abs(o.x - f.x) < Math.abs(best.x - f.x)) best = o;
    }
    if (best) return best.x;
    return !enemy.ko && Math.abs(enemy.x - f.x) <= 320 ? enemy.x : f.x;
  }

  public resetMatch(config: MatchConfig, nextPhase: GamePhase) {
    this.config = { ...config };
    this.p1Wins = 0;
    this.p2Wins = 0;
    this.p3Wins = 0;
    this.p1Streak = 0;
    this.p1Perks = [];
    this.p2Perks = [];
    this.p3Perks = [];
    this.draftOptions = [];
    this.roundNumber = 1;
    this.winnerId = null;
    this.stats = {
      p1Attacks: 0,
      p1Hits: 0,
      p1Damage: 0,
      p1SkillsUsed: 0,
      p1Captures: 0,
      p2Damage: 0,
      elapsedSec: 0,
    };
    this.setupRound();
    this.phase = nextPhase;
  }

  protected getAllFighters(): FighterState[] {
    return this.fighters;
  }

  protected getNearestOpponent(f: FighterState): FighterState {
    const others = this.getAllFighters().filter((o) => o.id !== f.id && !o.ko);
    if (others.length === 0) {
      return f.id === 'p1' ? this.p2 : this.p1;
    }
    let best = others[0];
    let bestDist = Math.hypot(best.x - f.x, best.y - f.y);
    for (let i = 1; i < others.length; i++) {
      const d = Math.hypot(others[i].x - f.x, others[i].y - f.y);
      if (d < bestDist) {
        bestDist = d;
        best = others[i];
      }
    }
    return best;
  }

  public setupRound() {
    const arena = this.arena;
    const isP2Bot = this.config.mode === 'ai' || this.config.mode === 'ffa3';
    this.p1 = createFighter(
      'p1',
      this.config.p1Class,
      false,
      arena.p1Spawn.x,
      arena.p1Spawn.y,
      this.config.p2Class,
    );
    this.p2 = createFighter(
      'p2',
      this.config.p2Class,
      isP2Bot,
      arena.p2Spawn.x,
      arena.p2Spawn.y,
      this.config.p1Class,
    );
    this.applyPerksToFighter(this.p1, this.p1Perks);
    this.applyPerksToFighter(this.p2, this.p2Perks);

    if (this.config.mode === 'ffa3') {
      this.p3 = createFighter(
        'p3',
        this.config.p3Class,
        true,
        arena.p3Spawn.x,
        arena.p3Spawn.y,
        this.config.p1Class,
      );
      this.p3.facing = -1;
      this.p3.aimAngle = Math.PI;
      this.applyPerksToFighter(this.p3, this.p3Perks);
    } else {
      this.p3 = null;
    }

    this.crates = arena.crates.map((c) => ({ ...c, destroyed: false }));
    this.barrels = arena.barrels.map((b) => ({ ...b, exploded: false }));
    this.pickups = arena.pickupSpots.map((p, idx) => ({
      id: `pk_${idx}`,
      x: p.x,
      y: p.y,
      kind: p.kind,
      active: true,
      respawnTimer: 0,
    }));

    for (const pr of this.projectiles) pr.active = false;
    this.captureOwner = null;
    this.captureProgress = 0;
    this.airdropTimer = 11.5;
    this.seanSpinTickTimer = {};
    this.roundOverTimer = 0;
    this.roundGraceTimer = 0.85;
    this.roundBannerText = `ROUND ${this.roundNumber}`;
  }

  protected countPerk(list: TacticalPerk['id'][], id: TacticalPerk['id']): number {
    return list.filter((p) => p === id).length;
  }

  protected applyPerksToFighter(f: FighterState, perks: TacticalPerk['id'][]) {
    const cushions = this.countPerk(perks, 'extra_cushion');
    const drinks = this.countPerk(perks, 'energy_drink');
    const heavy = this.countPerk(perks, 'heavy_swing');
    const shoes = this.countPerk(perks, 'gym_shoes');
    if (cushions > 0) {
      f.maxHp += cushions * 20;
      f.hp = f.maxHp;
      f.trailHp = f.maxHp;
      f.shield = Math.min(f.maxShield, cushions * 25);
    }
    f.cooldownMult = Math.max(0.48, Math.pow(0.78, drinks));
    f.damageMult = 1 + heavy * 0.15;
    f.speedMult = 1 + shoes * 0.14;
  }

  public selectDraftPerk(perkId: TacticalPerk['id'], role: FighterId = 'p1') {
    if (this.phase !== 'round_draft') return;
    if (role === 'p1') {
      this.p1Perks.push(perkId);
      const aiPick = TACTICAL_PERKS[Math.floor(Math.random() * TACTICAL_PERKS.length)];
      this.p2Perks.push(aiPick.id);
      if (this.config.mode === 'ffa3') {
        const ai3Pick = TACTICAL_PERKS[Math.floor(Math.random() * TACTICAL_PERKS.length)];
        this.p3Perks.push(ai3Pick.id);
      }
    } else if (role === 'p2') {
      this.p2Perks.push(perkId);
      const p1Pick = TACTICAL_PERKS[Math.floor(Math.random() * TACTICAL_PERKS.length)];
      this.p1Perks.push(p1Pick.id);
    } else {
      this.p3Perks.push(perkId);
    }
    this.roundNumber++;
    this.setupRound();
    this.phase = 'playing';
  }

  public switchFighterClass(role: FighterId, cls: FighterClass) {
    // Character switching is disabled once a match is underway
    if (this.phase !== 'title') return;
    const fighter = role === 'p1' ? this.p1 : this.p2;
    const opponent = role === 'p1' ? this.p2 : this.p1;
    if (fighter.ko || fighter.cls === cls) return;

    const spec = CLASS_SPECS[cls];
    const perks = role === 'p1' ? this.p1Perks : this.p2Perks;
    const hpRatio = fighter.hp / Math.max(1, fighter.maxHp);
    fighter.cls = cls;
    fighter.maxHp = spec.maxHp + this.countPerk(perks, 'extra_cushion') * 20;
    fighter.hp = Math.max(1, Math.round(fighter.maxHp * hpRatio));
    fighter.trailHp = fighter.hp;
    fighter.charging = false;
    fighter.chargeRatio = 0;
    fighter.junECharging = false;
    fighter.junEChargeRatio = 0;
    fighter.seanSpinTimer = 0;
    fighter.seanLaptopHp = fighter.seanLaptopMaxHp;
    fighter.seanLaptopReloadTimer = 0;
    fighter.andyFrenzyTimer = 0;
    fighter.junQuadTimer = 0;
    fighter.mjStompPhase = 'none';
    fighter.ianMimicVisualTimer = 0;
    fighter.ianMimicVisualSkill = null;
    fighter.ianPunchPhase = 'none';
    fighter.ianPunchTimer = 0;
    fighter.skillCooldowns = [0, 0];
    fighter.skillDurations = [0, 0];

    if (cls === 'ian') {
      const m = pickNextMimicSkill(undefined, opponent.cls);
      fighter.ianAiSkillId = m.id;
      fighter.ianAiMimicLabel = m.nameKo;
    }
    // If the opponent is Ian, keep Ian's Q mimic synchronized to our new class!
    if (opponent.cls === 'ian' && cls !== 'ian') {
      const m = pickNextMimicSkill(undefined, cls);
      opponent.ianAiSkillId = m.id;
      opponent.ianAiMimicLabel = m.nameKo;
    }

    if (role === 'p1') this.config.p1Class = cls;
    else this.config.p2Class = cls;

    this.emit({ type: 'pickup' });
    this.emit({
      type: 'callout',
      x: fighter.x,
      y: fighter.y - 118,
      text: `${spec.nameKo} 출격!`,
      color: spec.accentColor,
      scale: 1.0,
    });
  }

  public triggerSkill(role: FighterId, slot: SkillSlot) {
    if (this.phase !== 'playing') return;
    const f = role === 'p1' ? this.p1 : role === 'p3' && this.p3 ? this.p3 : this.p2;
    const enemy = this.getNearestOpponent(f);
    if (f.ko) return;
    this.activateSkill(f, enemy, slot);
  }

  public step(dt: number, p1Input?: FighterCommandInput, p2Input?: FighterCommandInput) {
    if (this.phase === 'paused' || this.phase === 'round_draft' || this.phase === 'gameover') {
      return;
    }

    this.trauma = Math.max(0, this.trauma - dt * 2.8);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    const arena = this.arena;

    if (this.phase === 'playing') {
      this.stats.elapsedSec += dt;
      if (this.roundBannerText && this.roundGraceTimer <= 0 && this.roundOverTimer <= 0) {
        this.roundBannerText = null;
      }
    }

    if (this.phase === 'title') {
      this.p1.isBot = true;
      this.p2.isBot = true;
      if (this.p3) this.p3.isBot = true;

      const t1 = this.getNearestOpponent(this.p1);
      const t2 = this.getNearestOpponent(this.p2);
      const c1 = computeAiCommand(this.p1, t1, 'normal', arena.platforms, dt);
      const c2 = computeAiCommand(this.p2, t2, 'normal', arena.platforms, dt);
      this.applyFighterCommand(this.p1, t1, c1, dt);
      this.applyFighterCommand(this.p2, t2, c2, dt);

      if (this.p3) {
        const t3 = this.getNearestOpponent(this.p3);
        const c3 = computeAiCommand(this.p3, t3, 'normal', arena.platforms, dt);
        this.applyFighterCommand(this.p3, t3, c3, dt);
        if (this.p3.ko && this.p3.koTimer <= 0) {
          this.p3 = createFighter('p3', this.p3.cls, true, arena.p3Spawn.x, arena.p3Spawn.y, this.p1.cls);
        }
      }
      if (this.p1.ko && this.p1.koTimer <= 0) {
        this.p1 = createFighter('p1', this.p1.cls, true, arena.p1Spawn.x, arena.p1Spawn.y, this.p2.cls);
      }
      if (this.p2.ko && this.p2.koTimer <= 0) {
        this.p2 = createFighter('p2', this.p2.cls, true, arena.p2Spawn.x, arena.p2Spawn.y, this.p1.cls);
      }
    } else {
      this.p1.isBot = false;
      this.p2.isBot = this.config.mode === 'ai' || this.config.mode === 'ffa3';
      if (this.p3) this.p3.isBot = true;
      this.roundGraceTimer = Math.max(0, this.roundGraceTimer - dt);

      const emptyCmd: FighterCommandInput = {
        moveDir: 0,
        jump: false,
        crouch: false,
        roll: false,
        aimAngle: 0,
        attackHeld: false,
        attackJustPressed: false,
        skills: [false, false],
        skillEHeld: false,
      };
      const c1 = p1Input ?? emptyCmd;
      const t1 = this.getNearestOpponent(this.p1);
      const t2 = this.getNearestOpponent(this.p2);
      let c2 =
        this.p2.isBot
          ? computeAiCommand(this.p2, t2, this.config.difficulty, arena.platforms, dt)
          : p2Input ?? { ...emptyCmd, aimAngle: Math.PI };

      if (this.p2.isBot && this.roundGraceTimer > 0) {
        c2 = { ...c2, attackHeld: false, attackJustPressed: false, skills: [false, false], skillEHeld: false };
      }

      this.applyFighterCommand(this.p1, t1, c1, dt);
      this.applyFighterCommand(this.p2, t2, c2, dt);

      if (this.p3) {
        const t3 = this.getNearestOpponent(this.p3);
        let c3 = computeAiCommand(this.p3, t3, this.config.difficulty, arena.platforms, dt);
        if (this.roundGraceTimer > 0) {
          c3 = { ...c3, attackHeld: false, attackJustPressed: false, skills: [false, false], skillEHeld: false };
        }
        this.applyFighterCommand(this.p3, t3, c3, dt);
      }
    }

    for (const f of this.getAllFighters()) {
      this.mark(f.x, f.y - 40, f.id);
      this.stepSeanWhirlwind(f, dt);
    }
    this.stepCaptureZone(dt);
    this.stepPickups(dt);
    this.stepProjectiles(dt);

    const aliveFighters = this.getAllFighters().filter((f) => !f.ko);
    if (this.phase === 'playing' && aliveFighters.length <= 1) {
      if (this.roundOverTimer === 0) {
        const roundWinner: FighterId = aliveFighters[0]?.id ?? 'p1';
        if (roundWinner === 'p1') {
          this.p1Wins++;
          this.p1Streak++;
        } else if (roundWinner === 'p2') {
          this.p2Wins++;
          this.p1Streak = 0;
        } else {
          this.p3Wins++;
          this.p1Streak = 0;
        }
        this.roundOverTimer = 1.65;
        this.roundBannerText =
          roundWinner === 'p1'
            ? this.p1Streak >= 2
              ? `ROUND ${this.roundNumber} 승리 (${this.p1Streak}연승!)`
              : `ROUND ${this.roundNumber} 승리`
            : this.config.mode === 'ffa3'
              ? `ROUND ${this.roundNumber} ${roundWinner === 'p2' ? 'AI 2' : 'AI 3'} 승리`
              : `ROUND ${this.roundNumber} 패배`;
        this.emit({ type: 'round_horn', victory: roundWinner === 'p1' });
      } else {
        this.roundOverTimer -= dt;
        if (this.roundOverTimer <= 0) {
          const matchWinner = checkMatchWinner(
            this.p1Wins,
            this.p2Wins,
            this.config.roundsToWin,
            this.p3Wins,
          );
          if (matchWinner) {
            this.winnerId = matchWinner;
            this.phase = 'gameover';
          } else {
            const shuffled = [...TACTICAL_PERKS].sort(() => Math.random() - 0.5);
            this.draftOptions = shuffled.slice(0, 3);
            this.phase = 'round_draft';
          }
        }
      }
    }
  }

  protected emitLaptopShatter(x: number, y: number) {
    this.emit({ type: 'laptop_shatter', x, y });
    this.emit({ type: 'skill_sound', kind: 'laptop_break' });
    this.emit({ type: 'keycaps', x, y, count: 14 });
    this.emit({ type: 'sparks', x, y, color: '#38bdf8', count: 12 });
    this.emit({
      type: 'particle',
      particle: {
        x,
        y,
        vx: 0,
        vy: 0,
        size: 62,
        color: '#38bdf8',
        alpha: 0.85,
        maxLife: 0.28,
        gravity: 0,
        bounce: false,
        spin: 0,
        kind: 'ring',
      },
    });
  }

  protected damageSeanLaptop(f: FighterState, amount = 1) {
    if (f.cls !== 'sean' || f.seanLaptopReloadTimer > 0) return;
    f.seanLaptopHp = Math.max(0, f.seanLaptopHp - amount);
    if (f.seanLaptopHp <= 0) {
      f.seanSpinTimer = 0;
      f.seanLaptopReloadTimer = 1.4;
      f.seanLaptopReloadMax = 1.4;
      this.emitLaptopShatter(f.x + f.facing * 20, f.y - 46);
      this.emit({
        type: 'callout',
        x: f.x,
        y: f.y - 126,
        text: '완파!! 중고장터에서 새 노트북 꺼내는 중...',
        color: '#f87171',
        scale: 1.05,
      });
    }
  }

  protected activateSkill(f: FighterState, enemy: FighterState, slot: SkillSlot, chargePower = 0) {
    if (f.ko || f.stunTimer > 0 || f.chokeLockTimer > 0 || f.knockedDownTimer > 0) return;

    // Jun Q (or Ian mimicking Jun Q) toggles Quadruped cleanly if already active
    if (slot === 0 && f.junQuadTimer > 0) {
      f.junQuadTimer = 0;
      f.skillDurations[0] = 0;
      this.emit({ type: 'callout', x: f.x, y: f.y - 110, text: '4족 보행 해제', color: '#a855f7', scale: 0.9 });
      return;
    }

    // Sean cannot use laptop skills while pulling out a new laptop
    if (f.cls === 'sean' && f.seanLaptopReloadTimer > 0) {
      this.emit({
        type: 'callout',
        x: f.x,
        y: f.y - 114,
        text: `노트북 꺼내는 중 (${f.seanLaptopReloadTimer.toFixed(1)}s)`,
        color: '#94a3b8',
        scale: 0.88,
      });
      return;
    }

    // Jun E uses 3 golf ball ammo stock
    if (f.cls === 'jun' && slot === 1) {
      if (f.junBalls <= 0) {
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 114,
          text: `골프공 보충 중 (${(4.2 - f.junBallRechargeTimer).toFixed(1)}s)`,
          color: '#fbbf24',
          scale: 0.9,
        });
        return;
      }
      if (f.skillCooldowns[1] > 0) return;
      f.junBalls = Math.max(0, f.junBalls - 1);
      f.skillCooldowns[1] = 0.4;
      f.skillDurations[1] = 0.3;
      if (f.id === 'p1' && this.phase === 'playing') this.stats.p1SkillsUsed++;
      this.executeFriendSkillById(f, enemy, 'jun_e', 1, f.cooldownMult, chargePower);
      return;
    }

    if (f.skillCooldowns[slot] > 0) return;

    const spec = CLASS_SPECS[f.cls];
    const skill = spec.skills[slot];
    const cdRate = f.cooldownMult;
    f.skillCooldowns[slot] = skill.cooldown * cdRate;
    f.skillDurations[slot] = skill.duration;

    if (f.id === 'p1' && this.phase === 'playing') {
      this.stats.p1SkillsUsed++;
    }

    this.emit({
      type: 'particle',
      particle: {
        x: f.x,
        y: f.y - 40,
        vx: 0,
        vy: 0,
        size: 46,
        color: skill.color,
        alpha: 0.75,
        maxLife: 0.34,
        gravity: 0,
        bounce: false,
        spin: 0,
        kind: 'ring',
      },
    });

    if (f.cls === 'sean') {
      this.executeFriendSkillById(f, enemy, slot === 0 ? 'sean_q' : 'sean_e', slot, cdRate, 0);
    } else if (f.cls === 'andy') {
      this.executeFriendSkillById(f, enemy, slot === 0 ? 'andy_q' : 'andy_e', slot, cdRate, 0);
    } else if (f.cls === 'mj') {
      this.executeFriendSkillById(f, enemy, slot === 0 ? 'mj_q' : 'mj_e', slot, cdRate, 0);
    } else if (f.cls === 'jun') {
      this.executeFriendSkillById(f, enemy, 'jun_q', 0, cdRate, 0);
    } else {
      // Ian!
      if (slot === 0) {
        // Ian Q: Strictly copies the active opponent's skill & exact motion!
        if (enemy.cls !== 'ian' && !f.ianAiSkillId.startsWith(`${enemy.cls}_`)) {
          const synced = pickNextMimicSkill(undefined, enemy.cls);
          f.ianAiSkillId = synced.id;
          f.ianAiMimicLabel = synced.nameKo;
        }
        const copiedId = f.ianAiSkillId;
        f.ianMimicVisualSkill = copiedId;
        f.ianMimicVisualTimer = 0.55;
        this.emit({ type: 'skill_sound', kind: 'ai_mimic' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 134,
          text: `상대 스킬 복제: ${f.ianAiMimicLabel}!`,
          color: '#60a5fa',
          scale: 1.05,
        });
        this.executeFriendSkillById(f, enemy, copiedId, 0, cdRate, 0.5);
        const nextMimic = pickNextMimicSkill(copiedId, enemy.cls);
        f.ianAiSkillId = nextMimic.id;
        f.ianAiMimicLabel = nextMimic.nameKo;
      } else {
        // Ian E: 죽빵! (Real coiled windup -> explosive haymaker cross!)
        f.ianPunchPhase = 'windup';
        f.ianPunchTimer = 0.28;
        f.ianPunchHitDone = false;
        f.skillDurations[slot] = 0.5;
        f.charging = false;
        f.chargeRatio = 0;
        f.vx *= 0.25;
        this.emit({ type: 'skill_sound', kind: 'jukppang_windup' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 118,
          text: '각 잡는 중...!',
          color: '#fbbf24',
          scale: 1.0,
        });
      }
    }
  }

  protected triggerCounterParry(_defender: FighterState, _attacker: FighterState): boolean {
    return false;
  }

  protected executeFriendSkillById(
    f: FighterState,
    enemy: FighterState,
    skillId: MimicSkillId,
    slot: SkillSlot,
    cdRate: number,
    chargePower = 0,
  ) {
    switch (skillId) {
      case 'sean_q': {
        f.seanSpinTimer = 2.2;
        f.skillDurations[slot] = 2.2;
        this.seanSpinTickTimer[f.id] = 0;
        this.emit({ type: 'skill_sound', kind: 'spin' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 116,
          text: '노트북 빙빙 돌리기!!',
          color: '#38bdf8',
          scale: 1.05,
        });
        break;
      }
      case 'sean_e': {
        f.skillDurations[slot] = 0;
        const muzzleY = f.y - 48;
        this.spawnProjectile({
          ownerId: f.id,
          kind: 'laptop',
          laptopKind: f.seanLaptopKind,
          x: f.x + f.facing * 20,
          y: muzzleY,
          vx: Math.cos(f.aimAngle) * 880,
          vy: Math.sin(f.aimAngle) * 880 - 110,
          damage: Math.round(19 * f.damageMult),
          knockback: 230,
          bouncesLeft: 0,
          life: 1.8,
        });
        this.emit({ type: 'skill_sound', kind: 'throw' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 116,
          text: `${LAPTOP_LABEL_KO[f.seanLaptopKind]} 투척!`,
          color: '#60a5fa',
          scale: 1.0,
        });
        if (f.cls === 'sean') {
          // Throwing laptop does NOT wear down durability — Sean immediately pulls out a brand-new different model!
          f.seanSpinTimer = 0;
          f.seanLaptopReloadTimer = 0.95;
          f.seanLaptopReloadMax = 0.95;
        }
        break;
      }
      case 'andy_q': {
        f.skillDurations[slot] = 0;
        f.andyLaceHasHit = false;
        if (resolveMeleeHitbox(f, enemy, 26)) {
          // Enemy already in range — yank straight down without needing a dash!
          f.andyLacePhase = 'yank';
          f.andyLaceTimer = 0.28;
          f.andyLaceHasHit = true;
          const dmg = Math.round(12 * f.damageMult);
          this.applyDamageToFighter(f, enemy, dmg, f.facing * 145, false, 'legs');
          enemy.lacesTiedTimer = 3.6;
          this.emit({ type: 'skill_sound', kind: 'laces' });
          this.emit({
            type: 'callout',
            x: enemy.x,
            y: enemy.y - 122,
            text: '으악! 신발끈 묶였다!',
            color: '#22c55e',
            scale: 1.12,
          });
        } else {
          // Enemy out of reach — lunge forward toward facing direction and grab on arrival!
          f.andyLacePhase = 'dash';
          f.andyLaceTimer = 0.25;
          f.vx = f.facing * 720;
          this.emit({ type: 'roll_jump', isRoll: true });
          this.emit({ type: 'dust', x: f.x, y: f.y, count: 6 });
          this.emit({
            type: 'callout',
            x: f.x,
            y: f.y - 110,
            text: '신발끈 노리고 돌진!!',
            color: '#22c55e',
            scale: 0.98,
          });
        }
        break;
      }
      case 'andy_e': {
        f.andyFrenzyTimer = 4.0;
        f.skillDurations[slot] = 4.0;
        this.emit({ type: 'skill_sound', kind: 'frenzy' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 118,
          text: '으아악!! 개지랄 폭주!!',
          color: '#84cc16',
          scale: 1.12,
        });
        break;
      }
      case 'mj_q': {
        f.skillDurations[slot] = 0;
        // Phase 1: Visible low leg-sweep trip kick before jumping up!
        f.mjStompPhase = 'trip';
        f.mjStompTimer = 0.18;
        f.mjStompTargetX = enemy.x;
        f.vx = f.facing * 320;
        this.emit({ type: 'melee_swing', cls: 'mj', power: 0.5 });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 122,
          text: '다리 걸기!!',
          color: '#d97706',
          scale: 1.0,
        });
        break;
      }
      case 'mj_e': {
        f.skillDurations[slot] = 0;
        f.swingAnimTimer = 0.34;
        f.swingMaxTime = 0.34;
        if (resolveMeleeHitbox(f, enemy, 30)) {
          // Visible grab-wrist/ankle hold -> swing overhead -> launch!
          const throwDir = Math.cos(f.aimAngle) >= 0 ? 1 : -1;
          this.releaseGrabsAround(enemy);
          f.mjGrabTimer = 0.34;
          f.mjGrabTargetId = enemy.id;
          f.mjGrabDir = throwDir;
          enemy.mjGrabbedById = f.id;
          enemy.stunTimer = 0.45;
          enemy.vx = 0;
          enemy.vy = 0;
          this.emit({ type: 'skill_sound', kind: 'grab' });
          this.emit({
            type: 'callout',
            x: f.x,
            y: f.y - 128,
            text: '손목·발목 낚아채기!!',
            color: '#d97706',
            scale: 1.08,
          });
        } else {
          f.skillCooldowns[slot] = 3.8 * cdRate;
          this.emit({ type: 'melee_swing', cls: 'mj', power: 0 });
          this.emit({
            type: 'callout',
            x: f.x,
            y: f.y - 125,
            text: '잡기 빗나감!',
            color: '#94a3b8',
            scale: 0.9,
          });
        }
        break;
      }
      case 'jun_q': {
        f.junQuadTimer = 6.5;
        f.skillDurations[slot] = 6.5;
        f.charging = false;
        f.chargeRatio = 0;
        f.junECharging = false;
        f.junEChargeRatio = 0;
        this.emit({ type: 'skill_sound', kind: 'quad' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 98,
          text: '4족 보행 돌입! (공격 시 해제)',
          color: '#a855f7',
          scale: 1.05,
        });
        break;
      }
      case 'jun_e': {
        f.skillDurations[slot] = 0;
        if (f.junQuadTimer > 0) {
          f.junQuadTimer = 0;
        }
        f.swingAnimTimer = 0.28;
        f.swingMaxTime = 0.28;
        const speed = 1180 + chargePower * 620;
        const dmg = Math.round((14 + chargePower * 14) * f.damageMult);
        const kb = 180 + chargePower * 180;
        this.spawnProjectile({
          ownerId: f.id,
          kind: 'golf_ball',
          x: f.x + f.facing * 24,
          y: f.y - 26,
          vx: Math.cos(f.aimAngle) * speed,
          vy: Math.sin(f.aimAngle) * speed - 65,
          damage: dmg,
          knockback: kb,
          bouncesLeft: chargePower > 0.65 ? 2 : 1,
          life: 1.65,
        });
        this.emit({ type: 'skill_sound', kind: 'golf_shot' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 116,
          text: chargePower >= 0.75 ? '풀파워 드라이버 샷!!' : '나이스 샷!!',
          color: '#f59e0b',
          scale: chargePower >= 0.75 ? 1.15 : 1.0,
        });
        break;
      }
    }
  }

  protected stepSeanWhirlwind(f: FighterState, dt: number) {
    if (f.ko || f.seanSpinTimer <= 0) return;
    this.seanSpinTickTimer[f.id] = (this.seanSpinTickTimer[f.id] ?? 0) - dt;
    if (this.seanSpinTickTimer[f.id] <= 0) {
      this.seanSpinTickTimer[f.id] = 0.24;
      let hitAny = false;
      for (const enemy of this.getAllFighters()) {
        if (enemy.id === f.id || enemy.ko || enemy.invulnTimer > 0) continue;
        const dist = Math.hypot(enemy.x - f.x, enemy.y - f.y);
        if (dist <= 112) {
          hitAny = true;
          const dmg = Math.round(6 * f.damageMult);
          const pushDir = Math.sign(enemy.x - f.x || f.facing);
          this.applyDamageToFighter(f, enemy, dmg, pushDir * 195, false, 'torso');
          this.emit({ type: 'keycaps', x: enemy.x, y: enemy.y - 44, count: 4 });
        }
      }
      if (hitAny && f.cls === 'sean') {
        this.damageSeanLaptop(f, 1);
      }
      for (const cr of this.crates) {
        if (!cr.destroyed && Math.hypot(cr.x + cr.w * 0.5 - f.x, cr.y + cr.h * 0.5 - f.y) <= 115) {
          this.damageCrate(cr, 14);
        }
      }
    }
  }

  protected applyFighterCommand(
    f: FighterState,
    enemy: FighterState,
    cmd: FighterCommandInput,
    dt: number,
  ) {
    const spec = CLASS_SPECS[f.cls];
    const arena = this.arena;
    this.mark(f.x, f.y - 40, f.id);

    // Tick timers & buffs
    const cdStep = dt * (this.captureOwner === f.id ? 1.25 : 1.0);
    for (let s = 0; s < 2; s++) {
      f.skillCooldowns[s] = Math.max(0, f.skillCooldowns[s] - cdStep);
      f.skillDurations[s] = Math.max(0, f.skillDurations[s] - dt);
    }
    f.seanSpinTimer = Math.max(0, f.seanSpinTimer - dt);
    if (f.seanLaptopReloadTimer > 0) {
      f.seanLaptopReloadTimer = Math.max(0, f.seanLaptopReloadTimer - dt);
      if (f.seanLaptopReloadTimer === 0) {
        f.seanLaptopKind = pickNextLaptopKind(f.seanLaptopKind);
        f.seanLaptopHp = f.seanLaptopMaxHp;
        this.emit({ type: 'skill_sound', kind: 'laptop_reload' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 118,
          text: `새 ${LAPTOP_LABEL_KO[f.seanLaptopKind]} 개봉!`,
          color: '#38bdf8',
          scale: 0.98,
        });
      }
    }
    if (f.ianReloadTimer > 0) {
      f.ianReloadTimer = Math.max(0, f.ianReloadTimer - dt);
      if (f.ianReloadTimer === 0) {
        f.ianChopsticks = f.ianChopstickMax;
        this.emit({ type: 'skill_sound', kind: 'chopstick_reload' });
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 118,
          text: '새 젓가락 20발 장전!',
          color: '#fbbf24',
          scale: 0.96,
        });
      }
    }
    if (f.cls === 'jun' && f.junBalls < f.junBallMax) {
      f.junBallRechargeTimer += dt * (this.captureOwner === f.id ? 1.25 : 1.0);
      if (f.junBallRechargeTimer >= 4.2) {
        f.junBallRechargeTimer = 0;
        f.junBalls = Math.min(f.junBallMax, f.junBalls + 1);
      }
    } else {
      f.junBallRechargeTimer = 0;
    }

    f.ianMimicVisualTimer = Math.max(0, f.ianMimicVisualTimer - dt);
    if (f.ianMimicVisualTimer === 0) f.ianMimicVisualSkill = null;
    f.andyFrenzyTimer = Math.max(0, f.andyFrenzyTimer - dt);
    if (f.andyFrenzyTimer > 0 && f.grounded && Math.random() < dt * 14) {
      this.emit({ type: 'dust', x: f.x + (Math.random() - 0.5) * 26, y: f.y, count: 1 });
    }
    f.chokeLockTimer = Math.max(0, f.chokeLockTimer - dt);
    f.junQuadTimer = Math.max(0, f.junQuadTimer - dt);
    f.knockedDownTimer = Math.max(0, f.knockedDownTimer - dt);
    f.slowedTimer = Math.max(0, f.slowedTimer - dt);
    f.lacesTiedTimer = Math.max(0, f.lacesTiedTimer - dt);
    f.concussedTimer = Math.max(0, f.concussedTimer - dt);
    f.stunTimer = Math.max(0, f.stunTimer - dt);
    f.speedBoostTimer = Math.max(0, f.speedBoostTimer - dt);
    f.invulnTimer = Math.max(0, f.invulnTimer - dt);

    f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
    f.hitTilt *= Math.pow(0.002, dt);
    f.attackCooldown = Math.max(0, f.attackCooldown - dt);
    f.swingAnimTimer = Math.max(0, f.swingAnimTimer - dt);
    f.rollCooldown = Math.max(0, f.rollCooldown - dt);
    f.dropThroughTimer = Math.max(0, f.dropThroughTimer - dt);
    f.trailHp += (f.hp - f.trailHp) * Math.min(1, dt * 4.5);
    f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 14);
    f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 14);

    if (f.ko) {
      f.koTimer = Math.max(0, f.koTimer - dt);
      const targetAngle = f.facing * -Math.PI * 0.48;
      f.koAngle += (targetAngle - f.koAngle) * Math.min(1, dt * 10);
      f.vy += GRAVITY * dt;
      const prevY = f.y;
      f.x = Math.max(36, Math.min(this.worldW - 36, f.x + f.vx * dt));
      f.vx *= Math.pow(0.08, dt);
      f.y += f.vy * dt;
      resolvePlatformLanding(f, prevY, arena.platforms);
      return;
    }

    // Held by MJ's wrist/ankle grab throw — skip independent physics while being swung!
    if (f.mjGrabbedById) {
      const grabber = this.getAllFighters().find((o) => o.id === f.mjGrabbedById);
      if (!grabber || grabber.ko || grabber.mjGrabTimer <= 0) {
        f.mjGrabbedById = null;
      } else {
        return;
      }
    }

    // MJ E: Visible wrist/ankle grab -> overhead swing arc -> launch!
    if (f.mjGrabTimer > 0 && f.mjGrabTargetId) {
      const victim = this.getAllFighters().find((o) => o.id === f.mjGrabTargetId);
      f.mjGrabTimer = Math.max(0, f.mjGrabTimer - dt);
      f.vx *= 0.85;
      if (!victim || victim.ko) {
        f.mjGrabTimer = 0;
        f.mjGrabTargetId = null;
      } else {
        const prog = 1 - f.mjGrabTimer / 0.34;
        // Swing arc from front waist -> overhead -> throwing side
        const arcAngle = -0.15 - prog * 2.15;
        victim.x = Math.max(40, Math.min(this.worldW - 40, f.x + f.mjGrabDir * Math.cos(arcAngle) * 52));
        victim.y = f.y - 42 + Math.sin(arcAngle) * 44;
        victim.facing = f.mjGrabDir;
        victim.vx = 0;
        victim.vy = 0;
        if (f.mjGrabTimer <= 0) {
          victim.mjGrabbedById = null;
          f.mjGrabTargetId = null;
          const dmg = Math.round(17 * f.damageMult);
          this.applyDamageToFighter(f, victim, dmg, 0, true, 'torso');
          victim.x = Math.max(44, Math.min(this.worldW - 44, f.x + f.mjGrabDir * 48));
          victim.y = Math.min(victim.y, f.y - 40);
          victim.vx = f.mjGrabDir * 860;
          victim.vy = -500;
          victim.grounded = false;
          victim.stunTimer = 0.58;
          this.emit({ type: 'dust', x: f.x + f.mjGrabDir * 30, y: f.y - 40, count: 6 });
          this.emit({
            type: 'callout',
            x: victim.x,
            y: victim.y - 108,
            text: '집어던지기!!',
            color: '#d97706',
            scale: 1.18,
          });
        }
      }
      return;
    }

    // Ian E: Jukppang (real windup pullback -> explosive lunging haymaker!)
    if (f.ianPunchPhase !== 'none') {
      f.ianPunchTimer -= dt;
      if (f.ianPunchPhase === 'windup') {
        f.vx *= 0.78;
        if (Math.random() < dt * 20) {
          this.emit({
            type: 'sparks',
            x: f.x - f.facing * 24,
            y: f.y - 54,
            color: '#fbbf24',
            count: 2,
          });
        }
        if (f.ianPunchTimer <= 0) {
          f.ianPunchPhase = 'punch';
          f.ianPunchTimer = 0.22;
          f.vx = f.facing * 620;
          this.emit({ type: 'melee_swing', cls: 'mj', power: 1.0 });
        }
      } else if (f.ianPunchPhase === 'punch') {
        const nextX = f.x + f.vx * dt;
        f.x = Math.max(36, Math.min(this.worldW - 36, nextX));
        f.vx *= Math.pow(0.08, dt);
        if (!f.ianPunchHitDone) {
          for (const cand of this.getAllFighters()) {
            if (cand.id === f.id || cand.ko) continue;
            if (resolveMeleeHitbox(f, cand, 36)) {
              f.ianPunchHitDone = true;
              const dmg = Math.round(26 * f.damageMult);
              this.applyDamageToFighter(f, cand, dmg, f.facing * 520, true, 'head');
              cand.stunTimer = Math.max(cand.stunTimer, 0.55);
              cand.vy = Math.min(cand.vy, -240);
              this.hitstopTimer = 0.095;
              this.trauma = Math.min(1, this.trauma + 0.65);
              this.emit({ type: 'skill_sound', kind: 'jukppang_hit' });
              this.emit({ type: 'concussion_stars', x: cand.x, y: cand.y - 72 });
              this.emit({
                type: 'callout',
                x: cand.x,
                y: cand.y - 128,
                text: '죽빵!!',
                color: '#ef4444',
                scale: 1.38,
              });
              break;
            }
          }
        }
        if (f.ianPunchTimer <= 0) {
          f.ianPunchPhase = 'none';
        }
      }
      return;
    }

    // Andy Q: conditional dash toward facing direction -> yank pants down!
    if (f.andyLacePhase !== 'none') {
      f.andyLaceTimer -= dt;
      if (f.andyLacePhase === 'dash') {
        const prevY = f.y;
        f.x = Math.max(36, Math.min(this.worldW - 36, f.x + f.vx * dt));
        f.vy += GRAVITY * dt;
        f.y += f.vy * dt;
        resolvePlatformLanding(f, prevY, arena.platforms);
        if (Math.random() < dt * 24) {
          this.emit({ type: 'dust', x: f.x - f.facing * 12, y: f.y, count: 1 });
        }
        if (!f.andyLaceHasHit) {
          const hitEnemy = this.getAllFighters().find(
            (cand) => cand.id !== f.id && !cand.ko && resolveMeleeHitbox(f, cand, 22),
          );
          if (hitEnemy) {
            f.andyLaceHasHit = true;
            f.andyLacePhase = 'yank';
            f.andyLaceTimer = 0.24;
            f.vx = 0;
            const dmg = Math.round(12 * f.damageMult);
            this.applyDamageToFighter(f, hitEnemy, dmg, f.facing * 145, false, 'legs');
            hitEnemy.lacesTiedTimer = 3.6;
            this.emit({ type: 'skill_sound', kind: 'laces' });
            this.emit({
              type: 'callout',
              x: hitEnemy.x,
              y: hitEnemy.y - 122,
              text: '으악! 신발끈 묶였다!',
              color: '#22c55e',
              scale: 1.12,
            });
          }
        }
        if (f.andyLaceTimer <= 0 && !f.andyLaceHasHit) {
          f.andyLacePhase = 'none';
          f.skillCooldowns[0] = 4.5 * f.cooldownMult;
          this.emit({ type: 'melee_swing', cls: 'andy', power: 0 });
          this.emit({
            type: 'callout',
            x: f.x,
            y: f.y - 110,
            text: '신발끈 묶기 실패!',
            color: '#94a3b8',
            scale: 0.9,
          });
        }
      } else if (f.andyLacePhase === 'yank') {
        f.vx *= 0.8;
        if (f.andyLaceTimer <= 0) f.andyLacePhase = 'none';
      }
      return;
    }

    // MJ Q: 4-phase trip leg sweep -> high leap -> diving stomp -> impact squash!
    if (f.mjStompPhase !== 'none') {
      f.mjStompTimer -= dt;
      if (f.mjStompPhase === 'trip') {
        f.x = Math.max(36, Math.min(this.worldW - 36, f.x + f.vx * dt));
        f.vx *= Math.pow(0.08, dt);
        if (f.mjStompTimer <= 0) {
          const hitEnemy = this.getAllFighters().find(
            (cand) => cand.id !== f.id && !cand.ko && resolveMeleeHitbox(f, cand, 42),
          );
          if (hitEnemy) {
            hitEnemy.knockedDownTimer = 1.2;
            hitEnemy.stunTimer = 1.2;
            hitEnemy.vx = f.facing * 95;
            hitEnemy.vy = -120;
            this.applyDamageToFighter(f, hitEnemy, Math.round(5 * f.damageMult), f.facing * 90, false, 'legs');
            f.mjStompPhase = 'rising';
            f.mjStompTimer = 0.34;
            f.mjStompTargetX = hitEnemy.x;
            f.vy = -740;
            f.grounded = false;
            this.emit({ type: 'roll_jump', isRoll: false });
            this.emit({
              type: 'callout',
              x: hitEnemy.x,
              y: hitEnemy.y - 98,
              text: '넘어뜨리기! 공중 도약!',
              color: '#d97706',
              scale: 1.05,
            });
          } else {
            f.mjStompPhase = 'none';
            f.skillCooldowns[0] = 4.5 * f.cooldownMult;
            this.emit({
              type: 'callout',
              x: f.x,
              y: f.y - 116,
              text: '발 걸기 빗나감!',
              color: '#94a3b8',
              scale: 0.9,
            });
          }
        }
      } else if (f.mjStompPhase === 'rising') {
        const targetX = this.stompTargetX(f, enemy);
        f.x += (targetX - f.x) * Math.min(1, dt * 9);
        f.y += f.vy * dt;
        f.vy += GRAVITY * 0.72 * dt;
        if (f.mjStompTimer <= 0 || f.vy >= 40) {
          f.mjStompPhase = 'diving';
          f.mjStompTimer = 0.42;
          f.vy = 1040;
          f.vx = 0;
        }
      } else if (f.mjStompPhase === 'diving') {
        const targetX = this.stompTargetX(f, enemy);
        f.x += (targetX - f.x) * Math.min(1, dt * 15);
        f.vy = 1060;
        const prevY = f.y;
        f.y += f.vy * dt;
        const landed = resolvePlatformLanding(f, prevY, arena.platforms);
        const closeToEnemy = this.fighters.some(
          (o) => o.id !== f.id && !o.ko && Math.abs(f.x - o.x) < 56 && f.y >= o.y - 26 && f.y <= o.y + 40,
        );
        if (landed || closeToEnemy || f.mjStompTimer <= 0) {
          f.mjStompPhase = 'impact';
          f.mjStompTimer = 0.14;
          f.grounded = landed || f.y >= GROUND_Y;
          if (f.grounded && !landed && f.y >= GROUND_Y) {
            f.y = GROUND_Y;
            f.vy = 0;
          }
          f.scaleX = 1.32;
          f.scaleY = 0.72;
          this.emit({ type: 'skill_sound', kind: 'stomp' });
          this.emit({
            type: 'particle',
            particle: {
              x: f.x,
              y: f.y - 12,
              vx: 0,
              vy: 0,
              size: 138,
              color: '#f59e0b',
              alpha: 0.92,
              maxLife: 0.36,
              gravity: 0,
              bounce: false,
              spin: 0,
              kind: 'ring',
            },
          });
          this.emit({ type: 'dust', x: f.x, y: f.y, count: 12 });
          this.trauma = Math.min(1, this.trauma + 0.68);
          this.hitstopTimer = 0.088;
          for (const cand of this.getAllFighters()) {
            if (cand.id === f.id || cand.ko || cand.invulnTimer > 0) continue;
            if (Math.abs(cand.x - f.x) <= 108 && Math.abs(cand.y - f.y) <= 90) {
              this.applyDamageToFighter(f, cand, Math.round(20 * f.damageMult), f.facing * 165, true, 'head');
              cand.concussedTimer = 4.5;
              cand.stunTimer = Math.max(cand.stunTimer, 0.45);
              this.emit({ type: 'concussion_stars', x: cand.x, y: cand.y - 34 });
              this.emit({
                type: 'callout',
                x: cand.x,
                y: cand.y - 108,
                text: '뇌진탕 밟기!! 속도·공속 50%↓',
                color: '#f59e0b',
                scale: 1.2,
              });
            }
          }
        }
      } else if (f.mjStompPhase === 'impact') {
        if (f.mjStompTimer <= 0) f.mjStompPhase = 'none';
      }
      return;
    }

    // Delayed windup hit landing
    if (f.windupTimer > 0) {
      f.windupTimer -= dt;
      if (f.windupTimer <= 0) {
        this.executeMeleeHitCheck(f, enemy, f.pendingSwingPower);
      }
    }

    const disabled = f.stunTimer > 0 || f.chokeLockTimer > 0 || f.knockedDownTimer > 0;
    if (!disabled) {
      // Q Skill
      if (cmd.skills[0]) {
        this.activateSkill(f, enemy, 0);
      }

      // E Skill: Jun charges Golf Ball Shot on hold, others trigger immediately!
      if (f.cls === 'jun') {
        const eHeld = Boolean(cmd.skillEHeld || cmd.skills[1]);
        if (cmd.skills[1] && (f.junBalls <= 0 || f.skillCooldowns[1] > 0)) {
          this.activateSkill(f, enemy, 1, 0);
        } else if (eHeld && f.junBalls > 0 && f.skillCooldowns[1] <= 0) {
          f.junECharging = true;
          f.junEChargeRatio = Math.min(1, f.junEChargeRatio + dt / 0.55);
          if (f.junEChargeRatio >= 1) {
            const p = f.junEChargeRatio;
            f.junECharging = false;
            f.junEChargeRatio = 0;
            this.activateSkill(f, enemy, 1, p);
          }
        } else if (f.junECharging && !eHeld) {
          const p = f.junEChargeRatio;
          f.junECharging = false;
          f.junEChargeRatio = 0;
          this.activateSkill(f, enemy, 1, p);
        }
      } else if (cmd.skills[1]) {
        this.activateSkill(f, enemy, 1);
      }

      f.aimAngle = cmd.aimAngle;
      if (Math.cos(f.aimAngle) >= 0) f.facing = 1;
      else f.facing = -1;

      if (cmd.roll && f.rollCooldown <= 0 && !f.rolling) {
        f.rolling = true;
        f.rollTimer = 0.32;
        f.rollCooldown = f.speedMult > 1 ? 1.05 : 1.35;
        f.rollDir = cmd.moveDir !== 0 ? cmd.moveDir : f.facing;
        f.crouching = true;
        f.charging = false;
        f.chargeRatio = 0;
        f.junECharging = false;
        f.junEChargeRatio = 0;
        this.emit({ type: 'roll_jump', isRoll: true });
      }

      if (f.rolling) {
        f.rollTimer -= dt;
        f.vx = f.rollDir * 560;
        if (f.rollTimer <= 0) f.rolling = false;
      } else {
        f.crouching = cmd.crouch && f.grounded;
        const speed = computeEffectiveMoveSpeed(f);
        const targetVx = cmd.moveDir * speed;
        const accel = f.grounded ? 16 : 9.5;
        f.vx += (targetVx - f.vx) * Math.min(1, dt * accel);
      }

      if (cmd.jump && cmd.crouch && f.grounded && f.y < GROUND_Y - 5) {
        f.dropThroughTimer = 0.24;
        f.grounded = false;
        f.y += 4;
        f.jumpBufferTimer = 0;
      } else if (cmd.jump) {
        f.jumpBufferTimer = 0.12;
      } else {
        f.jumpBufferTimer = Math.max(0, f.jumpBufferTimer - dt);
      }

      if (f.grounded) f.coyoteTimer = 0.11;
      else f.coyoteTimer = Math.max(0, f.coyoteTimer - dt);

      if (f.jumpBufferTimer > 0 && f.coyoteTimer > 0 && !f.rolling) {
        let jumpMult = f.junQuadTimer > 0 ? 1.22 : 1.0;
        if (f.lacesTiedTimer > 0) jumpMult *= 0.8;
        f.vy = -spec.jumpSpeed * jumpMult;
        f.grounded = false;
        f.coyoteTimer = 0;
        f.jumpBufferTimer = 0;
        f.scaleX = 0.82;
        f.scaleY = 1.2;
        this.emit({ type: 'dust', x: f.x, y: f.y, count: 5 });
        this.emit({ type: 'roll_jump', isRoll: false });
      }
    } else {
      f.vx *= Math.pow(0.18, dt);
      f.charging = false;
      f.chargeRatio = 0;
      f.junECharging = false;
      f.junEChargeRatio = 0;
    }

    const prevVy = f.vy;
    f.vy += GRAVITY * dt;
    const prevY = f.y;
    const nextX = f.x + f.vx * dt;

    // Physical wall slam rebound when knocked hard into edges!
    if ((nextX <= 38 || nextX >= this.worldW - 38) && Math.abs(f.vx) > 360) {
      f.x = nextX <= 38 ? 38 : this.worldW - 38;
      f.vx = -f.vx * 0.48;
      f.hitTilt = Math.sign(f.vx) * 0.25;
      this.trauma = Math.min(1, this.trauma + 0.24);
      this.emit({ type: 'dust', x: f.x, y: f.y - 35, count: 7 });
      this.emit({ type: 'sparks', x: f.x, y: f.y - 45, color: '#cbd5e1', count: 5 });
    } else {
      f.x = Math.max(36, Math.min(this.worldW - 36, nextX));
    }
    f.y += f.vy * dt;

    const wasGrounded = f.grounded;
    f.grounded = resolvePlatformLanding(f, prevY, arena.platforms);
    if (!wasGrounded && f.grounded) {
      f.scaleX = 1.24;
      f.scaleY = 0.76;
      if (prevVy > 460) {
        this.emit({ type: 'dust', x: f.x, y: f.y, count: 7 });
      }
    }

    if (f.grounded && Math.abs(f.vx) > 25 && !f.rolling) {
      f.walkPhase += Math.abs(f.vx) * dt * (f.junQuadTimer > 0 ? 0.08 : 0.055);
    }

    if (disabled || f.rolling || f.seanSpinTimer > 0) {
      f.prevAttackHeld = cmd.attackHeld;
      return;
    }

    // Basic Attack Handling
    if (f.junQuadTimer > 0 && (cmd.attackJustPressed || cmd.attackHeld)) {
      f.junQuadTimer = 0;
      f.skillDurations[0] = 0;
      this.emit({ type: 'callout', x: f.x, y: f.y - 108, text: '기습 스윙 전환!', color: '#a855f7', scale: 0.95 });
    }

    if (f.cls === 'sean' && f.seanLaptopReloadTimer > 0) {
      f.prevAttackHeld = cmd.attackHeld;
      return;
    }
    if (f.cls === 'ian' && f.ianReloadTimer > 0) {
      f.prevAttackHeld = cmd.attackHeld;
      return;
    }

    if (f.cls === 'jun') {
      if (cmd.attackHeld && f.attackCooldown <= 0 && f.windupTimer <= 0) {
        f.charging = true;
        // Fast 0.55s golf club full charge!
        f.chargeRatio = Math.min(1, f.chargeRatio + dt / 0.55);
      } else if (f.charging && (!cmd.attackHeld || f.chargeRatio >= 1)) {
        const power = f.chargeRatio;
        f.charging = false;
        f.chargeRatio = 0;
        this.startMeleeSwing(f, power);
      } else if (cmd.attackJustPressed && f.attackCooldown <= 0 && f.windupTimer <= 0) {
        f.charging = true;
        f.chargeRatio = 0.08;
      }
    } else if ((cmd.attackJustPressed || cmd.attackHeld) && f.attackCooldown <= 0 && f.windupTimer <= 0) {
      this.startMeleeSwing(f, 0);
    }

    f.prevAttackHeld = cmd.attackHeld;
  }

  protected startMeleeSwing(f: FighterState, chargePower: number) {
    const spec = CLASS_SPECS[f.cls];
    f.attackCooldown = computeEffectiveAttackCooldown(f);
    f.swingMaxTime = Math.max(0.18, spec.meleeCooldown * 0.78);
    f.swingAnimTimer = f.swingMaxTime;
    f.pendingSwingPower = chargePower;
    this.emit({ type: 'melee_swing', cls: f.cls, power: chargePower });
    if (f.id === 'p1' && this.phase === 'playing') {
      this.stats.p1Attacks++;
    }

    if (spec.rangedBasic) {
      if (f.cls === 'ian') {
        if (f.ianReloadTimer > 0) return;
        f.ianChopsticks = Math.max(0, f.ianChopsticks - 1);
      }
      const muzzleY = f.y - getFighterHeight(f) * 0.62;
      this.spawnProjectile({
        ownerId: f.id,
        kind: 'chopstick',
        x: f.x + f.facing * 20,
        y: muzzleY,
        vx: Math.cos(f.aimAngle) * 1340,
        vy: Math.sin(f.aimAngle) * 1340 - 35,
        damage: computeEffectiveMeleeDamage(f, 0),
        knockback: spec.knockback,
        bouncesLeft: 0,
        life: 1.0,
      });
      if (f.cls === 'ian' && f.ianChopsticks <= 0) {
        f.ianReloadTimer = 1.25;
        this.emit({
          type: 'callout',
          x: f.x,
          y: f.y - 122,
          text: '젓가락 동남! 새 묶음 뜯는 중...',
          color: '#fbbf24',
          scale: 0.98,
        });
      }
      f.windupTimer = 0;
      return;
    }

    f.windupTimer = spec.meleeWindup;
  }

  protected executeMeleeHitCheck(f: FighterState, _enemy: FighterState, power: number) {
    const spec = CLASS_SPECS[f.cls];
    const extraRange = f.cls === 'jun' && power > 0.65 ? 18 : 0;

    let hitAny = false;
    for (const enemy of this.getAllFighters()) {
      if (enemy.id === f.id || enemy.ko) continue;
      if (resolveMeleeHitbox(f, enemy, extraRange)) {
        hitAny = true;
        const dmg = computeEffectiveMeleeDamage(f, power);
        const kb = spec.knockback * (1 + power * 1.45);
        const heavy = f.cls === 'mj' || f.cls === 'sean' || (f.cls === 'jun' && power > 0.6);
        const aimSin = Math.sin(f.aimAngle);
        const zone: InjuryZone =
          f.cls === 'sean' ? 'head' : aimSin < -0.22 ? 'head' : aimSin > 0.25 ? 'legs' : 'torso';

        this.applyDamageToFighter(f, enemy, dmg, f.facing * kb, heavy, zone);
        this.emit({ type: 'melee_impact', cls: f.cls, heavy });

        if (f.cls === 'sean') {
          enemy.vy = Math.max(enemy.vy, 180);
          this.emit({ type: 'keycaps', x: enemy.x, y: enemy.y - 46, count: 6 });
          this.emit({ type: 'dust', x: enemy.x, y: enemy.y, count: 4 });
        } else if (f.cls === 'jun' && power >= 0.8) {
          this.emit({ type: 'callout', x: enemy.x, y: enemy.y - 120, text: '풀차징 홈런!!', color: '#fbbf24', scale: 1.2 });
        }
        if (f.id === 'p1' && this.phase === 'playing') {
          this.stats.p1Hits++;
        }
      }
    }
    if (hitAny && f.cls === 'sean') {
      this.damageSeanLaptop(f, 1);
    }

    const hitX = f.x + f.facing * (spec.meleeRange * 0.72);
    const hitY = f.y - getFighterHeight(f) * 0.48;
    for (const cr of this.crates) {
      if (!cr.destroyed && Math.hypot(cr.x + cr.w * 0.5 - hitX, cr.y + cr.h * 0.5 - hitY) <= 68) {
        this.damageCrate(cr, Math.round(spec.meleeDamage * (1 + power)));
      }
    }
    for (const br of this.barrels) {
      if (!br.exploded && Math.hypot(br.x + br.w * 0.5 - hitX, br.y + br.h * 0.5 - hitY) <= 64) {
        this.damageBarrel(br, 25, f);
      }
    }
  }

  protected applyDamageToFighter(
    attacker: FighterState,
    target: FighterState,
    rawDmg: number,
    knockX: number,
    heavy: boolean,
    hitZone: InjuryZone = 'torso',
  ) {
    if (this.triggerCounterParry(target, attacker)) {
      return;
    }
    this.mark(target.x, target.y - 40, attacker.id);
    const { hpDamage, shieldBlocked } = computeIncomingDamage(rawDmg, target);
    this.onDamage(attacker, target, hpDamage + shieldBlocked);
    target.hp = Math.max(0, target.hp - hpDamage);
    target.hitFlashTimer = 0.09;
    target.vx += knockX;
    if (heavy) target.vy = Math.min(target.vy, -205);
    target.scaleX = 1.26;
    target.scaleY = 0.76;
    target.hitTilt = Math.sign(knockX || attacker.facing || 1) * (heavy ? 0.34 : 0.18);

    if (hpDamage > 0) {
      const severityGain = Math.min(0.45, hpDamage / (target.maxHp * 0.4));
      target.injuries[hitZone] = Math.min(1, target.injuries[hitZone] + severityGain);
      target.lastHurtZone = hitZone;
      const hitY =
        hitZone === 'head'
          ? target.y - getFighterHeight(target) * 0.85
          : hitZone === 'legs'
            ? target.y - getFighterHeight(target) * 0.25
            : target.y - getFighterHeight(target) * 0.55;
      this.emit({
        type: 'impact_burst',
        x: target.x,
        y: hitY,
        pushDir: Math.sign(knockX || 1),
        count: heavy ? 14 : 7,
      });
    }

    if (this.phase === 'playing') {
      if (attacker.id === 'p1') this.stats.p1Damage += hpDamage + shieldBlocked;
      else this.stats.p2Damage += hpDamage + shieldBlocked;
    }

    this.emit({ type: 'hit', heavy });
    this.emit({
      type: 'sparks',
      x: target.x,
      y: target.y - getFighterHeight(target) * 0.55,
      color: heavy ? '#fbbf24' : shieldBlocked > 0 ? '#38bdf8' : '#ef4444',
      count: heavy ? 12 : 6,
    });
    this.emit({
      type: 'callout',
      x: target.x,
      y: target.y - getFighterHeight(target) - 24,
      text: shieldBlocked > 0 ? `방어막 -${shieldBlocked}` : `-${hpDamage}`,
      to: target.id,
      color: shieldBlocked > 0 ? '#38bdf8' : heavy ? '#fbbf24' : '#f87171',
      scale: heavy ? 1.18 : 0.96,
    });

    if (heavy || target.hp <= 0 || hpDamage >= 12) {
      this.hitstopTimer = target.hp <= 0 ? 0.08 : heavy ? 0.042 : 0.018;
      this.trauma = Math.min(1, this.trauma + (target.hp <= 0 ? 0.55 : heavy ? 0.34 : 0.14));
    }

    if (target.hp <= 0 && !target.ko) {
      target.ko = true;
      target.koTimer = 1.4;
      target.vx = Math.sign(knockX || 1) * 380;
      target.vy = -260;
      this.emit({
        type: 'impact_burst',
        x: target.x,
        y: target.y - 45,
        pushDir: Math.sign(knockX || 1),
        count: 18,
      });
      this.onKo(attacker, target);
    }
  }

  protected damageCrate(cr: CoverCrate, dmg: number) {
    cr.hp -= dmg;
    this.emit({ type: 'sparks', x: cr.x + cr.w * 0.5, y: cr.y + cr.h * 0.5, color: '#cbd5e1', count: 5 });
    if (cr.hp <= 0) {
      cr.destroyed = true;
      this.emit({ type: 'crate_break' });
      this.emit({ type: 'crate_shatter', crate: { ...cr } });
      const dropKind: SupplyKind =
        cr.kind === 'soda_crate' ? 'cooldown' : Math.random() < 0.5 ? 'medkit' : 'shield';
      this.pickups.push({
        id: `drop_${Date.now()}_${Math.random()}`,
        x: cr.x + cr.w * 0.5,
        y: cr.y + cr.h,
        kind: dropKind,
        active: true,
        respawnTimer: 999,
        isAirdrop: true,
      });
    }
  }

  protected damageBarrel(br: ExplosiveBarrel, dmg: number, by: FighterState | null = null) {
    br.hp -= dmg;
    if (br.hp <= 0 && !br.exploded) this.detonateBarrel(br, by);
  }

  protected detonateBarrel(br: ExplosiveBarrel, by: FighterState | null = null) {
    if (br.exploded) return;
    br.exploded = true;
    const cx = br.x + br.w * 0.5;
    const cy = br.y + br.h * 0.5;
    this.mark(cx, cy, by?.id);
    this.emit({ type: 'skill_sound', kind: 'explosion' });
    this.trauma = Math.min(1, this.trauma + 0.55);
    this.emit({
      type: 'particle',
      particle: {
        x: cx,
        y: cy,
        vx: 0,
        vy: 0,
        size: 160,
        color: '#ef4444',
        alpha: 0.9,
        maxLife: 0.34,
        gravity: 0,
        bounce: false,
        spin: 0,
        kind: 'ring',
      },
    });
    this.emit({ type: 'sparks', x: cx, y: cy, color: '#f97316', count: 18 });
    this.emit({ type: 'callout', x: cx, y: cy - 42, text: '탄산 소화기 폭발!!', color: '#f97316', scale: 1.15 });

    for (const f of this.getAllFighters()) {
      if (f.ko || f.invulnTimer > 0) continue;
      const dist = Math.hypot(f.x - cx, f.y - 36 - cy);
      if (dist <= 165) {
        const raw = Math.round(32 * (1 - dist / 210));
        const { hpDamage } = computeIncomingDamage(raw, f);
        f.hp = Math.max(0, f.hp - hpDamage);
        f.hitFlashTimer = 0.08;
        f.vx += Math.sign(f.x - cx || 1) * 340;
        f.vy -= 220;
        f.hitTilt = Math.sign(f.x - cx || 1) * 0.3;
        if (hpDamage > 0) {
          f.injuries.torso = Math.min(1, f.injuries.torso + hpDamage / 70);
          f.injuries.head = Math.min(1, f.injuries.head + hpDamage / 110);
          this.emit({ type: 'impact_burst', x: f.x, y: f.y - 38, pushDir: Math.sign(f.x - cx || 1), count: 8 });
            }
        if (f.hp <= 0 && !f.ko) {
          f.ko = true;
          f.koTimer = 1.4;
          this.onKo(by && by.id !== f.id ? by : null, f);
        }
      }
    }
  }

  protected spawnProjectile(opts: Omit<Projectile, 'active' | 'prevX' | 'prevY' | 'rotation'>) {
    const p = this.projectiles.find((item) => !item.active);
    if (!p) return;
    p.active = true;
    p.ownerId = opts.ownerId;
    p.kind = opts.kind;
    p.laptopKind = opts.laptopKind;
    p.x = opts.x;
    p.y = opts.y;
    p.prevX = opts.x;
    p.prevY = opts.y;
    p.vx = opts.vx;
    p.vy = opts.vy;
    p.rotation = 0;
    p.damage = opts.damage;
    p.knockback = opts.knockback;
    p.bouncesLeft = opts.bouncesLeft;
    p.life = opts.life;
  }

  protected stepCaptureZone(dt: number) {
    if (this.phase !== 'playing') return;
    const cz = this.arena.captureZone;
    const inZone = this.getAllFighters().filter(
      (f) =>
        !f.ko &&
        f.x >= cz.x &&
        f.x <= cz.x + cz.w &&
        f.y >= cz.y &&
        f.y <= cz.y + cz.h + 15,
    );

    const prevOwner = this.captureOwner;
    if (inZone.length === 1) {
      const capper = inZone[0].id;
      if (capper === 'p1') {
        this.captureProgress = Math.min(100, this.captureProgress + 34 * dt);
        if (this.captureProgress >= 100) this.captureOwner = 'p1';
      } else if (capper === 'p2') {
        this.captureProgress = Math.max(-100, this.captureProgress - 34 * dt);
        if (this.captureProgress <= -100) this.captureOwner = 'p2';
      } else {
        // P3 captures neutral toward -100 as well with its own owner mark
        this.captureProgress = Math.max(-100, this.captureProgress - 34 * dt);
        if (this.captureProgress <= -100) this.captureOwner = 'p3';
      }
    }

    if (this.captureOwner !== prevOwner && this.captureOwner) {
      this.emit({ type: 'pickup' });
      if (this.captureOwner === 'p1') {
        this.stats.p1Captures++;
        this.emit({
          type: 'callout',
          x: cz.x + cz.w * 0.5,
          y: cz.y - 10,
          text: '거점 확보! (보호막+쿨감)',
          color: '#f59e0b',
          scale: 1.08,
        });
      } else {
        this.emit({
          type: 'callout',
          x: cz.x + cz.w * 0.5,
          y: cz.y - 10,
          text: this.captureOwner === 'p3' ? 'AI 3 거점 점령!' : '상대 거점 점령!',
          color: this.captureOwner === 'p3' ? '#f59e0b' : '#ef4444',
          scale: 1.05,
        });
      }
    }

    if (this.captureOwner) {
      const ownerF = this.getAllFighters().find((f) => f.id === this.captureOwner && !f.ko);
      if (ownerF) {
        ownerF.shield = Math.min(ownerF.maxShield, ownerF.shield + 4.5 * dt);
      }
    }
  }

  protected stepProjectiles(dt: number) {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      this.mark(p.x, p.y, p.ownerId);
      p.prevX = p.x;
      p.prevY = p.y;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }

      p.vy += (p.kind === 'laptop' ? GRAVITY * 0.42 : p.kind === 'chopstick' ? GRAVITY * 0.14 : GRAVITY * 0.25) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += (p.kind === 'laptop' ? 14 : p.kind === 'chopstick' ? 24 : 20) * dt;

      const arena = this.arena;
      // Thrown laptop shatters cleanly on upper platforms too when descending!
      if (p.kind === 'laptop' && p.vy > 0) {
        const hitPlat = arena.platforms.find(
          (pl) =>
            pl.id !== 'floor' &&
            p.x >= pl.x &&
            p.x <= pl.x + pl.w &&
            p.prevY <= pl.y + 6 &&
            p.y >= pl.y,
        );
        if (hitPlat) {
          p.active = false;
          this.emitLaptopShatter(p.x, hitPlat.y - 4);
          continue;
        }
      }

      if (p.y >= GROUND_Y) {
        if (p.bouncesLeft > 0) {
          p.bouncesLeft--;
          p.y = GROUND_Y - 2;
          p.vy = -Math.abs(p.vy) * 0.62;
          p.vx *= 0.88;
        } else {
          p.active = false;
          if (p.kind === 'laptop') {
            this.emitLaptopShatter(p.x, GROUND_Y - 6);
          } else {
            this.emit({
              type: 'sparks',
              x: p.x,
              y: GROUND_Y - 4,
              color: p.kind === 'chopstick' ? '#d4a373' : '#cbd5e1',
              count: 5,
            });
          }
          continue;
        }
      }

      if (p.x < -60 || p.x > this.worldW + 60) {
        p.active = false;
        continue;
      }

      const attacker = this.getAllFighters().find((f) => f.id === p.ownerId) ?? this.p1;
      const targets = this.getAllFighters().filter((f) => f.id !== p.ownerId);
      let hitTarget: FighterState | null = null;
      let hit: { type: 'none' | 'fighter' | 'crate' | 'barrel'; id?: string } = { type: 'none' };

      for (const cand of targets) {
        const res = resolveProjectileHit(p.prevX, p.prevY, p.x, p.y, cand, this.crates, this.barrels);
        if (res.type === 'barrel' || res.type === 'crate') {
          hit = res;
          break;
        }
        if (res.type === 'fighter') {
          hit = res;
          hitTarget = cand;
          break;
        }
      }

      if (hit.type === 'barrel') {
        const br = this.barrels.find((b) => b.id === hit.id);
        if (br) this.detonateBarrel(br, attacker);
        if (p.kind === 'laptop') this.emitLaptopShatter(p.x, p.y);
        p.active = false;
      } else if (hit.type === 'crate') {
        const cr = this.crates.find((c) => c.id === hit.id);
        if (cr) this.damageCrate(cr, p.damage);
        if (p.kind === 'laptop') this.emitLaptopShatter(p.x, p.y);
        p.active = false;
      } else if (hit.type === 'fighter' && hitTarget) {
        const pushDir = Math.sign(p.vx || 1);
        const targetH = getFighterHeight(hitTarget);
        const relY = hitTarget.y - p.y;
        const zone: InjuryZone = relY > targetH * 0.65 ? 'head' : relY < targetH * 0.32 ? 'legs' : 'torso';
        this.applyDamageToFighter(attacker, hitTarget, p.damage, pushDir * p.knockback, p.kind === 'laptop' || p.damage >= 22, zone);
        if (p.kind === 'laptop') {
          this.emitLaptopShatter(p.x, p.y);
          hitTarget.slowedTimer = Math.max(hitTarget.slowedTimer, 3.0);
          this.emit({ type: 'callout', x: hitTarget.x, y: hitTarget.y - 122, text: '노트북 피격! 속도 느려짐!', color: '#38bdf8', scale: 1.1 });
        } else if (p.kind === 'chopstick') {
          this.emit({ type: 'sparks', x: p.x, y: p.y, color: '#e7c697', count: 5 });
          this.emit({ type: 'melee_impact', cls: 'ian', heavy: false });
        } else if (p.kind === 'golf_ball') {
          this.emit({ type: 'melee_impact', cls: 'jun', heavy: p.damage >= 22 });
        }
        if (p.ownerId === 'p1' && this.phase === 'playing') this.stats.p1Hits++;
        p.active = false;
      }
    }
  }

  protected stepPickups(dt: number) {
    if (this.phase === 'playing') {
      this.airdropTimer -= dt;
      if (this.airdropTimer <= 0) {
        this.airdropTimer = 11.5;
        const kinds: SupplyKind[] = ['medkit', 'shield', 'cooldown', 'speed'];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const dropX = this.worldW * 0.28 + Math.random() * this.worldW * 0.44;
        this.mark(dropX, GROUND_Y);
        this.pickups.push({
          id: `air_${Date.now()}`,
          x: dropX,
          y: GROUND_Y,
          kind,
          active: true,
          respawnTimer: 999,
          isAirdrop: true,
        });
        this.emit({ type: 'callout', x: dropX, y: GROUND_Y - 76, text: '매점 간식 보급!', color: '#38bdf8', scale: 1.0 });
      }
    }

    for (const pk of this.pickups) {
      if (!pk.active) {
        if (pk.isAirdrop) continue;
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) pk.active = true;
        continue;
      }
      for (const f of this.getAllFighters()) {
        if (f.ko) continue;
        if (Math.hypot(f.x - pk.x, f.y - 24 - pk.y) < FIGHTER_RADIUS + 26) {
          this.mark(f.x, f.y - 40, f.id);
          let consumed = false;
          if (pk.kind === 'medkit' && f.hp < f.maxHp) {
            f.hp = Math.min(f.maxHp, f.hp + 34);
            this.emit({ type: 'callout', x: f.x, y: f.y - 115, text: '초코우유 +34 HP', color: '#34d399', scale: 1.0 });
            consumed = true;
          } else if (pk.kind === 'shield' && f.shield < f.maxShield) {
            f.shield = Math.min(f.maxShield, f.shield + 35);
            this.emit({ type: 'callout', x: f.x, y: f.y - 115, text: '+35 가드 보호막', color: '#38bdf8', scale: 1.0 });
            consumed = true;
          } else if (pk.kind === 'cooldown') {
            f.skillCooldowns = [Math.max(0, f.skillCooldowns[0] - 3.5), Math.max(0, f.skillCooldowns[1] - 3.5)];
            this.emit({ type: 'callout', x: f.x, y: f.y - 115, text: '에너지캔 쿨감 -3.5s', color: '#a855f7', scale: 0.95 });
            consumed = true;
          } else if (pk.kind === 'speed') {
            f.speedBoostTimer = 5.0;
            this.emit({ type: 'callout', x: f.x, y: f.y - 115, text: '에어 운동화 가속!', color: '#f97316', scale: 0.95 });
            consumed = true;
          }
          if (consumed) {
            pk.active = false;
            pk.respawnTimer = 11;
            this.emit({ type: 'pickup' });
            break;
          }
        }
      }
    }
    this.pickups = this.pickups.filter((pk) => !(pk.isAirdrop && !pk.active));
  }

  public buildHudSnapshot(muted: boolean, localRole: FighterId = 'p1'): DuelHudSnapshot {
    const me = localRole === 'p1' ? this.p1 : this.p2;
    const opp = localRole === 'p1' ? this.p2 : this.p1;
    const mySpec = CLASS_SPECS[me.cls];

    const buffs: string[] = [];
    if (me.ianPunchPhase !== 'none') buffs.push('죽빵 장전');
    if (me.seanSpinTimer > 0) buffs.push('노트북 빙빙');
    if (me.andyFrenzyTimer > 0) buffs.push('지랄 폭주');
    if (me.junQuadTimer > 0) buffs.push('4족 보행');
    if (me.speedBoostTimer > 0) buffs.push('운동화 가속');
    if (me.cls === 'sean' && me.seanLaptopReloadTimer > 0) {
      buffs.push(`노트북 교체 ${me.seanLaptopReloadTimer.toFixed(1)}s`);
    }

    const debuffs: string[] = [];
    if (me.lacesTiedTimer > 0) debuffs.push('신발끈 묶임');
    if (me.concussedTimer > 0) debuffs.push('뇌진탕 50%');
    if (me.slowedTimer > 0) debuffs.push('노트북 둔화');
    if (me.knockedDownTimer > 0) debuffs.push('넘어짐!');

    const missionText = ROUND_MISSIONS[(this.roundNumber - 1) % ROUND_MISSIONS.length];

    return {
      phase: this.phase,
      mode: this.config.mode,
      arenaId: this.config.arenaId,
      difficulty: this.config.difficulty,
      roundNumber: this.roundNumber,
      roundsToWin: this.config.roundsToWin,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      p3Wins: this.p3Wins,
      p1Streak: this.p1Streak,
      roundMissionText: missionText,
      roundBannerText: this.roundBannerText,
      winnerId: this.winnerId,
      captureOwner: this.captureOwner,
      captureProgress: Math.round(this.captureProgress),
      p1Perks: [...this.p1Perks],
      draftOptions: [...this.draftOptions],
      p1: {
        cls: me.cls,
        hp: Math.round(me.hp),
        trailHp: Math.round(me.trailHp),
        maxHp: me.maxHp,
        shield: Math.round(me.shield),
        maxShield: me.maxShield,
        rolling: me.rolling,
        rollReady: me.rollCooldown <= 0,
        charging: me.charging,
        chargeRatio: me.chargeRatio,
        seanLaptopHp: me.seanLaptopHp,
        seanLaptopMaxHp: me.seanLaptopMaxHp,
        seanLaptopReloadTimer: Math.round(me.seanLaptopReloadTimer * 10) / 10,
        seanLaptopReloadMax: me.seanLaptopReloadMax,
        seanLaptopKind: me.seanLaptopKind,
        ianAiSkillId: me.ianAiSkillId,
        ianAiMimicLabel: me.ianAiMimicLabel,
        ianChopsticks: me.ianChopsticks,
        ianChopstickMax: me.ianChopstickMax,
        ianReloadTimer: Math.round(me.ianReloadTimer * 10) / 10,
        ianPunchActive: me.ianPunchPhase !== 'none',
        junQuadActive: me.junQuadTimer > 0,
        junBalls: me.junBalls,
        junBallMax: me.junBallMax,
        junECharging: me.junECharging,
        junEChargeRatio: me.junEChargeRatio,
        seanSpinActive: me.seanSpinTimer > 0,
        andyFrenzyActive: me.andyFrenzyTimer > 0,
        lacesTied: me.lacesTiedTimer > 0,
        concussed: me.concussedTimer > 0,
        slowed: me.slowedTimer > 0,
        knockedDown: me.knockedDownTimer > 0,
        injuries: { ...me.injuries },
        activeBuffs: buffs,
        debuffs,
        skills: [0, 1].map((idx) => {
          const sk = mySpec.skills[idx];
          let nameKo = sk.nameKo;
          if (me.cls === 'ian' && idx === 0) {
            nameKo = `AI: ${me.ianAiMimicLabel}`;
          } else if (me.cls === 'jun' && idx === 1) {
            nameKo = `골프공 샷 (${me.junBalls}/${me.junBallMax})`;
          }
          return {
            id: sk.id,
            keyHint: sk.keyHint,
            nameKo,
            cooldown: Math.round(me.skillCooldowns[idx] * 10) / 10,
            maxCooldown: Math.round(sk.cooldown * me.cooldownMult * 10) / 10,
            activeRemaining: Math.round(me.skillDurations[idx] * 10) / 10,
            maxDuration: sk.duration,
            ready:
              me.cls === 'jun' && idx === 1
                ? me.junBalls > 0 && me.skillCooldowns[1] <= 0
                : me.skillCooldowns[idx] <= 0,
          };
        }) as [DuelHudSnapshot['p1']['skills'][0], DuelHudSnapshot['p1']['skills'][1]],
      },
      p2: {
        cls: opp.cls,
        isBot: opp.isBot,
        hp: Math.round(opp.hp),
        trailHp: Math.round(opp.trailHp),
        maxHp: opp.maxHp,
        shield: Math.round(opp.shield),
        seanLaptopHp: opp.seanLaptopHp,
        seanLaptopMaxHp: opp.seanLaptopMaxHp,
        seanLaptopReloadTimer: Math.round(opp.seanLaptopReloadTimer * 10) / 10,
        ianAiMimicLabel: opp.ianAiMimicLabel,
        junBalls: opp.junBalls,
        junBallMax: opp.junBallMax,
        lacesTied: opp.lacesTiedTimer > 0,
        concussed: opp.concussedTimer > 0,
        slowed: opp.slowedTimer > 0,
        knockedDown: opp.knockedDownTimer > 0,
        injuries: { ...opp.injuries },
      },
      p3: this.p3
        ? {
            cls: this.p3.cls,
            isBot: this.p3.isBot,
            hp: Math.round(this.p3.hp),
            trailHp: Math.round(this.p3.trailHp),
            maxHp: this.p3.maxHp,
            shield: Math.round(this.p3.shield),
            ko: this.p3.ko,
            lacesTied: this.p3.lacesTiedTimer > 0,
            concussed: this.p3.concussedTimer > 0,
            slowed: this.p3.slowedTimer > 0,
            knockedDown: this.p3.knockedDownTimer > 0,
          }
        : undefined,
      localRole,
      muted,
      stats: { ...this.stats },
    };
  }
}
