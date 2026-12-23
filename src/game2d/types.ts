export type GamePhase = 'title' | 'playing' | 'round_draft' | 'paused' | 'gameover';

export type FighterClass = 'sean' | 'andy' | 'mj' | 'ian' | 'jun';
export type ArenaId = 'wms_courtyard' | 'wms_rooftop' | 'wms_hall';
export type DuelMode = 'online' | 'ai' | 'ffa3' | 'local2p';
export type Difficulty = 'easy' | 'normal' | 'hard';
/** Offline modes use 'p1' | 'p2' | 'p3'; online matches use 'f0' … 'f10'. */
export type FighterId = string;
export type SkillSlot = 0 | 1; // 0 = Q, 1 = E
export type InjuryZone = 'head' | 'torso' | 'legs';
export type LaptopKind = 'macbook' | 'gaming' | 'thinkpad' | 'gram' | 'chromebook';

export type MimicSkillId =
  | 'sean_q'
  | 'sean_e'
  | 'andy_q'
  | 'andy_e'
  | 'mj_q'
  | 'mj_e'
  | 'jun_q'
  | 'jun_e';

export interface MimicSkillEntry {
  id: MimicSkillId;
  sourceCls: Exclude<FighterClass, 'ian'>;
  nameKo: string;
  color: string;
}

export interface InjuryState {
  head: number;  // 0..1 progressive damage
  torso: number; // 0..1 progressive damage
  legs: number;  // 0..1 progressive damage
}

export interface SkillSpec {
  id: string;
  keyHint: 'Q' | 'E';
  nameKo: string;
  descKo: string;
  cooldown: number;
  duration: number;
  color: string;
}

export interface ClassSpec {
  id: FighterClass;
  slot: number;
  nameKo: string;
  displayName: string;
  heightScale: number; // 1.0 = ~160cm, 1.15 = ~180cm (MJ)
  roleTagKo: string;
  weaponNameKo: string;
  outfitKo: string;
  roleKo: string;
  passiveNameKo: string;
  passiveDescKo: string;
  skills: [SkillSpec, SkillSpec];
  maxHp: number;
  moveSpeed: number;
  jumpSpeed: number;
  meleeDamage: number;
  meleeRange: number;
  meleeCooldown: number;
  meleeWindup: number;
  knockback: number;
  chargeable: boolean;
  rangedBasic?: boolean;
  accentColor: string;
}

export interface Platform {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  oneWay: boolean;
  material: 'turf' | 'blue_steel' | 'glass_frame' | 'wood_deck' | 'white_concrete';
}

export interface CoverCrate {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  kind: 'desk' | 'locker' | 'soda_crate';
}

export interface ExplosiveBarrel {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  exploded: boolean;
}

export interface CaptureZoneSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  labelKo: string;
}

export type SupplyKind = 'medkit' | 'shield' | 'cooldown' | 'speed';

export interface PickupItem {
  id: string;
  x: number;
  y: number;
  kind: SupplyKind;
  active: boolean;
  respawnTimer: number;
  isAirdrop?: boolean;
}

export interface TacticalPerk {
  id: 'extra_cushion' | 'energy_drink' | 'heavy_swing' | 'gym_shoes';
  nameKo: string;
  descKo: string;
  tagKo: string;
}

export interface ArenaSpec {
  id: ArenaId;
  nameKo: string;
  descKo: string;
  gimmickKo: string;
  backdropImage: string;
  skyTop: string;
  skyBottom: string;
  ridgeFar: string;
  ridgeNear: string;
  groundColor: string;
  groundTop: string;
  p1Spawn: { x: number; y: number };
  p2Spawn: { x: number; y: number };
  p3Spawn: { x: number; y: number };
  platforms: Platform[];
  crates: Array<Omit<CoverCrate, 'destroyed'>>;
  barrels: Array<Omit<ExplosiveBarrel, 'exploded'>>;
  captureZone: CaptureZoneSpec;
  pickupSpots: Array<{ x: number; y: number; kind: SupplyKind }>;
  /** World width in px. Offline duels use WORLD_W; online arenas are twice as wide. */
  width?: number;
}

export interface FighterState {
  id: FighterId;
  isBot: boolean;
  cls: FighterClass;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  aimAngle: number;
  hp: number;
  trailHp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  grounded: boolean;
  crouching: boolean;
  rolling: boolean;
  rollTimer: number;
  rollCooldown: number;
  rollDir: 1 | -1;
  dashTimer: number;
  dashDir: 1 | -1;
  coyoteTimer: number;
  jumpBufferTimer: number;
  dropThroughTimer: number;

  // Basic attack & charge state
  attackCooldown: number;
  swingAnimTimer: number;
  swingMaxTime: number;
  windupTimer: number;
  pendingSwingPower: number;
  charging: boolean;
  chargeRatio: number;

  // Active Character Skill States
  skillCooldowns: [number, number];
  skillDurations: [number, number];

  seanSpinTimer: number;         // Sean (or Ian AI) laptop spin
  seanLaptopHp: number;          // Sean laptop durability (5 -> 0)
  seanLaptopMaxHp: number;       // Max durability (5)
  seanLaptopReloadTimer: number; // Bag draw reload timer
  seanLaptopReloadMax: number;   // Max duration of current reload (1.4s break, 0.95s after throw)
  seanLaptopKind: LaptopKind;    // Current computer model (changes on every reload!)

  andyFrenzyTimer: number;       // Andy (or Ian AI) wild tantrum
  andyLacePhase: 'none' | 'dash' | 'yank';
  andyLaceTimer: number;
  andyLaceHasHit: boolean;

  ianAiSkillId: MimicSkillId;    // Ian Q: strictly matches opponent's Q/E skills
  ianAiMimicLabel: string;       // Ian Q: label of mimicked skill
  ianMimicVisualTimer: number;   // Brief visual weapon/motion window when Ian copies an instant skill
  ianMimicVisualSkill: MimicSkillId | null;
  ianChopsticks: number;         // Ian basic ammo (20 wooden chopsticks)
  ianChopstickMax: number;       // 20
  ianReloadTimer: number;        // Reload timer (~1.25s)
  ianPunchPhase: 'none' | 'windup' | 'punch'; // Ian E: Jukppang heavy haymaker
  ianPunchTimer: number;
  ianPunchHitDone: boolean;

  chokeLockTimer: number;        // Being choked / pinned briefly
  chokeTypeLabel: string;
  junQuadTimer: number;          // Jun (or Ian AI) 4-legged mode
  junBalls: number;              // Jun E: 0..3 golf balls
  junBallMax: number;            // Max 3 golf balls
  junBallRechargeTimer: number;  // Recharges 1 ball every ~4.2s
  junECharging: boolean;         // Holding E to charge golf shot
  junEChargeRatio: number;       // 0..1 golf shot charge

  // MJ Q: trip -> leap -> stomp concussion
  mjStompPhase: 'none' | 'trip' | 'rising' | 'diving' | 'impact';
  mjStompTimer: number;
  mjStompTargetX: number;
  // MJ E: grab wrist/ankle -> swing -> throw
  mjGrabTimer: number;
  mjGrabTargetId: FighterId | null;
  mjGrabDir: 1 | -1;
  mjGrabbedById: FighterId | null;
  knockedDownTimer: number;      // Knocked flat on floor before MJ slams down

  // Debuffs on Fighter
  slowedTimer: number;
  lacesTiedTimer: number;
  concussedTimer: number;
  stunTimer: number;
  speedBoostTimer: number;
  invulnTimer: number;           // Spawn protection (online respawns)

  // Progressive physical injury tracking
  injuries: InjuryState;
  lastHurtZone: InjuryZone | null;

  // Visual / animation state
  hitFlashTimer: number;
  hitTilt: number;               // Physical recoil lean angle on impact
  walkPhase: number;
  scaleX: number;
  scaleY: number;
  ko: boolean;
  koTimer: number;
  koAngle: number;
  prevAttackHeld: boolean;
  prevSkillEHeld: boolean;

  // Per-round tactical perk modifiers
  cooldownMult: number;
  damageMult: number;
  speedMult: number;

  // AI internal decision memory
  aiThinkTimer: number;
  aiGoalX: number;
  aiWantJump: boolean;
  aiWantCrouch: boolean;
  aiWantRoll: boolean;
  aiAimError: number;
  aiChargeHoldTimer: number;
  aiWantSkill: [boolean, boolean];
}

export interface Projectile {
  active: boolean;
  ownerId: FighterId;
  kind: 'laptop' | 'golf_ball' | 'chopstick';
  laptopKind?: LaptopKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  rotation: number;
  damage: number;
  knockback: number;
  bouncesLeft: number;
  life: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  bounce: boolean;
  spin: number;
  angle: number;
  kind: 'spark' | 'smoke' | 'debris' | 'ring' | 'star' | 'keycap' | 'flash' | 'dust' | 'confetti';
}

export interface FloatingCallout {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface MatchConfig {
  mode: DuelMode;
  difficulty: Difficulty;
  arenaId: ArenaId;
  p1Class: FighterClass;
  p2Class: FighterClass;
  p3Class: FighterClass;
  roundsToWin: number;
}

export interface MatchStats {
  p1Attacks: number;
  p1Hits: number;
  p1Damage: number;
  p1SkillsUsed: number;
  p1Captures: number;
  p2Damage: number;
  elapsedSec: number;
}

export interface SkillHudState {
  id: string;
  keyHint: 'Q' | 'E';
  nameKo: string;
  cooldown: number;
  maxCooldown: number;
  activeRemaining: number;
  maxDuration: number;
  ready: boolean;
}

export interface DuelHudSnapshot {
  phase: GamePhase;
  mode: DuelMode;
  arenaId: ArenaId;
  difficulty: Difficulty;
  roundNumber: number;
  roundsToWin: number;
  p1Wins: number;
  p2Wins: number;
  p3Wins: number;
  p1Streak: number;
  roundMissionText: string;
  roundBannerText: string | null;
  winnerId: FighterId | null;
  captureOwner: FighterId | null;
  captureProgress: number;
  p1Perks: TacticalPerk['id'][];
  draftOptions: TacticalPerk[];
  p1: {
    cls: FighterClass;
    hp: number;
    trailHp: number;
    maxHp: number;
    shield: number;
    maxShield: number;
    rolling: boolean;
    rollReady: boolean;
    charging: boolean;
    chargeRatio: number;
    seanLaptopHp: number;
    seanLaptopMaxHp: number;
    seanLaptopReloadTimer: number;
    seanLaptopReloadMax: number;
    seanLaptopKind: LaptopKind;
    ianAiSkillId: MimicSkillId;
    ianAiMimicLabel: string;
    ianChopsticks: number;
    ianChopstickMax: number;
    ianReloadTimer: number;
    ianPunchActive: boolean;
    junQuadActive: boolean;
    junBalls: number;
    junBallMax: number;
    junECharging: boolean;
    junEChargeRatio: number;
    seanSpinActive: boolean;
    andyFrenzyActive: boolean;
    lacesTied: boolean;
    concussed: boolean;
    slowed: boolean;
    knockedDown: boolean;
    injuries: InjuryState;
    activeBuffs: string[];
    debuffs: string[];
    skills: [SkillHudState, SkillHudState];
  };
  p2: {
    cls: FighterClass;
    isBot: boolean;
    hp: number;
    trailHp: number;
    maxHp: number;
    shield: number;
    seanLaptopHp: number;
    seanLaptopMaxHp: number;
    seanLaptopReloadTimer: number;
    ianAiMimicLabel: string;
    junBalls: number;
    junBallMax: number;
    lacesTied: boolean;
    concussed: boolean;
    slowed: boolean;
    knockedDown: boolean;
    injuries: InjuryState;
  };
  p3?: {
    cls: FighterClass;
    isBot: boolean;
    hp: number;
    trailHp: number;
    maxHp: number;
    shield: number;
    ko: boolean;
    lacesTied: boolean;
    concussed: boolean;
    slowed: boolean;
    knockedDown: boolean;
  };
  localRole: FighterId;
  muted: boolean;
  stats: MatchStats;
}

export interface FighterCommandInput {
  moveDir: -1 | 0 | 1;
  jump: boolean;
  crouch: boolean;
  roll: boolean;
  aimAngle: number;
  attackHeld: boolean;
  attackJustPressed: boolean;
  skills: [boolean, boolean];
  skillEHeld?: boolean;
}

/** Where an event happened and who caused it (used for online audio panning and prediction). */
export interface SimEventTag {
  at?: { x: number; y: number };
  by?: FighterId;
}

export type SimEvent = SimEventTag & SimEventBody;

export type SimEventBody =
  | { type: 'melee_swing'; cls: FighterClass; power: number }
  | { type: 'melee_impact'; cls: FighterClass; heavy: boolean }
  | { type: 'hit'; heavy: boolean }
  | { type: 'skill_sound'; kind: string }
  | { type: 'roll_jump'; isRoll: boolean }
  | { type: 'crate_break' }
  | { type: 'pickup' }
  | { type: 'round_horn'; victory: boolean }
  | { type: 'particle'; particle: Omit<Particle, 'active' | 'life' | 'angle'> }
  | { type: 'callout'; x: number; y: number; text: string; color: string; scale: number; to?: FighterId }
  | { type: 'keycaps'; x: number; y: number; count: number }
  | { type: 'sparks'; x: number; y: number; color: string; count: number }
  | { type: 'impact_burst'; x: number; y: number; pushDir: number; count: number }
  | { type: 'dust'; x: number; y: number; count: number }
  | { type: 'concussion_stars'; x: number; y: number }
  | { type: 'crate_shatter'; crate: CoverCrate }
  | { type: 'laptop_shatter'; x: number; y: number };

