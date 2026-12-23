import { randomBytes } from 'node:crypto';
import {
  BrawlSimulation,
  MAX_PLAYERS,
  TICK_DT,
  neutralCommand,
  type BrawlRank,
  type KoRecord,
} from '../src/game2d/brawl.ts';
import { ARENA_ORDER, CLASS_ORDER } from '../src/game2d/rules.ts';
import type { FighterClass, FighterCommandInput, FighterId, SimEvent } from '../src/game2d/types.ts';
import {
  SNAPSHOT_EVERY_TICKS,
  encodeSharedSnapshot,
  encodeSnapshot,
  fid,
  type RoomPhase,
  type RoomSettings,
  type RoomView,
  type SeqCommand,
  type ServerMsg,
} from '../src/net/protocol.ts';

/** How long a dropped player keeps their seat and score. */
export const RECONNECT_GRACE_SEC = 30;
const RESULTS_SEC = 45;
const MAX_QUEUE = 24;
const BOT_NAMES = ['철수봇', '영희봇', '민수봇', '지우봇', '하루봇', '콩이봇', '두부봇', '감자봇', '라면봇', '떡볶봇', '젤리봇'];

export interface Conn {
  sendJson(msg: ServerMsg): void;
  sendBinary(data: Uint8Array): void;
  /** Bytes still waiting to leave the server. A slow phone must not build an endless backlog. */
  backlog(): number;
  close(): void;
}

interface Seat {
  slot: number;
  token: string;
  name: string;
  cls: FighterClass;
  isBot: boolean;
  conn: Conn | null;
  goneFor: number;
  ping: number;
  queue: SeqCommand[];
  lastSeq: number;
  lastCmd: FighterCommandInput;
  starved: number;
}

export function cleanName(raw: unknown): string {
  const s = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...s].slice(0, 10).join('') || '친구';
}

export class Room {
  public phase: RoomPhase = 'lobby';
  public settings: RoomSettings = {
    arenaId: 'wms_courtyard',
    minutes: 3,
    fillBots: true,
    difficulty: 'normal',
  };
  public emptyFor = 0;
  private seats: Seat[] = [];
  private hostSlot = -1;
  private sim: BrawlSimulation | null = null;
  private gens = { gen: [] as number[], wasActive: [] as boolean[] };
  private pendingEvents: SimEvent[] = [];
  private pendingKos: KoRecord[] = [];
  private results: BrawlRank[] = [];
  private resultsTimer = 0;

  constructor(public readonly code: string) {}

  get humans(): number {
    return this.seats.filter((s) => !s.isBot).length;
  }

  // ---- Joining and leaving ----

  public join(conn: Conn, name: string, cls: FighterClass, token?: string): Seat | null {
    const back = token ? this.seats.find((s) => !s.isBot && s.token === token) : undefined;
    if (back) {
      if (back.conn && back.conn !== conn) back.conn.close();
      back.conn = conn;
      back.goneFor = 0;
      this.resetInput(back);
      this.welcome(back);
      return back;
    }
    if (this.humans >= MAX_PLAYERS) return null;
    if (this.seats.length >= MAX_PLAYERS) {
      // A person always beats a bot to a seat.
      const bot = [...this.seats].reverse().find((s) => s.isBot);
      if (bot) this.dropSeat(bot);
    }
    let slot = 0;
    while (this.seats.some((s) => s.slot === slot)) slot++;
    const seat: Seat = {
      slot,
      token: randomBytes(12).toString('hex'),
      name: this.uniqueName(name),
      cls: CLASS_ORDER.includes(cls) ? cls : 'sean',
      isBot: false,
      conn,
      goneFor: 0,
      ping: 0,
      queue: [],
      lastSeq: 0,
      lastCmd: neutralCommand(),
      starved: 0,
    };
    this.seats.push(seat);
    this.seats.sort((a, b) => a.slot - b.slot);
    if (!this.seats.some((s) => s.slot === this.hostSlot && s.conn)) this.hostSlot = slot;
    if (this.phase === 'match') this.sim?.addFighter(fid(slot), seat.cls, false);
    this.welcome(seat);
    return seat;
  }

  private resetInput(seat: Seat) {
    seat.queue = [];
    seat.lastSeq = 0;
    seat.lastCmd = neutralCommand();
    seat.starved = 0;
  }

  private welcome(seat: Seat) {
    this.emptyFor = 0;
    seat.conn?.sendJson({ t: 'joined', slot: seat.slot, token: seat.token, code: this.code });
    this.broadcastRoom();
    if (this.phase === 'results') seat.conn?.sendJson({ t: 'results', ranking: this.results });
  }

  private uniqueName(name: string): string {
    const taken = new Set(this.seats.map((s) => s.name));
    if (!taken.has(name)) return name;
    for (let i = 2; ; i++) {
      const n = `${[...name].slice(0, 8).join('')}${i}`;
      if (!taken.has(n)) return n;
    }
  }

  public disconnect(seat: Seat, conn: Conn) {
    if (seat.conn !== conn) return; // Already replaced by a newer connection.
    seat.conn = null;
    seat.goneFor = 0;
    this.resetInput(seat);
    if (this.phase === 'lobby') this.dropSeat(seat);
    this.passHost();
    this.broadcastRoom();
  }

  public leave(seat: Seat) {
    seat.conn = null;
    this.dropSeat(seat);
    this.passHost();
    this.broadcastRoom();
  }

  private dropSeat(seat: Seat) {
    this.seats = this.seats.filter((s) => s !== seat);
    this.sim?.removeFighter(fid(seat.slot));
  }

  private passHost() {
    const host = this.seats.find((s) => s.slot === this.hostSlot);
    if (host?.conn) return;
    const next = this.seats.find((s) => s.conn);
    if (next) this.hostSlot = next.slot;
  }

  // ---- Lobby ----

  public isHost(seat: Seat): boolean {
    return seat.slot === this.hostSlot;
  }

  public setClass(seat: Seat, cls: FighterClass) {
    if (!CLASS_ORDER.includes(cls)) return;
    seat.cls = cls;
    this.sim?.setClass(fid(seat.slot), cls);
    this.broadcastRoom();
  }

  public updateSettings(seat: Seat, patch: Partial<RoomSettings>) {
    if (!this.isHost(seat) || this.phase === 'match') return;
    const s = this.settings;
    if (patch.arenaId && ARENA_ORDER.includes(patch.arenaId)) s.arenaId = patch.arenaId;
    if (patch.minutes && [2, 3, 5].includes(patch.minutes)) s.minutes = patch.minutes;
    if (typeof patch.fillBots === 'boolean') s.fillBots = patch.fillBots;
    if (patch.difficulty && ['easy', 'normal', 'hard'].includes(patch.difficulty)) s.difficulty = patch.difficulty;
    this.broadcastRoom();
  }

  public kick(seat: Seat, slot: number) {
    if (!this.isHost(seat) || slot === seat.slot) return;
    const target = this.seats.find((s) => s.slot === slot && !s.isBot);
    if (!target) return;
    const conn = target.conn;
    target.conn = null;
    this.dropSeat(target);
    conn?.sendJson({ t: 'error', code: 'kicked' });
    conn?.close();
    this.broadcastRoom();
  }

  public start(seat: Seat) {
    if (!this.isHost(seat) || this.phase === 'match') return;
    this.seats = this.seats.filter((s) => !s.isBot && s.conn);
    if (this.settings.fillBots) {
      const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
      for (let slot = 0; slot < MAX_PLAYERS; slot++) {
        if (this.seats.some((s) => s.slot === slot)) continue;
        this.seats.push({
          slot,
          token: '',
          name: names.pop() ?? '봇',
          cls: CLASS_ORDER[Math.floor(Math.random() * CLASS_ORDER.length)],
          isBot: true,
          conn: null,
          goneFor: 0,
          ping: 0,
          queue: [],
          lastSeq: 0,
          lastCmd: neutralCommand(),
          starved: 0,
        });
      }
      this.seats.sort((a, b) => a.slot - b.slot);
    }
    const cfg = {
      arenaId: this.settings.arenaId,
      minutes: this.settings.minutes,
      difficulty: this.settings.difficulty,
    };
    this.sim = new BrawlSimulation(cfg);
    for (const s of this.seats) {
      this.resetInput(s);
      this.sim.addFighter(fid(s.slot), s.cls, s.isBot);
    }
    this.gens = { gen: [], wasActive: [] };
    this.pendingEvents = [];
    this.pendingKos = [];
    this.phase = 'match';
    this.broadcastRoom();
  }

  public backToLobby(seat: Seat | null) {
    if (seat && !this.isHost(seat)) return;
    if (this.phase === 'lobby') return;
    this.phase = 'lobby';
    this.sim = null;
    this.seats = this.seats.filter((s) => !s.isBot && s.conn);
    this.passHost();
    this.broadcastRoom();
  }

  // ---- Input ----

  public input(seat: Seat, cmds: SeqCommand[], viewLagSec: number) {
    if (this.phase !== 'match' || !this.sim) return;
    this.sim.viewLag.set(fid(seat.slot), viewLagSec);
    const newest = seat.queue.length ? seat.queue[seat.queue.length - 1].seq : seat.lastSeq;
    for (const c of cmds) if (c.seq > newest) seat.queue.push(c);
    if (seat.queue.length > MAX_QUEUE) seat.queue.splice(0, seat.queue.length - MAX_QUEUE);
  }

  /** One command per tick. If a burst arrives late, two are merged so lag drains instead of piling up. */
  private nextCommand(seat: Seat): FighterCommandInput {
    const first = seat.queue.shift();
    if (!first) {
      seat.starved++;
      // Bridge short gaps with the last held keys, then stand still.
      const c = seat.lastCmd;
      return seat.starved > 15
        ? neutralCommand(c.aimAngle)
        : { ...c, jump: false, roll: false, attackJustPressed: false, skills: [false, false] };
    }
    seat.starved = 0;
    let { seq, cmd } = first;
    if (seat.queue.length > 5) {
      const b = seat.queue.shift()!;
      seq = b.seq;
      cmd = {
        ...b.cmd,
        jump: cmd.jump || b.cmd.jump,
        roll: cmd.roll || b.cmd.roll,
        attackHeld: cmd.attackHeld || b.cmd.attackHeld,
        attackJustPressed: cmd.attackJustPressed || b.cmd.attackJustPressed,
        skills: [cmd.skills[0] || b.cmd.skills[0], cmd.skills[1] || b.cmd.skills[1]],
      };
    }
    seat.lastSeq = seq;
    seat.lastCmd = cmd;
    return cmd;
  }

  // ---- Clock ----

  public tick() {
    let changed = false;
    for (const s of [...this.seats]) {
      if (s.isBot || s.conn) continue;
      s.goneFor += TICK_DT;
      if (s.goneFor > RECONNECT_GRACE_SEC) {
        this.dropSeat(s);
        changed = true;
      }
    }
    if (changed) {
      this.passHost();
      this.broadcastRoom();
    }
    this.emptyFor = this.seats.some((s) => s.conn) ? 0 : this.emptyFor + TICK_DT;

    if (this.phase === 'results') {
      this.resultsTimer -= TICK_DT;
      if (this.resultsTimer <= 0) this.backToLobby(null);
      return;
    }
    const sim = this.sim;
    if (this.phase !== 'match' || !sim || this.emptyFor > 0) return;

    const cmds = new Map<FighterId, FighterCommandInput>();
    for (const s of this.seats) if (!s.isBot) cmds.set(fid(s.slot), this.nextCommand(s));
    sim.stepMatch(cmds);
    this.pendingEvents.push(...sim.drainEvents());
    this.pendingKos.push(...sim.drainKos());
    sim.projectiles.forEach((p, i) => {
      if (p.active && !this.gens.wasActive[i]) this.gens.gen[i] = ((this.gens.gen[i] ?? 0) + 1) & 255;
      this.gens.wasActive[i] = p.active;
    });

    if (sim.tick % SNAPSHOT_EVERY_TICKS === 0 || sim.over) this.broadcastSnapshot(sim);

    if (sim.over) {
      this.results = sim.ranking();
      this.phase = 'results';
      this.resultsTimer = RESULTS_SEC;
      for (const s of this.seats) s.conn?.sendJson({ t: 'results', ranking: this.results });
      this.broadcastRoom();
    }
  }

  private broadcastSnapshot(sim: BrawlSimulation) {
    const shared = encodeSharedSnapshot(sim, this.gens, this.pendingEvents, this.pendingKos);
    this.pendingEvents = [];
    this.pendingKos = [];
    for (const s of this.seats) {
      if (!s.conn || s.conn.backlog() > 48_000) continue;
      s.conn.sendBinary(encodeSnapshot(sim, shared, fid(s.slot), s.lastSeq));
    }
  }

  // ---- Views ----

  public setPing(seat: Seat, ms: number) {
    seat.ping = Math.max(0, Math.min(999, Math.round(ms) || 0));
  }

  public view(): RoomView {
    return {
      code: this.code,
      phase: this.phase,
      settings: { ...this.settings },
      players: this.seats.map((s) => ({
        slot: s.slot,
        name: s.name,
        cls: s.cls,
        isBot: s.isBot,
        isHost: s.slot === this.hostSlot,
        online: s.isBot || s.conn !== null,
        ping: s.ping,
      })),
    };
  }

  public broadcastRoom() {
    const room = this.view();
    for (const s of this.seats) s.conn?.sendJson({ t: 'room', room });
  }
}

export type { Seat };
