import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createFighter } from '../src/game2d/rules.ts';
import { BrawlSimulation, neutralCommand } from '../src/game2d/brawl.ts';
import {
  MSG_SNAPSHOT, PROTOCOL_VERSION, decodeInput, decodeSnapshot, encodeInput, fid,
  type RoomView, type ServerMsg, type Snapshot,
} from '../src/net/protocol.ts';
import { GameServer } from './gameServer.ts';

const blank = () => createFighter('f0', 'sean', false, 0, 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Bot {
  ws: WebSocket; slot = -1; token = ''; code = ''; room: RoomView | null = null; err = '';
  snap: Snapshot | null = null; snaps = 0; bytes = 0; results = 0; seq = 1;
  constructor(url: string, room: string | null, name: string, token?: string) {
    this.ws = new WebSocket(url);
    this.ws.on('error', () => {});
    this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'join', v: PROTOCOL_VERSION, room, name, cls: 'jun', token })));
    this.ws.on('message', (d: Buffer, bin) => {
      if (bin) {
        assert.equal(d[0], MSG_SNAPSHOT);
        this.snap = decodeSnapshot(new Uint8Array(d), blank); this.snaps++; this.bytes += d.length;
        return;
      }
      const m = JSON.parse(d.toString()) as ServerMsg;
      if (m.t === 'joined') { this.slot = m.slot; this.token = m.token; this.code = m.code; }
      else if (m.t === 'room') this.room = m.room;
      else if (m.t === 'error') this.err = m.code;
      else if (m.t === 'results') this.results = m.ranking.length;
    });
  }
  send(o: object) { this.ws.send(JSON.stringify(o)); }
  move(dir: -1 | 1) {
    const cmds = [0, 1].map(() => ({ seq: this.seq++, cmd: { ...neutralCommand(), moveDir: dir, attackHeld: true } }));
    this.ws.send(encodeInput(cmds, 0.1));
  }
}

async function withServer(fn: (url: string, game: GameServer) => Promise<void>) {
  const server = http.createServer();
  const game = new GameServer(server);
  await new Promise<void>((r) => server.listen(0, r));
  try { await fn(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`, game); }
  finally { game.close(); server.close(); }
}

test('input packets survive a round trip', () => {
  const cmd = { ...neutralCommand(-2.5), moveDir: -1 as const, jump: true, attackHeld: true, skills: [true, false] as [boolean, boolean] };
  const out = decodeInput(encodeInput([{ seq: 70000, cmd }], 0.12))!;
  assert.equal(out.cmds[0].seq, 70000);
  assert.ok(Math.abs(out.cmds[0].cmd.aimAngle + 2.5) < 0.001);
  assert.deepEqual({ ...out.cmds[0].cmd, aimAngle: 0 }, { ...cmd, aimAngle: 0 });
  assert.equal(decodeInput(new Uint8Array([1, 2, 200, 0, 0, 0, 0])), null);
});

test('11 bots fight a full match without breaking, and KOs are credited', () => {
  const sim = new BrawlSimulation({ arenaId: 'wms_hall', minutes: 2, difficulty: 'normal' });
  const cls = ['sean', 'andy', 'mj', 'ian', 'jun'] as const;
  for (let i = 0; i < 11; i++) sim.addFighter(fid(i), cls[i % 5], true);
  while (!sim.over) {
    sim.stepMatch(new Map());
    sim.drainEvents();
    for (const f of sim.fighters) assert.ok(Number.isFinite(f.x + f.y + f.vx + f.vy + f.hp), `${f.id} ${f.cls} has a bad number`);
  }
  const r = sim.ranking();
  assert.equal(r.length, 11);
  assert.ok(r.reduce((n, p) => n + p.kos, 0) > 10, 'a two-minute brawl should see knockouts');
});

test('two MJs grabbing each other never lock up', () => {
  const sim = new BrawlSimulation({ arenaId: 'wms_hall', minutes: 2, difficulty: 'normal' });
  sim.addFighter('f0', 'mj', false); sim.addFighter('f1', 'mj', false);
  while (sim.countdown > 0) sim.stepMatch(new Map());
  const [a, b] = sim.fighters;
  a.invulnTimer = b.invulnTimer = 0; a.x = 500; b.x = 560; a.y = b.y = 770;
  const grab = (aim: number) => ({ ...neutralCommand(aim), skills: [false, true] as [boolean, boolean] });
  sim.stepMatch(new Map([['f0', grab(0)], ['f1', grab(Math.PI)]]));
  for (let i = 0; i < 90; i++) sim.stepMatch(new Map());
  assert.equal(sim.fighters[0].mjGrabbedById, null);
  assert.equal(sim.fighters[1].mjGrabbedById, null);
});

test('11 people share one room, the 12th is refused, and a dropped player gets their seat back', async () => {
  await withServer(async (url) => {
    const host = new Bot(url, null, '방장');
    await sleep(150);
    assert.match(host.code, /^[A-Z2-9]{4}$/);
    const all = [host];
    for (let i = 1; i < 11; i++) all.push(new Bot(url, host.code.toLowerCase(), '친구'));
    await sleep(250);
    assert.equal(host.room!.players.length, 11);
    assert.equal(new Set(all.map((b) => b.slot)).size, 11);
    assert.equal(new Set(host.room!.players.map((p) => p.name)).size, 11, 'same nicknames are made distinct');
    const late = new Bot(url, host.code, '열두번째');
    const lost = new Bot(url, 'ZZZZ', '길잃음');
    await sleep(150);
    assert.equal(late.err, 'full');
    assert.equal(lost.err, 'notfound');

    all[3].send({ t: 'start' });
    await sleep(80);
    assert.equal(host.room!.phase, 'lobby', 'only the host can start');
    host.send({ t: 'start' });
    await sleep(3400);
    const x0 = all[5].snap!.self!.x;
    for (let i = 0; i < 30; i++) { for (const b of all) b.move(b.slot % 2 ? 1 : -1); await sleep(33); }
    for (const b of all) {
      assert.equal(b.snap!.fighters.length, 11);
      assert.ok(b.snaps > 60, `slot ${b.slot} got ${b.snaps} snapshots`);
      assert.ok(b.snap!.ack > 40, `slot ${b.slot} inputs acknowledged: ${b.snap!.ack}`);
    }
    assert.notEqual(all[5].snap!.self!.x, x0);

    const { slot, token } = all[4];
    all[4].ws.terminate();
    await sleep(150);
    assert.equal(host.room!.players.find((p) => p.slot === slot)!.online, false);
    const back = new Bot(url, host.code, '다른이름', token);
    await sleep(250);
    assert.equal(back.slot, slot);
    assert.ok(back.snaps > 0);

    host.ws.terminate();
    await sleep(150);
    const hosts = all[1].room!.players.filter((p) => p.isHost);
    assert.equal(hosts.length, 1);
    assert.notEqual(hosts[0].slot, host.slot, 'host role moves on');
    for (const b of [...all, back]) b.ws.terminate();
  });
});

test('garbage from a client never hurts the server', async () => {
  await withServer(async (url, game) => {
    const ws = new WebSocket(url);
    await new Promise((r) => ws.on('open', r));
    for (const m of ['', 'null', '[]', '{"t":"join"}', '{"t":"settings","settings":null}', '{"t":"kick"}']) ws.send(m);
    ws.send(new Uint8Array([1])); ws.send(new Uint8Array(500).fill(255));
    const h = new Bot(url, null, '<b>x</b>\u202e\u0000aaaaaaaaaaaa');
    await sleep(200);
    assert.equal([...h.room!.players[0].name].length, 10);
    h.send({ t: 'cls', cls: '__proto__' }); h.send({ t: 'settings', settings: { arenaId: 'constructor', minutes: 999 } });
    await sleep(100);
    assert.equal(h.room!.settings.minutes, 3);
    assert.equal(game.rooms.size, 1);
    ws.terminate(); h.ws.terminate();
  });
});
