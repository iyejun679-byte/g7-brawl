import { CLASS_ORDER, LAPTOP_ORDER, MIMIC_SKILLS } from '../game2d/rules.ts';
import type {
  ArenaId,
  Difficulty,
  FighterClass,
  FighterCommandInput,
  FighterId,
  FighterState,
  Projectile,
  SimEvent,
  SupplyKind,
} from '../game2d/types.ts';
import type { BrawlRank, BrawlSimulation, KoRecord } from '../game2d/brawl.ts';

export const PROTOCOL_VERSION = 3;
export const SNAPSHOT_EVERY_TICKS = 3; // 60 Hz simulation, 20 snapshots a second
export const MSG_INPUT = 1;
export const MSG_SNAPSHOT = 2;

/** Eleven colours that stay apart from each other on all three stages. */
export const PLAYER_COLORS = [
  '#0ea5e9', '#ef4444', '#f59e0b', '#22c55e', '#a855f7', '#ec4899',
  '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#e2e8f0',
];

export const fid = (slot: number): FighterId => `f${slot}`;
export const slotOf = (id: FighterId | null | undefined): number => (id ? Number(id.slice(1)) : 255);
const idOrNull = (slot: number): FighterId | null => (slot === 255 ? null : fid(slot));

// ---------------------------------------------------------------- JSON messages

export interface RoomPlayer {
  slot: number;
  name: string;
  cls: FighterClass;
  isBot: boolean;
  isHost: boolean;
  online: boolean;
  ping: number;
}

export interface RoomSettings {
  arenaId: ArenaId;
  minutes: number;
  fillBots: boolean;
  difficulty: Difficulty;
}

export type RoomPhase = 'lobby' | 'match' | 'results';

export interface RoomView {
  code: string;
  phase: RoomPhase;
  settings: RoomSettings;
  players: RoomPlayer[];
}

export type ClientMsg =
  | { t: 'join'; v: number; room: string | null; name: string; cls: FighterClass; token?: string }
  | { t: 'cls'; cls: FighterClass }
  | { t: 'settings'; settings: Partial<RoomSettings> }
  | { t: 'start' }
  | { t: 'lobby' }
  | { t: 'kick'; slot: number }
  | { t: 'leave' }
  | { t: 'ping'; c: number; rtt: number };

export type JoinError = 'full' | 'notfound' | 'version' | 'busy' | 'kicked' | 'bad';

export type ServerMsg =
  | { t: 'joined'; slot: number; token: string; code: string }
  | { t: 'room'; room: RoomView }
  | { t: 'error'; code: JoinError }
  | { t: 'pong'; c: number }
  | { t: 'results'; ranking: BrawlRank[] };

// ---------------------------------------------------------------- binary helpers

class Writer {
  private buf = new Uint8Array(4096);
  private view = new DataView(this.buf.buffer);
  public n = 0;
  private need(k: number) {
    if (this.n + k <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  u8(v: number) { this.need(1); this.view.setUint8(this.n, v); this.n += 1; }
  i8(v: number) { this.need(1); this.view.setInt8(this.n, v); this.n += 1; }
  u16(v: number) { this.need(2); this.view.setUint16(this.n, v); this.n += 2; }
  i16(v: number) { this.need(2); this.view.setInt16(this.n, v); this.n += 2; }
  u32(v: number) { this.need(4); this.view.setUint32(this.n, v); this.n += 4; }
  f32(v: number) { this.need(4); this.view.setFloat32(this.n, v); this.n += 4; }
  bytes(b: Uint8Array) { this.need(b.length); this.buf.set(b, this.n); this.n += b.length; }
  /** Reserves space and returns where it starts. */
  gap(k: number): number { this.need(k); const at = this.n; this.buf.fill(0, at, at + k); this.n += k; return at; }
  setBit(at: number, i: number) { this.buf[at + (i >> 3)] |= 1 << (i & 7); }
  done(): Uint8Array { return this.buf.slice(0, this.n); }
}

class Reader {
  private view: DataView;
  public n = 0;
  constructor(private data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  get left() { return this.data.length - this.n; }
  u8() { const v = this.view.getUint8(this.n); this.n += 1; return v; }
  i8() { const v = this.view.getInt8(this.n); this.n += 1; return v; }
  u16() { const v = this.view.getUint16(this.n); this.n += 2; return v; }
  i16() { const v = this.view.getInt16(this.n); this.n += 2; return v; }
  u32() { const v = this.view.getUint32(this.n); this.n += 4; return v; }
  f32() { const v = this.view.getFloat32(this.n); this.n += 4; return v; }
  bytes(k: number) { const b = this.data.subarray(this.n, this.n + k); this.n += k; return b; }
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;

// ---------------------------------------------------------------- input packets

export interface SeqCommand {
  seq: number;
  cmd: FighterCommandInput;
}

export function encodeInput(cmds: SeqCommand[], viewLagSec: number): Uint8Array {
  const w = new Writer();
  w.u8(MSG_INPUT);
  w.u8(clamp(Math.round(viewLagSec * 250), 0, 255));
  w.u8(cmds.length);
  w.u32(cmds.length ? cmds[0].seq : 0);
  for (const { cmd: c } of cmds) {
    w.u16(
      (c.moveDir < 0 ? 1 : 0) | (c.moveDir > 0 ? 2 : 0) | (c.jump ? 4 : 0) | (c.crouch ? 8 : 0) |
      (c.roll ? 16 : 0) | (c.attackHeld ? 32 : 0) | (c.attackJustPressed ? 64 : 0) |
      (c.skills[0] ? 128 : 0) | (c.skills[1] ? 256 : 0) | (c.skillEHeld ? 512 : 0),
    );
    w.u16(Math.round((wrap(c.aimAngle) / TAU) * 65535));
  }
  return w.done();
}

/** Aim as the server will read it, so prediction uses exactly the same angle. */
export function quantizeAim(a: number): number {
  const v = (Math.round((wrap(a) / TAU) * 65535) / 65535) * TAU;
  return v > Math.PI ? v - TAU : v;
}

export function decodeInput(data: Uint8Array): { viewLagSec: number; cmds: SeqCommand[] } | null {
  if (data.length < 7 || data[0] !== MSG_INPUT) return null;
  const r = new Reader(data);
  r.u8();
  const viewLagSec = r.u8() / 250;
  const count = r.u8();
  const first = r.u32();
  if (count > 32 || r.left < count * 4) return null;
  const cmds: SeqCommand[] = [];
  for (let i = 0; i < count; i++) {
    const b = r.u16();
    const a = (r.u16() / 65535) * TAU;
    cmds.push({
      seq: first + i,
      cmd: {
        moveDir: b & 1 ? -1 : b & 2 ? 1 : 0,
        jump: !!(b & 4),
        crouch: !!(b & 8),
        roll: !!(b & 16),
        aimAngle: a > Math.PI ? a - TAU : a,
        attackHeld: !!(b & 32),
        attackJustPressed: !!(b & 64),
        skills: [!!(b & 128), !!(b & 256)],
        skillEHeld: !!(b & 512),
      },
    });
  }
  return { viewLagSec, cmds };
}

// ---------------------------------------------------------------- fighter schema

const LACE = ['none', 'dash', 'yank'] as const;
const PUNCH = ['none', 'windup', 'punch'] as const;
const STOMP = ['none', 'trip', 'rising', 'diving', 'impact'] as const;
const MIMIC = MIMIC_SKILLS.map((m) => m.id);
const ZONES = ['head', 'torso', 'legs'] as const;

interface Field {
  key: string;
  def: number;
  get: (f: FighterState) => number;
  set: (f: FighterState, v: number) => void;
  /** Compact form for other players. Omitted means only the owner receives the field. */
  net?: { type: 'u8' | 'i8' | 'u16' | 'i16'; mul: number };
  /** How the client blends two snapshots. */
  blend?: 'lerp' | 'angle' | 'timer';
}

type NumKey = { [K in keyof FighterState]: FighterState[K] extends number ? K : never }[keyof FighterState];
type BoolKey = { [K in keyof FighterState]: FighterState[K] extends boolean ? K : never }[keyof FighterState];

function num(key: NumKey, def: number, net?: Field['net'], blend?: Field['blend']): Field {
  return {
    key,
    def,
    net,
    blend,
    get: (f) => f[key] as number,
    set: (f, v) => { (f as unknown as Record<string, number>)[key] = v; },
  };
}
function bool(key: BoolKey, def: 0 | 1, shared = false): Field {
  return {
    key,
    def,
    net: shared ? { type: 'u8', mul: 1 } : undefined,
    get: (f) => (f[key] ? 1 : 0),
    set: (f, v) => { (f as unknown as Record<string, boolean>)[key] = v > 0; },
  };
}
function custom(key: string, def: number, shared: boolean, get: Field['get'], set: Field['set']): Field {
  return { key, def, get, set, net: shared ? { type: 'u8', mul: 1 } : undefined };
}

const U8 = (mul: number) => ({ type: 'u8' as const, mul });
const FAST = U8(100); // up to 2.55 s in 10 ms steps
const MID = U8(50); // up to 5.1 s
const SLOW = U8(30); // up to 8.5 s

export const FIELDS: Field[] = [
  num('x', 0, { type: 'u16', mul: 16 }, 'lerp'),
  num('y', 0, { type: 'i16', mul: 16 }, 'lerp'),
  num('vx', 0, { type: 'i16', mul: 8 }, 'lerp'),
  num('vy', 0, { type: 'i16', mul: 8 }, 'lerp'),
  num('aimAngle', 0, { type: 'i16', mul: 10000 }, 'angle'),
  num('walkPhase', 0, undefined),
  custom('walkWrapped', 0, true, (f) => Math.round((wrap(f.walkPhase) / TAU) * 255), () => {}),
  custom('cls', 0, true, (f) => CLASS_ORDER.indexOf(f.cls), (f, v) => { f.cls = CLASS_ORDER[v] ?? 'sean'; }),
  num('hp', 0, U8(1)),
  num('maxHp', 0, U8(1)),
  num('shield', 0, U8(2)),
  custom('facing', 1, true, (f) => (f.facing > 0 ? 1 : 0), (f, v) => { f.facing = v ? 1 : -1; }),
  bool('grounded', 1, true),
  bool('crouching', 0, true),
  bool('rolling', 0, true),
  bool('charging', 0, true),
  bool('junECharging', 0, true),
  bool('ko', 0, true),
  num('rollTimer', 0, FAST, 'timer'),
  custom('rollDir', 1, true, (f) => (f.rollDir > 0 ? 1 : 0), (f, v) => { f.rollDir = v ? 1 : -1; }),
  num('swingAnimTimer', 0, FAST, 'timer'),
  num('swingMaxTime', 0.25, FAST),
  num('windupTimer', 0, FAST, 'timer'),
  num('chargeRatio', 0, U8(200), 'timer'),
  num('junEChargeRatio', 0, U8(200), 'timer'),
  num('seanSpinTimer', 0, FAST, 'timer'),
  num('seanLaptopHp', 5, U8(1)),
  num('seanLaptopReloadTimer', 0, FAST, 'timer'),
  num('seanLaptopReloadMax', 1.4, FAST),
  custom('seanLaptopKind', 0, true, (f) => LAPTOP_ORDER.indexOf(f.seanLaptopKind), (f, v) => { f.seanLaptopKind = LAPTOP_ORDER[v] ?? 'macbook'; }),
  num('andyFrenzyTimer', 0, MID, 'timer'),
  custom('andyLacePhase', 0, true, (f) => LACE.indexOf(f.andyLacePhase), (f, v) => { f.andyLacePhase = LACE[v] ?? 'none'; }),
  custom('ianAiSkillId', 0, true, (f) => MIMIC.indexOf(f.ianAiSkillId), (f, v) => {
    f.ianAiSkillId = MIMIC[v] ?? 'sean_q';
    f.ianAiMimicLabel = MIMIC_SKILLS[v]?.nameKo ?? '';
  }),
  num('ianMimicVisualTimer', 0, FAST, 'timer'),
  custom('ianMimicVisualSkill', 255, true, (f) => (f.ianMimicVisualSkill ? MIMIC.indexOf(f.ianMimicVisualSkill) : 255), (f, v) => { f.ianMimicVisualSkill = v === 255 ? null : MIMIC[v] ?? null; }),
  num('ianChopsticks', 20, U8(1)),
  num('ianReloadTimer', 0, FAST, 'timer'),
  custom('ianPunchPhase', 0, true, (f) => PUNCH.indexOf(f.ianPunchPhase), (f, v) => { f.ianPunchPhase = PUNCH[v] ?? 'none'; }),
  num('junQuadTimer', 0, SLOW, 'timer'),
  num('junBalls', 3, U8(1)),
  custom('mjStompPhase', 0, true, (f) => STOMP.indexOf(f.mjStompPhase), (f, v) => { f.mjStompPhase = STOMP[v] ?? 'none'; }),
  num('mjGrabTimer', 0, FAST, 'timer'),
  custom('mjGrabbedById', 255, true, (f) => slotOf(f.mjGrabbedById), (f, v) => { f.mjGrabbedById = idOrNull(v); }),
  num('knockedDownTimer', 0, FAST, 'timer'),
  num('slowedTimer', 0, MID, 'timer'),
  num('lacesTiedTimer', 0, MID, 'timer'),
  num('concussedTimer', 0, MID, 'timer'),
  num('invulnTimer', 0, FAST, 'timer'),
  num('hitFlashTimer', 0, FAST, 'timer'),
  num('hitTilt', 0, { type: 'i8', mul: 120 }, 'lerp'),
  num('scaleX', 1, U8(100), 'lerp'),
  num('scaleY', 1, U8(100), 'lerp'),
  num('koAngle', 0, { type: 'i8', mul: 60 }, 'lerp'),
  ...ZONES.map((z): Field => ({
    key: `inj_${z}`,
    def: 0,
    net: { type: 'u8', mul: 200 },
    get: (f) => f.injuries[z],
    set: (f, v) => { f.injuries[z] = v; },
  })),
  // Owner only: everything prediction and the HUD need.
  num('rollCooldown', 0),
  num('coyoteTimer', 0),
  num('jumpBufferTimer', 0),
  num('dropThroughTimer', 0),
  num('attackCooldown', 0),
  num('pendingSwingPower', 1),
  custom('cd0', 0, false, (f) => f.skillCooldowns[0], (f, v) => { f.skillCooldowns[0] = v; }),
  custom('cd1', 0, false, (f) => f.skillCooldowns[1], (f, v) => { f.skillCooldowns[1] = v; }),
  custom('du0', 0, false, (f) => f.skillDurations[0], (f, v) => { f.skillDurations[0] = v; }),
  custom('du1', 0, false, (f) => f.skillDurations[1], (f, v) => { f.skillDurations[1] = v; }),
  num('andyLaceTimer', 0),
  bool('andyLaceHasHit', 0),
  num('ianPunchTimer', 0),
  bool('ianPunchHitDone', 0),
  num('junBallRechargeTimer', 0),
  num('mjStompTimer', 0),
  num('stunTimer', 0),
  num('speedBoostTimer', 0),
  bool('prevAttackHeld', 0),
  num('koTimer', 0),
];

const SHARED = FIELDS.filter((f) => f.net);
const OWNED = FIELDS.filter((f) => f.key !== 'walkWrapped');
const SHARED_MASK = Math.ceil(SHARED.length / 8);
const OWNED_MASK = Math.ceil(OWNED.length / 8);

function quant(field: Field, v: number): number {
  const { type, mul } = field.net!;
  const q = Math.round(v * mul);
  if (type === 'u8') {
    // Never round a running timer down to "finished".
    if (q === 0 && v > 0 && field.blend === 'timer') return 1;
    return clamp(q, 0, 255);
  }
  if (type === 'i8') return clamp(q, -127, 127);
  if (type === 'u16') return clamp(q, 0, 65535);
  return clamp(q, -32767, 32767);
}

function writeShared(w: Writer, f: FighterState) {
  const mask = w.gap(SHARED_MASK);
  for (let i = 0; i < SHARED.length; i++) {
    const fd = SHARED[i];
    const q = quant(fd, fd.get(f));
    if (q === quant(fd, fd.def)) continue;
    w.setBit(mask, i);
    w[fd.net!.type](q);
  }
}

function readShared(r: Reader, f: FighterState) {
  const mask = r.bytes(SHARED_MASK);
  for (let i = 0; i < SHARED.length; i++) {
    const fd = SHARED[i];
    const v = mask[i >> 3] & (1 << (i & 7)) ? r[fd.net!.type]() / fd.net!.mul : fd.def;
    if (fd.key === 'walkWrapped') f.walkPhase = (v / 255) * TAU;
    else fd.set(f, v);
  }
}

function writeOwned(w: Writer, f: FighterState) {
  const mask = w.gap(OWNED_MASK);
  for (let i = 0; i < OWNED.length; i++) {
    const v = OWNED[i].get(f);
    if (v === OWNED[i].def) continue;
    w.setBit(mask, i);
    w.f32(v);
  }
}

function readOwned(r: Reader, f: FighterState) {
  const mask = r.bytes(OWNED_MASK);
  for (let i = 0; i < OWNED.length; i++) {
    OWNED[i].set(f, mask[i >> 3] & (1 << (i & 7)) ? r.f32() : OWNED[i].def);
  }
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * k;
}

/** Fills `out` with the state between two snapshots. `out` keeps its identity between frames. */
export function blendFighter(out: FighterState, a: FighterState, b: FighterState, k: number) {
  const jumped = Math.hypot(b.x - a.x, b.y - a.y) > 260 || a.ko !== b.ko;
  const from = jumped ? b : a;
  for (const fd of SHARED) {
    if (fd.key === 'walkWrapped') continue;
    const va = fd.get(from);
    const vb = fd.get(b);
    let v = k < 0.5 ? va : vb;
    if (fd.blend === 'lerp') v = lerp(va, vb, k);
    else if (fd.blend === 'angle') v = lerpAngle(va, vb, k);
    // A timer counts down smoothly, but one that was just restarted must not sweep backwards.
    else if (fd.blend === 'timer') v = Math.abs(vb - va) < 0.2 ? lerp(va, vb, k) : vb;
    fd.set(out, v);
  }
  out.walkPhase = lerpAngle(from.walkPhase, b.walkPhase, k);
}

// ---------------------------------------------------------------- events

const EV = [
  'melee_swing', 'melee_impact', 'hit', 'skill_sound', 'roll_jump', 'crate_break', 'pickup', 'round_horn',
  'particle', 'callout', 'keycaps', 'sparks', 'impact_burst', 'dust', 'concussion_stars', 'crate_shatter', 'laptop_shatter',
] as const;

type Packed = Array<number | string>;
const r0 = Math.round;

function packEvent(e: SimEvent): Packed {
  const head: Packed = [EV.indexOf(e.type), r0(e.at?.x ?? 0), r0(e.at?.y ?? 0), slotOf(e.by)];
  switch (e.type) {
    case 'melee_swing': return [...head, CLASS_ORDER.indexOf(e.cls), r0(e.power * 100)];
    case 'melee_impact': return [...head, CLASS_ORDER.indexOf(e.cls), e.heavy ? 1 : 0];
    case 'hit': return [...head, e.heavy ? 1 : 0];
    case 'skill_sound': return [...head, e.kind];
    case 'roll_jump': return [...head, e.isRoll ? 1 : 0];
    case 'round_horn': return [...head, e.victory ? 1 : 0];
    case 'particle': return [...head, r0(e.particle.x), r0(e.particle.y), e.particle.size, e.particle.color, e.particle.maxLife];
    case 'callout': return [...head, r0(e.x), r0(e.y), e.text, e.color, e.scale, slotOf(e.to)];
    case 'keycaps': return [...head, r0(e.x), r0(e.y), e.count];
    case 'dust': return [...head, r0(e.x), r0(e.y), e.count];
    case 'sparks': return [...head, r0(e.x), r0(e.y), e.color, e.count];
    case 'impact_burst': return [...head, r0(e.x), r0(e.y), e.pushDir, e.count];
    case 'concussion_stars':
    case 'laptop_shatter': return [...head, r0(e.x), r0(e.y)];
    case 'crate_shatter': return [...head, r0(e.crate.x), r0(e.crate.y), e.crate.w, e.crate.h, e.crate.kind];
    default: return head;
  }
}

function unpackEvent(p: Packed): SimEvent | null {
  const type = EV[p[0] as number];
  if (!type) return null;
  const at = { x: p[1] as number, y: p[2] as number };
  const by = idOrNull(p[3] as number) ?? undefined;
  const a = p.slice(4);
  const n = (i: number) => Number(a[i]);
  const s = (i: number) => String(a[i]);
  switch (type) {
    case 'melee_swing': return { type, at, by, cls: CLASS_ORDER[n(0)], power: n(1) / 100 };
    case 'melee_impact': return { type, at, by, cls: CLASS_ORDER[n(0)], heavy: n(1) > 0 };
    case 'hit': return { type, at, by, heavy: n(0) > 0 };
    case 'skill_sound': return { type, at, by, kind: s(0) };
    case 'roll_jump': return { type, at, by, isRoll: n(0) > 0 };
    case 'round_horn': return { type, at, by, victory: n(0) > 0 };
    case 'particle':
      return {
        type, at, by,
        particle: { x: n(0), y: n(1), vx: 0, vy: 0, size: n(2), color: s(3), alpha: 0.85, maxLife: n(4), gravity: 0, bounce: false, spin: 0, kind: 'ring' },
      };
    case 'callout': return { type, at, by, x: n(0), y: n(1), text: s(2), color: s(3), scale: n(4), to: idOrNull(n(5)) ?? undefined };
    case 'keycaps': return { type, at, by, x: n(0), y: n(1), count: n(2) };
    case 'dust': return { type, at, by, x: n(0), y: n(1), count: n(2) };
    case 'sparks': return { type, at, by, x: n(0), y: n(1), color: s(2), count: n(3) };
    case 'impact_burst': return { type, at, by, x: n(0), y: n(1), pushDir: n(2), count: n(3) };
    case 'concussion_stars':
    case 'laptop_shatter': return { type, at, by, x: n(0), y: n(1) };
    case 'crate_shatter':
      return {
        type, at, by,
        crate: { id: '', x: n(0), y: n(1), w: n(2), h: n(3), hp: 0, maxHp: 1, destroyed: true, kind: s(4) as 'desk' },
      };
    case 'crate_break':
    case 'pickup': return { type, at, by };
  }
}

// ---------------------------------------------------------------- snapshots

const SUPPLY: SupplyKind[] = ['medkit', 'shield', 'cooldown', 'speed'];
const PROJ: Projectile['kind'][] = ['laptop', 'golf_ball', 'chopstick'];
const utf8 = new TextEncoder();
const utf8d = new TextDecoder();

export interface SnapFighter {
  slot: number;
  state: FighterState;
  kos: number;
  deaths: number;
  streak: number;
}

export interface SnapProjectile {
  slot: number;
  gen: number;
  kind: Projectile['kind'];
  laptop: number;
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Snapshot {
  tick: number;
  ack: number;
  timeLeft: number;
  countdown: number;
  respawn: number;
  captureOwner: FighterId | null;
  captureBy: FighterId | null;
  captureProgress: number;
  fighters: SnapFighter[];
  projectiles: SnapProjectile[];
  pickups: Array<{ x: number; y: number; kind: SupplyKind; isAirdrop: boolean; active: boolean }>;
  crateHp: number[];
  barrelHp: number[];
  self: FighterState | null;
  events: SimEvent[];
  kos: KoRecord[];
}

export interface ProjectileGens {
  gen: number[];
  wasActive: boolean[];
}

/** Part of a snapshot that is identical for everyone. Built once, then reused for all 11 players. */
export function encodeSharedSnapshot(
  sim: BrawlSimulation,
  gens: ProjectileGens,
  events: SimEvent[],
  kos: KoRecord[],
): Uint8Array {
  const w = new Writer();
  w.u16(clamp(Math.ceil(sim.timeLeft * 10), 0, 65535));
  w.u8(clamp(Math.ceil(sim.countdown * 50), 0, 255));
  w.u8(slotOf(sim.captureOwner));
  w.u8(slotOf(sim.captureBy));
  w.u8(Math.round(sim.captureProgress));

  w.u8(sim.fighters.length);
  for (const f of sim.fighters) {
    const e = sim.entries.get(f.id);
    w.u8(slotOf(f.id));
    w.u8(clamp(e?.kos ?? 0, 0, 255));
    w.u8(clamp(e?.deaths ?? 0, 0, 255));
    w.u8(clamp(e?.streak ?? 0, 0, 255));
    writeShared(w, f);
  }

  const active: number[] = [];
  sim.projectiles.forEach((p, i) => { if (p.active) active.push(i); });
  w.u8(active.length);
  for (const i of active) {
    const p = sim.projectiles[i];
    w.u8(i);
    w.u8(gens.gen[i] ?? 0);
    w.u8(PROJ.indexOf(p.kind) | (Math.max(0, LAPTOP_ORDER.indexOf(p.laptopKind ?? 'macbook')) << 4));
    w.u8(slotOf(p.ownerId));
    w.i16(clamp(Math.round(p.x * 8), -32767, 32767));
    w.i16(clamp(Math.round(p.y * 8), -32767, 32767));
    w.i16(clamp(Math.round(p.vx * 8), -32767, 32767));
    w.i16(clamp(Math.round(p.vy * 8), -32767, 32767));
  }

  const pk = sim.pickups.filter((p) => p.active).slice(0, 40);
  w.u8(pk.length);
  for (const p of pk) {
    w.u16(clamp(Math.round(p.x), 0, 65535));
    w.i16(Math.round(p.y));
    w.u8(SUPPLY.indexOf(p.kind) | (p.isAirdrop ? 16 : 0));
  }
  w.u8(sim.crates.length);
  for (const c of sim.crates) w.u8(c.destroyed ? 0 : clamp(Math.ceil((c.hp / c.maxHp) * 200), 1, 200));
  w.u8(sim.barrels.length);
  for (const b of sim.barrels) w.u8(b.exploded ? 0 : clamp(Math.ceil((b.hp / b.maxHp) * 200), 1, 200));

  w.u8(kos.length);
  for (const k of kos) { w.u8(slotOf(k.killer)); w.u8(slotOf(k.victim)); w.u8(clamp(k.streak, 0, 255)); }

  const json = utf8.encode(events.length ? JSON.stringify(events.slice(0, 160).map(packEvent)) : '');
  w.u16(json.length);
  w.bytes(json);
  return w.done();
}

export function encodeSnapshot(
  sim: BrawlSimulation,
  shared: Uint8Array,
  selfId: FighterId,
  ack: number,
): Uint8Array {
  const w = new Writer();
  w.u8(MSG_SNAPSHOT);
  w.u32(sim.tick);
  w.u32(ack);
  const self = sim.fighters.find((f) => f.id === selfId);
  w.u8(clamp(Math.ceil((sim.entries.get(selfId)?.respawnTimer ?? 0) * 50), 0, 255));
  w.u8(self ? slotOf(selfId) : 255);
  if (self) writeOwned(w, self);
  w.bytes(shared);
  return w.done();
}

export function decodeSnapshot(data: Uint8Array, make: () => FighterState): Snapshot {
  const r = new Reader(data);
  r.u8();
  const tick = r.u32();
  const ack = r.u32();
  const respawn = r.u8() / 50;
  const selfSlot = r.u8();
  let self: FighterState | null = null;
  if (selfSlot !== 255) {
    self = make();
    self.id = fid(selfSlot);
    readOwned(r, self);
  }
  const timeLeft = r.u16() / 10;
  const countdown = r.u8() / 50;
  const captureOwner = idOrNull(r.u8());
  const captureBy = idOrNull(r.u8());
  const captureProgress = r.u8();

  const fighters: SnapFighter[] = [];
  for (let n = r.u8(); n > 0; n--) {
    const slot = r.u8();
    const kos = r.u8();
    const deaths = r.u8();
    const streak = r.u8();
    const state = make();
    state.id = fid(slot);
    readShared(r, state);
    fighters.push({ slot, state, kos, deaths, streak });
  }
  const projectiles: SnapProjectile[] = [];
  for (let n = r.u8(); n > 0; n--) {
    const slot = r.u8();
    const gen = r.u8();
    const k = r.u8();
    projectiles.push({
      slot, gen, kind: PROJ[k & 15], laptop: k >> 4, owner: r.u8(),
      x: r.i16() / 8, y: r.i16() / 8, vx: r.i16() / 8, vy: r.i16() / 8,
    });
  }
  const pickups: Snapshot['pickups'] = [];
  for (let n = r.u8(); n > 0; n--) {
    const x = r.u16();
    const y = r.i16();
    const k = r.u8();
    pickups.push({ x, y, kind: SUPPLY[k & 15], isAirdrop: (k & 16) > 0, active: true });
  }
  const crateHp: number[] = [];
  for (let n = r.u8(); n > 0; n--) crateHp.push(r.u8() / 200);
  const barrelHp: number[] = [];
  for (let n = r.u8(); n > 0; n--) barrelHp.push(r.u8() / 200);
  const kos: KoRecord[] = [];
  for (let n = r.u8(); n > 0; n--) {
    const killer = idOrNull(r.u8());
    const victim = fid(r.u8());
    kos.push({ killer, victim, streak: r.u8() });
  }
  const len = r.u16();
  const events = len
    ? (JSON.parse(utf8d.decode(r.bytes(len))) as Packed[]).map(unpackEvent).filter((e): e is SimEvent => e !== null)
    : [];
  return {
    tick, ack, respawn, timeLeft, countdown, captureOwner, captureBy, captureProgress,
    fighters, projectiles, pickups, crateHp, barrelHp, self, kos, events,
  };
}

/** Copies the owner-visible fields, used to reset prediction to what the server said. */
export function copyOwned(to: FighterState, from: FighterState) {
  for (const fd of OWNED) fd.set(to, fd.get(from));
  to.id = from.id;
}
