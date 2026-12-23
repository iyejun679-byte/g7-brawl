import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { Check, Copy, Crown, LogOut, Play, Users, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import { ARENAS, ARENA_ORDER, CLASS_ORDER, CLASS_SPECS } from '../game2d/rules';
import { MAX_PLAYERS, type BrawlRank } from '../game2d/brawl';
import { OnlineEngine, type OnlineHudState } from '../game2d/onlineEngine';
import type { FighterClass } from '../game2d/types';
import { NetClient, resumableRoom, type LinkState } from '../net/client';
import { PLAYER_COLORS, type JoinError, type RoomView } from '../net/protocol';
import { Portrait } from './Portrait';

const ERR: Record<JoinError | 'offline', string> = {
  full: `방이 꽉 찼어요 (${MAX_PLAYERS}/${MAX_PLAYERS}). 방장에게 새 방을 부탁해 보세요.`,
  notfound: '그 코드의 방이 없어요. 코드를 다시 확인해 주세요.',
  version: '게임이 업데이트됐어요. 새로고침한 뒤 다시 들어와 주세요.',
  busy: '지금은 방을 더 만들 수 없어요. 잠시 뒤 다시 시도해 주세요.',
  kicked: '방장이 방에서 내보냈어요.',
  bad: '입장하지 못했어요. 다시 시도해 주세요.',
  offline: '서버에 연결하지 못했어요. 인터넷을 확인하고 다시 시도해 주세요.',
};

const card = 'rounded-xl bg-[#fdfcf9] border-2 border-[#054276] shadow-[0_4px_0_#054276]';
const gold =
  'rounded-xl bg-[#f5b800] hover:bg-[#ffc824] border-[3px] border-[#102a43] shadow-[0_4px_0_#102a43] active:translate-y-[2px] active:shadow-[0_2px_0_#102a43] text-[#102a43] font-arcade cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed';
const plain =
  'rounded-lg bg-[#f4f0e6] hover:bg-[#e6e0d2] border-2 border-[#054276] text-[#102a43] font-bold cursor-pointer disabled:opacity-45';

const read = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* fine without it */ } };
const linkCode = () => (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

function useStoredClass(): [FighterClass, (c: FighterClass) => void] {
  const [cls, set] = useState<FighterClass>(() => {
    const v = read('g7-cls') as FighterClass;
    return CLASS_ORDER.includes(v) ? v : CLASS_ORDER[Math.floor(Math.random() * CLASS_ORDER.length)];
  });
  return [cls, (c) => { set(c); write('g7-cls', c); }];
}

function ClassPicker({ value, onPick, compact = false }: { value: FighterClass; onPick: (c: FighterClass) => void; compact?: boolean }) {
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {CLASS_ORDER.map((c) => (
        <button
          key={c}
          type="button"
          data-testid={`pick-${c}`}
          aria-pressed={value === c}
          onClick={() => onPick(c)}
          className={`rounded-lg border-2 p-1.5 flex flex-col items-center gap-0.5 cursor-pointer min-w-0 ${
            value === c ? 'bg-[#fff3c4] border-[#054276] shadow-[0_3px_0_#054276]' : 'bg-[#f4f0e6] border-[#c8c0ae] hover:border-[#054276]'
          }`}
        >
          <Portrait cls={c} size={compact ? 38 : 50} />
          <span className="text-sm font-bold leading-tight">{CLASS_SPECS[c].nameKo}</span>
          {!compact && <span className="hidden sm:block text-xs text-[#486581] leading-tight text-center break-keep">{CLASS_SPECS[c].weaponNameKo}</span>}
        </button>
      ))}
    </div>
  );
}

export function OnlineRoot({ tabs }: { tabs: React.ReactNode }) {
  const [link, setLink] = useState<LinkState>('idle');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [results, setResults] = useState<BrawlRank[] | null>(null);
  const [error, setError] = useState('');
  const [hud, setHud] = useState<OnlineHudState | null>(null);
  const [cls, setCls] = useStoredClass();
  const engine = useRef<OnlineEngine | null>(null);
  const mount = useRef<HTMLDivElement | null>(null);
  const net = useRef<NetClient | null>(null);

  if (!net.current) {
    net.current = new NetClient({
      onLink: (s) => { setLink(s); if (s === 'idle') { setRoom(null); setResults(null); setHud(null); } },
      onRoom: (r) => { setRoom(r); if (r.phase !== 'results') setResults(null); },
      onResults: setResults,
      onError: (c) => setError(ERR[c]),
      onSnapshot: (d) => engine.current?.onSnapshot(d),
    });
  }
  const client = net.current;

  useEffect(() => {
    // Coming back after a refresh: sit down in the same seat.
    const code = resumableRoom();
    if (code && (!linkCode() || linkCode() === code)) client.join(code, read('g7-name') || '친구', cls);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playing = room !== null && room.phase !== 'lobby';
  const slot = client.slot;
  const arena = room?.settings.arenaId;
  useEffect(() => {
    if (!playing || !mount.current || !arena) return;
    const e = new OnlineEngine(mount.current, slot, (d) => client.sendBinary(d), () => client.rtt, setHud);
    e.setArena(arena);
    e.audio.unlock();
    engine.current = e;
    (window as unknown as { __g7?: OnlineEngine }).__g7 = e;
    return () => { e.dispose(); engine.current = null; setHud(null); };
  }, [playing, slot, arena, client]);

  useEffect(() => {
    if (room) engine.current?.setNames(room.players);
  }, [room, playing]);

  const enter = useCallback((code: string | null, name: string) => {
    setError('');
    write('g7-name', name);
    client.join(code, name.trim() || '친구', cls);
  }, [client, cls]);

  const pick = (c: FighterClass) => { setCls(c); client.send({ t: 'cls', cls: c }); };
  const leave = () => client.leave();

  const nameOf = (s: number | null) => (s === null ? '' : room?.players.find((p) => p.slot === s)?.name ?? '친구');

  return (
    <div className="fixed inset-0 overflow-hidden text-[#102a43]">
      <div ref={mount} className={`absolute inset-0 ${playing ? '' : 'hidden'}`} />
      {!room && <Entry link={link} error={error} cls={cls} onPick={setCls} onEnter={enter} onCancel={leave} tabs={tabs} />}
      {room?.phase === 'lobby' && <Lobby room={room} slot={slot} cls={cls} onPick={pick} client={client} onLeave={leave} />}
      {room && playing && hud && !results && (
        <MatchHud hud={hud} room={room} slot={slot} cls={cls} onPick={pick} nameOf={nameOf} engine={engine} ping={client.rtt} onLeave={leave} />
      )}
      {room && results && (
        <Results ranking={results} room={room} slot={slot} nameOf={nameOf} onAgain={() => client.send({ t: 'start' })} onLobby={() => client.send({ t: 'lobby' })} onLeave={leave} />
      )}
      {link === 'reconnecting' && (
        <div role="status" className="fixed top-16 inset-x-0 z-50 flex justify-center pointer-events-none">
          <div className="rounded-lg bg-[#b91c1c] text-white font-bold px-4 py-2 flex items-center gap-2">
            <WifiOff className="w-5 h-5" /> 연결이 끊겼어요. 다시 잇는 중…
          </div>
        </div>
      )}
    </div>
  );
}

function Entry({ link, error, cls, onPick, onEnter, onCancel, tabs }: {
  link: LinkState; error: string; cls: FighterClass; onPick: (c: FighterClass) => void;
  onEnter: (code: string | null, name: string) => void; onCancel: () => void; tabs: React.ReactNode;
}) {
  const [name, setName] = useState(() => read('g7-name'));
  const [code, setCode] = useState(linkCode);
  const busy = link !== 'idle';
  const invited = linkCode().length === 4;
  const join = () => code.length === 4 && onEnter(code, name);
  return (
    <div className="absolute inset-0 overflow-y-auto bg-[#f4efe2]">
      <img src={ARENAS.wms_courtyard.backdropImage} alt="" className="fixed inset-0 w-full h-full object-cover opacity-45" />
      <div className="relative min-h-full max-w-3xl mx-auto px-4 py-4 flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-arcade text-3xl sm:text-4xl text-[#054276]">G7 친구 난투</h1>
          {tabs}
        </header>
        <form
          className={`${card} p-4 sm:p-6 my-auto flex flex-col gap-5`}
          onSubmit={(e) => { e.preventDefault(); if (!busy) { if (code.length === 4) join(); else onEnter(null, name); } }}
        >
          <label className="block">
            <span className="font-bold">닉네임</span>
            <input
              id="nickname" data-testid="nickname" value={name} maxLength={10} autoComplete="off" placeholder="최대 10글자"
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full h-12 rounded-lg border-2 border-[#054276] bg-white px-3 text-lg font-bold"
            />
          </label>
          <div>
            <div className="font-bold mb-1">캐릭터</div>
            <ClassPicker value={cls} onPick={onPick} />
          </div>
          {error && <p role="alert" className="rounded-lg bg-[#fee2e2] border-2 border-[#b91c1c] text-[#7f1d1d] font-bold px-3 py-2 break-keep">{error}</p>}
          {busy ? (
            <div className="flex items-center justify-between gap-3 h-14" role="status">
              <span className="font-bold break-keep">서버에 연결하는 중… 처음엔 1분쯤 걸릴 수 있어요.</span>
              <button type="button" onClick={onCancel} className={`${plain} px-4 h-11 shrink-0`}>취소</button>
            </div>
          ) : (
            <div className={`grid gap-3 sm:grid-cols-2 ${invited ? '' : 'sm:[&>*:first-child]:order-none'}`}>
              <div className="flex gap-2">
                <input
                  id="room-code" data-testid="room-code" aria-label="방 코드 4글자" value={code} placeholder="방 코드" maxLength={4}
                  autoCapitalize="characters" autoComplete="off" spellCheck={false}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  className="w-full min-w-0 h-14 rounded-lg border-2 border-[#054276] bg-white px-3 text-center font-mono-hud text-2xl font-bold uppercase placeholder:text-base placeholder:font-sans"
                />
                <button type="button" data-testid="join-room" disabled={code.length !== 4} onClick={join} className={`${invited ? gold : plain} px-5 h-14 text-lg shrink-0`}>입장</button>
              </div>
              <button type="button" data-testid="create-room" onClick={() => onEnter(null, name)} className={`${invited ? plain : gold} h-14 text-lg`}>
                새 방 만들기
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

function Lobby({ room, slot, cls, onPick, client, onLeave }: {
  room: RoomView; slot: number; cls: FighterClass; onPick: (c: FighterClass) => void; client: NetClient; onLeave: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/?room=${room.code}`;
  const host = room.players.find((p) => p.slot === slot)?.isHost ?? false;
  const hostName = room.players.find((p) => p.isHost)?.name ?? '방장';
  const s = room.settings;
  const n = room.players.length;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* The address is on screen, so it can be copied by hand. */ }
  };
  const choice = (on: boolean) =>
    `h-11 rounded-lg border-2 font-bold cursor-pointer disabled:cursor-default ${on ? 'bg-[#054276] text-white border-[#054276]' : 'bg-[#f4f0e6] border-[#c8c0ae] enabled:hover:border-[#054276]'}`;
  return (
    <div className="absolute inset-0 overflow-y-auto bg-[#f4efe2]" data-testid="lobby">
      <img src={ARENAS[s.arenaId].backdropImage} alt="" className="fixed inset-0 w-full h-full object-cover opacity-45" />
      <div className="relative max-w-6xl mx-auto p-4 grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start">
        <section className={`${card} p-4 sm:p-5 flex flex-col gap-4`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-[#486581]">방 코드</div>
              <div data-testid="lobby-code" className="font-mono-hud text-5xl font-bold tracking-widest text-[#054276]">{room.code}</div>
            </div>
            <button type="button" onClick={onLeave} className={`${plain} px-3 h-11 flex items-center gap-1.5`}><LogOut className="w-4 h-4" />나가기</button>
          </div>
          <button type="button" onClick={copy} className={`${plain} min-h-12 px-3 py-2 flex items-center justify-between gap-2 text-left`}>
            <span className="min-w-0 break-all text-sm font-mono-hud">{url}</span>
            <span className="flex items-center gap-1 shrink-0">{copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}{copied ? '복사됨' : '초대 링크 복사'}</span>
          </button>
          <div>
            <div className="font-bold mb-1">내 캐릭터</div>
            <ClassPicker value={cls} onPick={onPick} compact />
          </div>
          <div className="grid gap-3">
            <fieldset disabled={!host} className="grid gap-3">
              <div>
                <div className="font-bold mb-1">맵</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ARENA_ORDER.map((a) => (
                    <button key={a} type="button" aria-pressed={s.arenaId === a} className={choice(s.arenaId === a)} onClick={() => client.send({ t: 'settings', settings: { arenaId: a } })}>{ARENAS[a].nameKo}</button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="font-bold mb-1">시간</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[2, 3, 5].map((m) => (
                      <button key={m} type="button" aria-pressed={s.minutes === m} className={choice(s.minutes === m)} onClick={() => client.send({ t: 'settings', settings: { minutes: m } })}>{m}분</button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-bold mb-1">빈자리</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" aria-pressed={s.fillBots} className={choice(s.fillBots)} onClick={() => client.send({ t: 'settings', settings: { fillBots: true } })}>AI로 채움</button>
                    <button type="button" aria-pressed={!s.fillBots} data-testid="no-bots" className={choice(!s.fillBots)} onClick={() => client.send({ t: 'settings', settings: { fillBots: false } })}>비워 둠</button>
                  </div>
                </div>
              </div>
            </fieldset>
          </div>
        </section>
        <section className={`${card} p-4 sm:p-5 flex flex-col gap-4`}>
          <h2 className="font-arcade text-2xl flex items-center gap-2 text-[#054276]"><Users className="w-6 h-6" />모인 친구 <span data-testid="player-count">{n}</span>/{MAX_PLAYERS}</h2>
          <ul className="grid sm:grid-cols-2 gap-2">
            {Array.from({ length: MAX_PLAYERS }, (_, i) => {
              const p = room.players[i];
              if (!p) return <li key={`e${i}`} className="h-14 rounded-lg border-2 border-dashed border-[#c8c0ae] flex items-center px-3 text-[#627d98]">빈자리</li>;
              return (
                <li key={p.slot} className={`h-14 rounded-lg border-2 flex items-center gap-2 pl-1.5 pr-2 ${p.slot === slot ? 'bg-[#fff3c4] border-[#054276]' : 'bg-white border-[#c8c0ae]'}`}>
                  <Portrait cls={p.cls} size={44} band={PLAYER_COLORS[p.slot]} />
                  <span className="font-bold truncate min-w-0 flex-1">{p.name}</span>
                  {p.isHost && <Crown className="w-5 h-5 text-[#b45309]" aria-label="방장" />}
                  {p.ping > 0 && <span className="text-xs font-mono-hud text-[#486581]">{p.ping}ms</span>}
                  {host && p.slot !== slot && (
                    <button type="button" aria-label={`${p.name} 내보내기`} onClick={() => client.send({ t: 'kick', slot: p.slot })} className="w-9 h-9 grid place-items-center rounded hover:bg-[#fee2e2] cursor-pointer"><X className="w-4 h-4" /></button>
                  )}
                </li>
              );
            })}
          </ul>
          {host ? (
            <button type="button" data-testid="start-match" disabled={n < 2 && !s.fillBots} onClick={() => client.send({ t: 'start' })} className={`${gold} h-16 text-2xl flex items-center justify-center gap-2`}>
              <Play className="w-6 h-6" />{n < 2 && !s.fillBots ? '친구를 기다리는 중' : '난투 시작'}
            </button>
          ) : (
            <p className="h-16 grid place-items-center rounded-xl border-2 border-dashed border-[#054276] font-bold">{hostName} 님이 시작하면 바로 들어가요</p>
          )}
          <p className="text-sm text-[#334e68] break-keep">이동 A·D, 점프 W, 구르기 Shift, 공격 클릭 또는 F, 스킬 Q·E. 아래로 내려가기는 S+W. 휴대폰은 화면 버튼으로 조작해요.</p>
        </section>
      </div>
    </div>
  );
}

const mmss = (t: number) => `${Math.floor(Math.ceil(t) / 60)}:${String(Math.ceil(t) % 60).padStart(2, '0')}`;

function MatchHud({ hud, room, slot, cls, onPick, nameOf, engine, ping, onLeave }: {
  hud: OnlineHudState; room: RoomView; slot: number; cls: FighterClass; onPick: (c: FighterClass) => void;
  nameOf: (s: number | null) => string; engine: React.RefObject<OnlineEngine | null>; ping: number; onLeave: () => void;
}) {
  const [touch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches);
  const [muted, setMuted] = useState(false);
  const [askLeave, setAskLeave] = useState(false);
  useEffect(() => {
    const on = (e: PointerEvent) => { if (e.pointerType === 'touch') setTouch(true); else if (e.pointerType === 'mouse') setTouch(false); };
    window.addEventListener('pointerdown', on);
    return () => window.removeEventListener('pointerdown', on);
  }, []);
  const s = hud.self;
  const rank = hud.board.findIndex((b) => b.slot === slot) + 1;
  const mine = hud.board.find((b) => b.slot === slot);
  const top = hud.board.slice(0, 5);
  return (
    <div className="absolute inset-0 pointer-events-none select-none" data-testid="match-hud">
      <div className="absolute top-2 inset-x-2 flex sm:justify-center">
        <div className={`rounded-lg border-2 border-[#054276] bg-[#fdfcf9]/95 px-3 sm:px-4 py-1 flex items-center gap-4 font-bold ${hud.timeLeft < 30 ? 'text-[#b91c1c]' : ''}`}>
          <span data-testid="clock" className="font-mono-hud text-2xl">{mmss(hud.timeLeft)}</span>
          {mine && <span className="whitespace-nowrap">{rank}위 · {mine.kos} KO</span>}
        </div>
      </div>

      <ol className="absolute top-28 sm:top-2 left-2 w-32 sm:w-44 [&>li:nth-child(n+4)]:hidden sm:[&>li:nth-child(n+4)]:flex grid gap-0.5 text-sm">
        {top.map((b, i) => (
          <li key={b.slot} className={`flex items-center gap-1.5 rounded px-2 py-0.5 ${b.slot === slot ? 'bg-[#f5b800] text-[#102a43]' : 'bg-[#0f172a]/70 text-white'}`}>
            <span className="w-3 font-mono-hud">{i + 1}</span>
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: PLAYER_COLORS[b.slot] }} />
            <span className="truncate flex-1 font-bold">{nameOf(b.slot)}</span>
            <span className="font-mono-hud font-bold">{b.kos}</span>
          </li>
        ))}
      </ol>

      <div className="absolute top-2 right-2 flex flex-col items-end gap-1">
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <span className="hidden sm:inline rounded bg-[#0f172a]/70 text-white text-xs font-mono-hud px-2 py-1">{Math.round(ping)}ms</span>
          <button type="button" tabIndex={-1} aria-label={muted ? '소리 켜기' : '소리 끄기'} className={`${plain} w-10 h-10 grid place-items-center`} onClick={(e) => { e.currentTarget.blur(); const m = !muted; setMuted(m); engine.current?.audio.setMuted(m); }}>
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
          <button type="button" tabIndex={-1} aria-label="나가기" className={`${plain} w-10 h-10 grid place-items-center`} onClick={(e) => { e.currentTarget.blur(); setAskLeave(true); }}><LogOut className="w-5 h-5" /></button>
        </div>
        {hud.feed.map((f) => (
          <div key={f.id} className="hidden sm:flex rounded bg-[#0f172a]/70 text-white text-sm px-2 py-0.5 gap-1.5">
            {f.killer !== null && <b style={{ color: PLAYER_COLORS[f.killer] }}>{nameOf(f.killer)}</b>}
            <span>{f.killer === null ? '혼자 쓰러짐' : f.streak >= 3 ? `${f.streak}연속 KO` : 'KO'}</span>
            <b style={{ color: PLAYER_COLORS[f.victim] }}>{nameOf(f.victim)}</b>
          </div>
        ))}
      </div>

      {s && (
        <div className={`absolute ${touch ? 'top-14 left-2 sm:left-1/2 sm:-translate-x-1/2 w-52' : 'bottom-2 left-2 w-64'} rounded-xl border-2 border-[#054276] bg-[#fdfcf9]/95 px-3 py-1.5`}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <b className="truncate">{s.status || s.ammo || CLASS_SPECS[s.cls].nameKo}</b>
            <span className="font-mono-hud font-bold whitespace-nowrap"><span data-testid="self-hp">{s.hp}</span>{s.shield > 0 && <span className="text-[#0369a1]"> +{s.shield}</span>}</span>
          </div>
          <div className="h-3 rounded bg-[#e6e0d2] overflow-hidden border border-[#054276]/50">
            <div className={`h-full ${s.hp < s.maxHp * 0.3 ? 'bg-[#ef4444]' : 'bg-[#22c55e]'}`} style={{ width: `${(s.hp / s.maxHp) * 100}%` }} />
          </div>
          {!touch && (
            <div className="grid grid-cols-2 gap-1.5 mt-1.5">
              {s.skills.map((k) => (
                <div key={k.key} className={`relative overflow-hidden rounded border-2 px-1.5 py-0.5 text-xs ${k.ready ? 'border-[#054276] bg-white' : 'border-[#b6ae9d] bg-[#e6e0d2]'}`}>
                  <div className="absolute inset-y-0 left-0 bg-[#9fb3c8]/50" style={{ width: `${k.ready ? 0 : Math.min(100, (k.cd / Math.max(0.1, k.max)) * 100)}%` }} />
                  <div className="relative flex items-center justify-between font-bold">
                    <span className="w-5 h-5 grid place-items-center rounded border border-[#102a43]" style={{ background: k.color }}>{k.key}</span>
                    <span className="font-mono-hud">{k.ready ? '준비' : `${Math.max(0, k.cd).toFixed(1)}s`}</span>
                  </div>
                  <div className="relative truncate font-bold">{k.name}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {hud.countdown > 0 && (
        <div className="absolute inset-x-0 top-1/4 grid place-items-center">
          <div data-testid="countdown" className="font-arcade text-8xl text-[#f5b800]" style={{ WebkitTextStroke: '3px #102a43' }}>{Math.ceil(hud.countdown)}</div>
        </div>
      )}
      {hud.waiting && <div className="absolute inset-0 grid place-items-center bg-[#102a43]/60 text-white font-bold text-xl">경기장 불러오는 중…</div>}

      {hud.ko && (
        <div className="absolute inset-x-0 bottom-28 sm:bottom-24 flex justify-center px-3">
          <div className={`${card} pointer-events-auto p-3 w-full max-w-md text-center`} data-testid="ko-panel">
            <div className="font-arcade text-xl">{hud.killer !== null ? `${nameOf(hud.killer)}에게 KO!` : 'KO!'} <span className="font-mono-hud">{Math.ceil(hud.respawn)}</span>초 뒤 부활</div>
            <div className="mt-2"><ClassPicker value={cls} onPick={onPick} compact /></div>
          </div>
        </div>
      )}

      {touch && s && !hud.ko && <TouchPad engine={engine} skills={s.skills} />}

      {askLeave && (
        <div className="absolute inset-0 grid place-items-center bg-[#102a43]/55 pointer-events-auto p-4">
          <div className={`${card} p-5 w-full max-w-xs text-center`}>
            <div className="font-arcade text-xl mb-3">방에서 나갈까요?</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={`${gold} h-12`} onClick={() => setAskLeave(false)}>계속 하기</button>
              <button type="button" className={`${plain} h-12`} onClick={onLeave}>나가기</button>
            </div>
          </div>
        </div>
      )}
      <span className="sr-only">{room.code}</span>
    </div>
  );
}

function TouchPad({ engine, skills }: { engine: React.RefObject<OnlineEngine | null>; skills: NonNullable<OnlineHudState['self']>['skills'] }) {
  const state = useRef({ move: 0 as -1 | 0 | 1, down: false, attack: false, e: false });
  const pad = useRef<HTMLDivElement | null>(null);
  const armed = useRef(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const push = () => { if (engine.current) engine.current.touch = { ...state.current }; };
  useEffect(() => {
    const ref = engine;
    push();
    return () => { if (ref.current) ref.current.touch = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stick = (e: RPointerEvent) => {
    const r = pad.current!.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (r.width / 2)));
    const y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / (r.height / 2)));
    setKnob({ x, y });
    state.current.move = x > 0.25 ? 1 : x < -0.25 ? -1 : 0;
    state.current.down = y > 0.6;
    if (y < -0.6 && !armed.current) { armed.current = true; engine.current?.press('KeyW'); }
    if (y > -0.35) armed.current = false;
    push();
  };
  const release = () => { setKnob({ x: 0, y: 0 }); armed.current = false; state.current.move = 0; state.current.down = false; push(); };

  const btn = (label: string, style: CSSProperties, down: () => void, up?: () => void, dim = false) => (
    <button
      type="button" tabIndex={-1} aria-label={label}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); engine.current?.audio.unlock(); down(); push(); }}
      onPointerUp={() => { up?.(); push(); }}
      onPointerCancel={() => { up?.(); push(); }}
      onContextMenu={(e) => e.preventDefault()}
      className={`absolute rounded-full border-[3px] border-[#102a43] font-bold text-[#102a43] grid place-items-center touch-none active:scale-95 ${dim ? 'opacity-45' : 'opacity-90'}`}
      style={style}
    >{label}</button>
  );
  return (
    <div className="absolute inset-x-0 bottom-0 h-52 pointer-events-none">
      <div
        ref={pad} data-testid="stick"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); engine.current?.audio.unlock(); stick(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) stick(e); }}
        onPointerUp={release} onPointerCancel={release}
        className="absolute left-4 bottom-8 w-32 h-32 rounded-full bg-[#0f172a]/40 border-[3px] border-white/70 pointer-events-auto touch-none"
      >
        <div className="absolute left-1/2 top-1/2 w-14 h-14 rounded-full bg-white/85 border-[3px] border-[#102a43]" style={{ transform: `translate(calc(-50% + ${knob.x * 38}px), calc(-50% + ${knob.y * 38}px))` }} />
      </div>
      <div className="absolute right-3 bottom-8 w-56 h-44 [&>button]:pointer-events-auto">
        {btn('공격', { right: 0, bottom: 0, width: 88, height: 88, background: '#f5b800', fontSize: 20 }, () => { state.current.attack = true; engine.current?.pressAttack(); }, () => { state.current.attack = false; })}
        {btn('점프', { right: 96, bottom: 0, width: 64, height: 64, background: '#ffffff' }, () => engine.current?.press('KeyW'))}
        {btn('구르기', { right: 164, bottom: 30, width: 56, height: 56, background: '#ffffff', fontSize: 13 }, () => engine.current?.press('ShiftLeft'))}
        {btn('Q', { right: 82, bottom: 74, width: 62, height: 62, background: skills[0].color, fontSize: 22 }, () => engine.current?.press('KeyQ'), undefined, !skills[0].ready)}
        {btn('E', { right: 8, bottom: 98, width: 62, height: 62, background: skills[1].color, fontSize: 22 }, () => { state.current.e = true; engine.current?.press('KeyE'); }, () => { state.current.e = false; }, !skills[1].ready)}
      </div>
    </div>
  );
}

function Results({ ranking, room, slot, nameOf, onAgain, onLobby, onLeave }: {
  ranking: BrawlRank[]; room: RoomView; slot: number; nameOf: (s: number | null) => string;
  onAgain: () => void; onLobby: () => void; onLeave: () => void;
}) {
  const host = room.players.find((p) => p.slot === slot)?.isHost ?? false;
  const num = (id: string) => Number(id.slice(1));
  const first = ranking[0];
  // Names are frozen here, because someone may leave while the table is open.
  const names = useRef(new Map(ranking.map((r) => [r.id, nameOf(num(r.id))])));
  return (
    <div className="absolute inset-0 bg-[#102a43]/65 overflow-y-auto grid place-items-center p-3" data-testid="results">
      <div className={`${card} w-full max-w-2xl p-4 sm:p-6`}>
        <div className="flex items-center gap-3 mb-3">
          {first && <Portrait cls={first.cls} size={72} band={PLAYER_COLORS[num(first.id)]} />}
          <h2 className="font-arcade text-2xl sm:text-3xl text-[#054276] break-keep">{first ? `${names.current.get(first.id)} 우승!` : '경기 끝'}</h2>
        </div>
        <table className="w-full text-sm sm:text-base">
          <thead><tr className="text-left text-[#486581] border-b-2 border-[#054276]"><th className="py-1 w-8">순위</th><th>이름</th><th className="text-right">KO</th><th className="text-right">쓰러짐</th><th className="text-right">피해량</th></tr></thead>
          <tbody>
            {ranking.map((r) => (
              <tr key={r.id} className={`border-b border-[#e5dfd2] ${num(r.id) === slot ? 'bg-[#fff3c4]' : ''}`}>
                <td className="font-mono-hud font-bold py-1 pl-1">{r.rank}</td>
                <td className="font-bold"><span className="inline-block w-2.5 h-2.5 rounded-full mr-1.5" style={{ background: PLAYER_COLORS[num(r.id)] }} />{names.current.get(r.id)}</td>
                <td className="text-right font-mono-hud font-bold">{r.kos}</td>
                <td className="text-right font-mono-hud">{r.deaths}</td>
                <td className="text-right font-mono-hud">{r.damage}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 grid sm:grid-cols-3 gap-2">
          {host ? (
            <>
              <button type="button" data-testid="again" onClick={onAgain} className={`${gold} h-12 text-lg`}>한 판 더</button>
              <button type="button" onClick={onLobby} className={`${plain} h-12`}>대기실로</button>
            </>
          ) : <p className="sm:col-span-2 grid place-items-center h-12 font-bold">방장이 다음 판을 고르는 중…</p>}
          <button type="button" onClick={onLeave} className={`${plain} h-12`}>나가기</button>
        </div>
      </div>
    </div>
  );
}
