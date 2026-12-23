import type { IncomingMessage, Server } from 'node:http';
import { randomInt } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { TICK_DT } from '../src/game2d/brawl.ts';
import { PROTOCOL_VERSION, decodeInput, type ClientMsg, type ServerMsg } from '../src/net/protocol.ts';
import { Room, cleanName, type Conn, type Seat } from './room.ts';

const MAX_ROOMS = 40;
const EMPTY_ROOM_SEC = 60;
const HEARTBEAT_MS = 10_000;
const MAX_MSGS_PER_SEC = 120;
/** A whole class sits behind one school IP, so this is a flood guard, not a player limit. */
const MAX_CONNS_PER_IP = 80;
// No 0/O, 1/I/L: codes are read out loud across a classroom.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class GameServer {
  public readonly rooms = new Map<string, Room>();
  private wss: WebSocketServer;
  private timer: NodeJS.Timeout | undefined;
  private closed = false;
  private beat: NodeJS.Timeout;
  private perIp = new Map<string, number>();
  private last = performance.now();
  private acc = 0;

  constructor(server: Server, path = '/ws') {
    this.wss = new WebSocketServer({ server, path, maxPayload: 4096, perMessageDeflate: false });
    this.wss.on('connection', (ws, req) => this.accept(ws, req));
    this.loop();
    this.beat = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
  }

  private loop() {
    const now = performance.now();
    this.acc += Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    while (this.acc >= TICK_DT) {
      this.acc -= TICK_DT;
      for (const [code, room] of this.rooms) {
        try {
          room.tick();
        } catch (err) {
          // One broken match must not take the other rooms down.
          console.error(`room ${code} failed`, err);
          room.backToLobby(null);
        }
        if (room.emptyFor > EMPTY_ROOM_SEC) this.rooms.delete(code);
      }
    }
    // Sleep until the next tick is due. An empty server barely wakes at all.
    const wait = this.rooms.size === 0 ? 100 : Math.max(1, (TICK_DT - this.acc) * 1000);
    if (!this.closed) this.timer = setTimeout(() => this.loop(), wait);
  }

  private heartbeat() {
    for (const ws of this.wss.clients as Set<WebSocket & { alive?: boolean }>) {
      if (ws.alive === false) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
      ws.ping();
    }
    for (const room of this.rooms.values()) if (room.phase !== 'match') room.broadcastRoom();
  }

  private newRoom(): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    let code = '';
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code);
    this.rooms.set(code, room);
    return room;
  }

  private accept(ws: WebSocket & { alive?: boolean }, req: IncomingMessage) {
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    const ip = fwd || req.socket.remoteAddress || '?';
    const open = (this.perIp.get(ip) ?? 0) + 1;
    if (open > MAX_CONNS_PER_IP) {
      ws.close(1013, 'busy');
      return;
    }
    this.perIp.set(ip, open);
    req.socket.setNoDelay(true);

    let room: Room | null = null;
    let seat: Seat | null = null;
    let budget = MAX_MSGS_PER_SEC;
    let budgetAt = performance.now();
    ws.alive = true;

    const conn: Conn = {
      sendJson: (m: ServerMsg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
      sendBinary: (d) => { if (ws.readyState === ws.OPEN) ws.send(d, { binary: true }); },
      backlog: () => ws.bufferedAmount,
      close: () => ws.close(1000),
    };

    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      const left = (this.perIp.get(ip) ?? 1) - 1;
      if (left <= 0) this.perIp.delete(ip);
      else this.perIp.set(ip, left);
      if (room && seat) room.disconnect(seat, conn);
    });

    ws.on('message', (raw, isBinary) => {
      ws.alive = true;
      const now = performance.now();
      budget = Math.min(MAX_MSGS_PER_SEC, budget + ((now - budgetAt) / 1000) * MAX_MSGS_PER_SEC);
      budgetAt = now;
      if (budget < 1) return;
      budget--;

      const buf = raw as Buffer;
      if (isBinary) {
        if (!room || !seat) return;
        const input = decodeInput(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
        if (input) room.input(seat, input.cmds, input.viewLagSec);
        return;
      }

      let msg: ClientMsg;
      try {
        msg = JSON.parse(buf.toString('utf8')) as ClientMsg;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.t === 'join') {
        if (seat) return;
        if (msg.v !== PROTOCOL_VERSION) return conn.sendJson({ t: 'error', code: 'version' });
        const code = msg.room ? String(msg.room).toUpperCase().slice(0, 8) : null;
        const target = code ? this.rooms.get(code) ?? null : this.newRoom();
        if (!target) return conn.sendJson({ t: 'error', code: code ? 'notfound' : 'busy' });
        const s = target.join(conn, cleanName(msg.name), msg.cls, typeof msg.token === 'string' ? msg.token : undefined);
        if (!s) return conn.sendJson({ t: 'error', code: 'full' });
        room = target;
        seat = s;
        return;
      }
      if (msg.t === 'ping') {
        conn.sendJson({ t: 'pong', c: Number(msg.c) || 0 });
        if (room && seat) room.setPing(seat, Number(msg.rtt));
        return;
      }
      if (!room || !seat) return;
      switch (msg.t) {
        case 'cls': room.setClass(seat, msg.cls); break;
        case 'settings': room.updateSettings(seat, msg.settings ?? {}); break;
        case 'start': room.start(seat); break;
        case 'lobby': room.backToLobby(seat); break;
        case 'kick': room.kick(seat, Number(msg.slot)); break;
        case 'leave': {
          const r = room;
          const s = seat;
          room = null;
          seat = null;
          r.leave(s);
          break;
        }
      }
    });
  }

  public stats() {
    let players = 0;
    for (const r of this.rooms.values()) players += r.humans;
    return { rooms: this.rooms.size, players };
  }

  public close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.beat);
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }
}
