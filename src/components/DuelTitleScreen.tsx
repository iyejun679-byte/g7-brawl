import React, { useEffect, useRef } from 'react';
import { Swords } from 'lucide-react';
import { ARENA_ORDER, ARENAS, CLASS_ORDER, CLASS_SPECS } from '../game2d/rules';
import { renderFighterShowcaseFrame } from '../game2d/renderer';
import type { ArenaId, Difficulty, DuelMode, FighterClass, MatchConfig } from '../game2d/types';
import { Portrait } from './Portrait';

interface DuelTitleScreenProps {
  config: MatchConfig;
  onChangeConfig: (next: MatchConfig) => void;
  onStart: () => void;
}

const FighterShowcaseStage: React.FC<{ cls: FighterClass }> = ({ cls }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      renderFighterShowcaseFrame(ctx, cls, canvas.width, canvas.height, elapsed);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cls]);

  return (
    <canvas
      ref={canvasRef}
      width={255}
      height={240}
      className="w-[188px] h-[178px] xl:w-[220px] xl:h-[208px] shrink-0 mx-auto"
    />
  );
};

const KeyCap: React.FC<{ label: string; sub?: string; tone?: 'p1' | 'p2' | 'gap' }> = ({
  label,
  sub,
  tone = 'p1',
}) => {
  const cls =
    tone === 'p1'
      ? 'bg-sky-50 border-[#0369a1] text-[#0c4a6e] shadow-[0_2px_0_#0369a1]'
      : tone === 'p2'
        ? 'bg-rose-50 border-[#be123c] text-[#881337] shadow-[0_2px_0_#be123c]'
        : 'bg-[#ede9df] border-dashed border-[#b6ae9d] text-[#78716c]';
  return (
    <span
      className={`inline-flex flex-col items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded border text-[10px] font-mono-hud font-bold leading-tight whitespace-nowrap ${cls}`}
    >
      <span>{label}</span>
      {sub && <span className="text-[8px] font-sans font-semibold opacity-80">{sub}</span>}
    </span>
  );
};

export function ModeTabs({ mode, onPick }: { mode: DuelMode; onPick: (m: DuelMode) => void }) {
  const modes: Array<{ id: DuelMode; label: string }> = [
    { id: 'online', label: '온라인 11인' },
    { id: 'ai', label: '1:1 AI' },
    { id: 'ffa3', label: '1:1:1' },
    { id: 'local2p', label: '로컬 2P' },
  ];
  return (
    <nav aria-label="대전 모드 선택" className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#e6e0d2] border-2 border-[#054276] p-1">
      {modes.map((m) => (
        <button
          key={m.id}
          type="button"
          data-testid={`mode-${m.id}`}
          aria-pressed={mode === m.id}
          onClick={() => onPick(m.id)}
          className={`px-3 h-9 rounded-md text-sm font-bold whitespace-nowrap cursor-pointer ${
            mode === m.id ? 'bg-[#054276] text-white' : 'text-[#1e3a5f] hover:bg-[#dad3c2]'
          }`}
        >
          {m.label}
        </button>
      ))}
    </nav>
  );
}

export const DuelTitleScreen: React.FC<DuelTitleScreenProps> = ({
  config,
  onChangeConfig,
  onStart,
}) => {
  const update = (patch: Partial<MatchConfig>) => onChangeConfig({ ...config, ...patch });
  const activeSpec = CLASS_SPECS[config.p1Class];
  const oppSpec = CLASS_SPECS[config.p2Class];
  const activeArena = ARENAS[config.arenaId];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between bg-[#f4efe2]/90 paper-grain px-4 py-3 md:px-7 md:py-3.5 overflow-y-auto text-[#102a43]">
      {/* Subtle full-screen preview of the currently selected map */}
      <img
        src={activeArena.backdropImage}
        alt={activeArena.nameKo}
        className="pointer-events-none fixed inset-0 w-full h-full object-cover opacity-[0.14] -z-10"
      />

      {/* BOLD ARCADE HEADER */}
      <header className="max-w-7xl w-full mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b-[3px] border-[#054276] pb-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-baseline gap-2.5">
            <h1 className="font-arcade text-2xl md:text-3xl text-[#054276] tracking-tight leading-none">
              G7 친구 난투
            </h1>
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-md bg-[#054276] text-[#fef08a] px-2 py-0.5 text-[11px] font-mono-hud font-bold">
              <span>{activeSpec.nameKo}</span>
              <span className="text-white/70">VS</span>
              <span>{oppSpec.nameKo}</span>
              {config.mode === 'ffa3' && (
                <>
                  <span className="text-white/70">VS</span>
                  <span>{CLASS_SPECS[config.p3Class].nameKo}</span>
                </>
              )}
            </span>
          </div>
        </div>

        <ModeTabs mode={config.mode} onPick={(mode) => update({ mode })} />
      </header>

      {/* MAIN TWO-COLUMN LAYOUT */}
      <main className="max-w-7xl w-full mx-auto my-auto py-3 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LEFT: ATHLETE PROFILE CARD (single elevation, hairline rules inside) */}
        <section className="lg:col-span-5 rounded-xl bg-[#fdfcf9] border-2 border-[#054276] shadow-[0_4px_0_#054276] p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4">
            <div className="rounded-lg bg-[#f4f0e6] border border-[#d6cfc0] p-1 shrink-0">
              <FighterShowcaseStage cls={config.p1Class} />
            </div>

            <div className="flex-1 w-full space-y-2">
              <div>
                <div className="flex items-center justify-between text-xs text-[#486581]">
                  <span className="font-bold text-[#054276]">{activeSpec.weaponNameKo}</span>
                  <span className="font-mono-hud">
                    신장 {activeSpec.id === 'mj' ? '180cm' : '160cm'}
                  </span>
                </div>
                <h2 className="font-display text-3xl font-bold text-[#102a43] tracking-tight leading-tight mt-0.5">
                  {activeSpec.displayName}
                </h2>
              </div>

              {/* Flat Typographic Exact Stats (zero nested boxes) */}
              <div className="grid grid-cols-4 gap-2 pt-2.5 border-t border-[#ddd7c9] text-center">
                <div>
                  <div className="text-[10px] font-semibold text-[#627d98]">체력</div>
                  <div className="font-mono-hud text-base font-bold text-[#047857]">
                    {activeSpec.maxHp}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-[#627d98]">피해</div>
                  <div className="font-mono-hud text-base font-bold text-[#b45309]">
                    {activeSpec.meleeDamage}
                    {activeSpec.chargeable ? '~38' : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-[#627d98]">속도</div>
                  <div className="font-mono-hud text-base font-bold text-[#0369a1]">
                    {activeSpec.moveSpeed}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-[#627d98]">사거리</div>
                  <div className="font-mono-hud text-base font-bold text-[#102a43]">
                    {activeSpec.meleeRange}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Clean Skill Keycap Summary (no prose descriptions) */}
          <div className="border-t-2 border-[#054276]/15 pt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#e5dfd2]">
              <span className="text-xs font-bold text-[#054276]">
                기본 · {activeSpec.weaponNameKo}
              </span>
              <span className="font-mono-hud text-xs font-bold text-[#102a43] shrink-0">
                피해 {activeSpec.meleeDamage}
                {activeSpec.chargeable ? '~38' : ''}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {activeSpec.skills.map((sk) => (
                <div
                  key={sk.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg bg-[#f4f0e6] border border-[#d6cfc0] px-2.5 py-2"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="inline-flex items-center justify-center w-5 h-5 rounded border border-[#102a43] text-[11px] font-mono-hud font-bold text-[#102a43] shrink-0 shadow-[0_2px_0_#102a43]"
                      style={{ backgroundColor: sk.color }}
                    >
                      {sk.keyHint}
                    </span>
                    <span className="text-xs font-bold text-[#102a43] truncate">{sk.nameKo}</span>
                  </div>
                  <span className="text-[11px] font-mono-hud font-semibold text-[#486581] shrink-0">
                    {sk.cooldown}초
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* RIGHT: ROSTER + MATCH SETUP */}
        <section className="lg:col-span-7 flex flex-col justify-between gap-4">
          {/* 5 Friends Roster */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#054276]">P1 선수 선택</h3>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {CLASS_ORDER.map((cid) => {
                const spec = CLASS_SPECS[cid];
                const selected = config.p1Class === cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    data-testid={`p1-class-${cid}`}
                    onClick={() => update({ p1Class: cid })}
                    className={`rounded-lg text-left p-2.5 border-2 transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                      selected
                        ? 'bg-[#fff9e0] border-[#054276] shadow-[0_3px_0_#054276] -translate-y-0.5'
                        : 'bg-[#fdfcf9] border-[#c8c0ae] hover:border-[#054276]'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <Portrait cls={cid} size={36} />
                        <div className="font-display text-sm font-bold text-[#102a43] leading-tight whitespace-nowrap">
                          {spec.nameKo}
                        </div>
                      </div>
                      <div className="text-[11px] font-medium text-[#486581] leading-tight">
                        {spec.weaponNameKo}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono-hud text-[#334e68] pt-1.5 border-t border-[#e5dfd2] whitespace-nowrap">
                      <span>체력 {spec.maxHp}</span>
                      <span className={cid === 'mj' ? 'text-[#b45309] font-bold' : 'text-[#627d98]'}>
                        {cid === 'mj' ? '180cm' : '160cm'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Match Configuration Sheet */}
          <div className="flex-1 rounded-xl bg-[#fdfcf9] border-2 border-[#054276] shadow-[0_4px_0_#054276] p-4 flex flex-col justify-between gap-3.5">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
              {/* Opponents & Mode Options */}
              <div className="md:col-span-7 flex flex-col justify-between gap-3">
                {/* Opponent P2 / AI 2 */}
                <div>
                  <div className="text-xs font-bold text-[#102a43] mb-1.5">
                    {config.mode === 'ffa3'
                      ? '상대 친구 1 (AI 2)'
                      : config.mode === 'ai'
                        ? '상대 친구 (AI)'
                        : '플레이어 2 친구'}
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {CLASS_ORDER.map((cid) => (
                      <button
                        key={cid}
                        type="button"
                        data-testid={`p2-class-${cid}`}
                        onClick={() => update({ p2Class: cid })}
                        className={`rounded-md py-1.5 px-1 text-[11px] font-bold border-2 whitespace-nowrap cursor-pointer transition-colors ${
                          config.p2Class === cid
                            ? 'bg-[#dc2626] text-white border-[#881337]'
                            : 'bg-[#f4f0e6] text-[#102a43] border-[#d6cfc0] hover:border-[#054276]'
                        }`}
                      >
                        {CLASS_SPECS[cid].nameKo}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Extra AI 3 Picker for 1:1:1 FFA */}
                {config.mode === 'ffa3' && (
                  <div>
                    <div className="text-xs font-bold text-[#102a43] mb-1.5">
                      상대 친구 2 (AI 3)
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {CLASS_ORDER.map((cid) => (
                        <button
                          key={cid}
                          type="button"
                          data-testid={`p3-class-${cid}`}
                          onClick={() => update({ p3Class: cid })}
                          className={`rounded-md py-1.5 px-1 text-[11px] font-bold border-2 whitespace-nowrap cursor-pointer transition-colors ${
                            config.p3Class === cid
                              ? 'bg-[#d97706] text-white border-[#92400e]'
                              : 'bg-[#f4f0e6] text-[#102a43] border-[#d6cfc0] hover:border-[#054276]'
                          }`}
                        >
                          {CLASS_SPECS[cid].nameKo}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Difficulty OR Visual Zero-Overlap Keyboard Split */}
                {config.mode !== 'local2p' ? (
                  <div>
                    <div className="text-xs font-bold text-[#102a43] mb-1.5">AI 난이도</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'easy', label: '쉬움' },
                          { id: 'normal', label: '보통' },
                          { id: 'hard', label: '어려움' },
                        ] as Array<{ id: Difficulty; label: string }>
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => update({ difficulty: d.id })}
                          className={`rounded-md py-1.5 px-2 text-xs font-bold border-2 whitespace-nowrap cursor-pointer transition-colors ${
                            config.difficulty === d.id
                              ? 'bg-[#054276] text-white border-[#054276]'
                              : 'bg-[#f4f0e6] text-[#243b53] border-[#d6cfc0] hover:border-[#054276]'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div data-testid="local2p-keymap" className="space-y-1.5 pt-1 border-t border-[#e5dfd2]">
                    <div className="flex items-center justify-between text-xs font-bold text-[#102a43]">
                      <span>손 동선 분리 키 배치 (겹침 없음)</span>
                      <span className="text-[10px] font-medium text-[#486581]">가운데 G·H 공백</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <div className="flex items-center gap-1">
                        <span className="font-bold text-[#0369a1] mr-0.5">P1</span>
                        <KeyCap label="WASD" sub="이동" tone="p1" />
                        <KeyCap label="F" sub="공격" tone="p1" />
                        <KeyCap label="Q/E" sub="스킬" tone="p1" />
                        <KeyCap label="L-Shift" sub="구르기" tone="p1" />
                      </div>
                      <KeyCap label="G·H" sub="간격" tone="gap" />
                      <div className="flex items-center gap-1">
                        <span className="font-bold text-[#be123c] mr-0.5">P2</span>
                        <KeyCap label="J" sub="공격" tone="p2" />
                        <KeyCap label="K/L" sub="스킬" tone="p2" />
                        <KeyCap label="←↑↓→" sub="이동" tone="p2" />
                        <KeyCap label="R-Shift" sub="구르기" tone="p2" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Real Stage Photo Selector (1F -> 2F -> 3F) */}
              <div className="md:col-span-5 flex flex-col justify-between gap-2">
                <div className="text-xs font-bold text-[#102a43]">결투장</div>
                <div className="grid grid-cols-3 gap-1.5 flex-1">
                  {ARENA_ORDER.map((aid: ArenaId) => {
                    const arena = ARENAS[aid];
                    const selected = config.arenaId === aid;
                    return (
                      <button
                        key={aid}
                        type="button"
                        data-testid={`arena-${aid}`}
                        onClick={() => update({ arenaId: aid })}
                        className={`relative rounded-lg overflow-hidden min-h-[112px] border-2 cursor-pointer transition-all text-left flex flex-col justify-end bg-[#1e293b] ${
                          selected
                            ? 'border-[#f5b800] ring-2 ring-[#054276] -translate-y-0.5 shadow-[0_3px_0_#054276]'
                            : 'border-[#054276]/50 hover:border-[#054276]'
                        }`}
                      >
                        <img
                          src={arena.backdropImage}
                          alt={arena.nameKo}
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0b1f33]/85 via-transparent to-transparent" />
                        <div className="relative p-1.5">
                          <div className="text-[10px] font-bold text-white leading-tight whitespace-nowrap drop-shadow">
                            {arena.nameKo}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="w-full py-3 rounded-xl bg-[#f5b800] hover:bg-[#ffc824] border-[3px] border-[#102a43] shadow-[0_5px_0_#102a43] active:translate-y-[2px] active:shadow-[0_2px_0_#102a43] text-[#102a43] font-arcade text-xl tracking-wide flex items-center justify-center gap-2.5 cursor-pointer whitespace-nowrap transition-all"
            >
              <Swords className="w-5 h-5" />
              <span>대결 시작</span>
            </button>
          </div>
        </section>
      </main>

      {/* MINIMAL CONTROLS STRIP */}
      <footer className="max-w-7xl w-full mx-auto flex items-center justify-center gap-3 border-t border-[#c8c0ae]/80 pt-1.5 text-[10px] font-mono-hud font-semibold text-[#486581]">
        {config.mode === 'local2p' ? (
          <span>P1: WASD · F · Q/E · L-Shift &nbsp;|&nbsp; P2: ←↑↓→ · J · K/L · R-Shift</span>
        ) : (
          <span>A/D · W/Space · L-Shift · 좌클릭 · Q/E · H</span>
        )}
      </footer>
    </div>
  );
};
