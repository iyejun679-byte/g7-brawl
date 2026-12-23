import type { FighterClass } from '../game2d/types.ts';
import type { BrawlRank } from '../game2d/brawl.ts';
import {
  MSG_SNAPSHOT,
  PROTOCOL_VERSION,
  type ClientMsg,
  type JoinError,
  type RoomView,
  type ServerMsg,
} from './protocol.ts';

export type LinkState = 'idle' | 'connecting' | 'joined' | 'reconnecting';

export interface NetHandlers {
  onLink: (s: LinkState) => void;
  onRoom: (r: RoomView) => void;
  onResults: (r: BrawlRank[]) => void;
  onError: (code: JoinError | 'offline') => void;
  onSnapshot: (data: Uint8Array) => void;
}

const SEAT_KEY = 'g7-seat';

function loadSeat(): { code: string; token: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem(SEAT_KEY) ?? 'null');
  } catch {
    return null;
  }
}
function saveSeat(v: { code: string; token: string } | null) {
  try {
    if (v) sessionStorage.setItem(SEAT_KEY, JSON.stringify(v));
    else sessionStorage.removeItem(SEAT_KEY);
  } catch {
    // Private windows may refuse storage. Playing still works, only refresh-to-rejoin is lost.
  }
}

/** Keeps one WebSocket alive, rejoins the same seat after a drop, and measures the round trip. */
export class NetClient {
  public slot = -1;
  public rtt = 0;
  public link: LinkState = 'idle';
  private ws: WebSocket | null = null;
  private want: { room: string | null; name: string; cls: FighterClass } | null = null;
  private token: string | undefined;
  private tries = 0;
  private retry = 0;
  private pinger = 0;
  private lastHeard = 0;

  constructor(private h: NetHandlers) {}

  /** Joins a room by code, or opens a new one when `room` is null. */
  public join(room: string | null, name: string, cls: FighterClass) {
    this.stop();
    const seat = loadSeat();
    this.token = room && seat?.code === room ? seat.token : undefined;
    this.want = { room, name, cls };
    this.tries = 0;
    this.open('connecting');
  }

  private setLink(s: LinkState) {
    this.link = s;
    this.h.onLink(s);
  }

  private open(state: LinkState) {
    this.setLink(state);
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.lastHeard = performance.now();
      this.send({ t: 'join', v: PROTOCOL_VERSION, ...this.want!, token: this.token });
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastHeard = performance.now();
      if (typeof ev.data === 'string') this.onJson(JSON.parse(ev.data) as ServerMsg);
      else {
        const d = new Uint8Array(ev.data as ArrayBuffer);
        if (d[0] === MSG_SNAPSHOT) this.h.onSnapshot(d);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.scheduleRetry();
    };
    clearInterval(this.pinger);
    this.pinger = window.setInterval(() => {
      // A phone that changes networks often leaves a socket that looks open but is dead.
      if (this.ws?.readyState === WebSocket.OPEN && performance.now() - this.lastHeard > 7000) this.ws.close();
      else this.send({ t: 'ping', c: performance.now(), rtt: this.rtt });
    }, 1500);
  }

  private scheduleRetry() {
    if (!this.want) return;
    // A sleeping free server needs up to a minute to wake, so the first join is patient too.
    if (this.tries >= 25) {
      const wasIn = this.link === 'reconnecting';
      this.stop();
      if (!wasIn) saveSeat(null);
      this.h.onError('offline');
      return;
    }
    const wait = Math.min(3000, 300 * 1.5 ** this.tries++);
    this.setLink(this.token ? 'reconnecting' : 'connecting');
    this.retry = window.setTimeout(() => this.open(this.link), wait);
  }

  private onJson(m: ServerMsg) {
    switch (m.t) {
      case 'joined':
        this.slot = m.slot;
        this.token = m.token;
        this.want = { ...this.want!, room: m.code };
        this.tries = 0;
        saveSeat({ code: m.code, token: m.token });
        this.setLink('joined');
        break;
      case 'room':
        this.h.onRoom(m.room);
        break;
      case 'results':
        this.h.onResults(m.ranking);
        break;
      case 'pong': {
        const r = performance.now() - m.c;
        this.rtt = this.rtt ? this.rtt * 0.7 + r * 0.3 : r;
        break;
      }
      case 'error':
        this.stop();
        saveSeat(null);
        this.h.onError(m.code);
        break;
    }
  }

  public send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  public sendBinary(d: Uint8Array) {
    // Skip when the line is clogged. Old input is worthless.
    if (this.ws?.readyState === WebSocket.OPEN && this.ws.bufferedAmount < 8192) {
      this.ws.send(d as Uint8Array<ArrayBuffer>);
    }
  }

  public leave() {
    this.send({ t: 'leave' });
    saveSeat(null);
    this.stop();
  }

  private stop() {
    this.want = null;
    clearTimeout(this.retry);
    clearInterval(this.pinger);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.setLink('idle');
  }
}

/** Room code of an unfinished game in this tab, so a refresh drops you back into the match. */
export function resumableRoom(): string | null {
  return loadSeat()?.code ?? null;
}
