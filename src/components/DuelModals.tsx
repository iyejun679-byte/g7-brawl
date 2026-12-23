import React, { useEffect } from 'react';
import type { DuelHudSnapshot, FighterId, TacticalPerk } from '../game2d/types';

interface RoundDraftModalProps {
  hud: DuelHudSnapshot;
  onSelectPerk: (perkId: TacticalPerk['id']) => void;
}

export const DuelRoundDraftModal: React.FC<RoundDraftModalProps> = ({
  hud,
  onSelectPerk,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Digit1' && hud.draftOptions[0]) {
        onSelectPerk(hud.draftOptions[0].id);
      } else if (e.code === 'Digit2' && hud.draftOptions[1]) {
        onSelectPerk(hud.draftOptions[1].id);
      } else if (e.code === 'Digit3' && hud.draftOptions[2]) {
        onSelectPerk(hud.draftOptions[2].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.draftOptions, onSelectPerk]);

  const scoreLabel =
    hud.mode === 'ffa3'
      ? `${hud.p1Wins} : ${hud.p2Wins} : ${hud.p3Wins}`
      : `${hud.p1Wins} : ${hud.p2Wins}`;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#102a43]/55 p-4 text-[#102a43]">
      <div className="rounded-xl bg-[#fdfcf9] border-2 border-[#054276] shadow-[0_6px_0_#054276] w-full max-w-2xl p-6">
        <div className="flex items-center justify-between border-b-2 border-[#054276]/15 pb-3 mb-4">
          <div>
            <div className="text-xs font-bold text-[#054276]">{hud.roundNumber}라운드 종료</div>
            <h2 className="font-arcade text-2xl text-[#102a43] mt-0.5">
              학교 특전 1종 선택 (키보드 1·2·3)
            </h2>
          </div>
          <div className="text-right font-mono-hud">
            <div className="text-base font-bold text-[#102a43]">{scoreLabel}</div>
            {hud.p1Streak >= 2 && (
              <div className="text-xs font-bold text-[#b45309]">{hud.p1Streak}연승</div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {hud.draftOptions.map((perk, idx) => (
            <button
              key={perk.id}
              type="button"
              data-testid={`draft-perk-${perk.id}`}
              onClick={() => onSelectPerk(perk.id)}
              className="rounded-lg text-left p-4 border-2 bg-[#f4f0e6] hover:bg-[#fff9e0] border-[#c8c0ae] hover:border-[#054276] flex flex-col justify-between gap-3 transition-colors cursor-pointer"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="rounded px-1.5 py-0.5 bg-[#f5b800] border border-[#102a43] text-[#102a43] font-mono-hud text-[11px] font-bold">
                    {idx + 1}
                  </span>
                  <span className="text-[11px] font-semibold text-[#054276]">{perk.tagKo}</span>
                </div>
                <div className="font-display text-lg font-bold text-[#102a43]">{perk.nameKo}</div>
                <p className="text-xs text-[#334e68] leading-relaxed mt-1.5">{perk.descKo}</p>
              </div>
              <div className="text-[11px] font-bold text-[#054276] pt-2 border-t border-[#d6cfc0]">
                {hud.roundNumber + 1}라운드 시작
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onToTitle: () => void;
}

export const DuelPauseModal: React.FC<PauseModalProps> = ({
  onResume,
  onRestart,
  onToTitle,
}) => (
  <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#102a43]/50 p-4 text-[#102a43]">
    <div className="rounded-xl bg-[#fdfcf9] border-2 border-[#054276] shadow-[0_6px_0_#054276] w-full max-w-sm p-6 text-center">
      <div className="text-xs font-bold text-[#054276] mb-1">대결 메뉴</div>
      <h2 className="font-arcade text-2xl text-[#102a43] mb-5">일시 정지</h2>
      <div className="flex flex-col gap-2.5">
        <button
          type="button"
          onClick={onResume}
          className="rounded-lg w-full py-3 bg-[#f5b800] hover:bg-[#ffc824] border-2 border-[#102a43] shadow-[0_3px_0_#102a43] text-[#102a43] font-bold text-sm cursor-pointer"
        >
          계속 싸우기
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="rounded-lg w-full py-2.5 bg-[#f4f0e6] hover:bg-[#e6e0d2] border-2 border-[#054276] text-[#102a43] font-semibold text-sm cursor-pointer"
        >
          다시 시작
        </button>
        <button
          type="button"
          onClick={onToTitle}
          className="rounded-lg w-full py-2.5 bg-white hover:bg-[#f4f0e6] border border-[#b6ae9d] text-[#334e68] text-sm cursor-pointer"
        >
          친구 선택 화면으로
        </button>
      </div>
    </div>
  </div>
);

interface GameOverModalProps {
  winner: FighterId;
  hud: DuelHudSnapshot;
  onPlayAgain: () => void;
  onToTitle: () => void;
}

export const DuelGameOverModal: React.FC<GameOverModalProps> = ({
  winner,
  hud,
  onPlayAgain,
  onToTitle,
}) => {
  const didLocalWin = winner === 'p1';
  const accuracy =
    hud.stats.p1Attacks > 0
      ? Math.round((hud.stats.p1Hits / hud.stats.p1Attacks) * 100)
      : 0;

  const headline =
    hud.mode === 'ffa3'
      ? winner === 'p1'
        ? '삼자 난투 우승!'
        : winner === 'p2'
          ? 'AI 2 최종 우승!'
          : 'AI 3 최종 우승!'
      : hud.mode === 'ai'
        ? didLocalWin
          ? '1:1 난투 승리!'
          : '아쉬운 패배!'
        : winner === 'p1'
          ? '플레이어 1 승리!'
          : '플레이어 2 승리!';

  const finalScore =
    hud.mode === 'ffa3'
      ? `${hud.p1Wins} : ${hud.p2Wins} : ${hud.p3Wins}`
      : `${hud.p1Wins} : ${hud.p2Wins}`;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#102a43]/55 p-4 text-[#102a43]">
      <div className="rounded-xl bg-[#fdfcf9] border-2 border-[#054276] shadow-[0_6px_0_#054276] w-full max-w-md p-7 text-center">
        <div className="text-xs font-bold text-[#054276] mb-1">경기 종료</div>
        <h2
          className={`font-arcade text-3xl mb-1 ${
            didLocalWin ? 'text-[#054276]' : 'text-[#be123c]'
          }`}
        >
          {headline}
        </h2>
        <p className="text-sm text-[#334e68] font-mono-hud font-bold mb-5">
          최종 스코어 {finalScore}
        </p>

        <div className="grid grid-cols-3 gap-2 mb-5 font-mono-hud border-y border-[#e5dfd2] py-4">
          <div>
            <div className="text-[11px] font-sans text-[#627d98]">공격 횟수</div>
            <div className="text-lg font-bold text-[#102a43] mt-0.5">{hud.stats.p1Attacks}회</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#627d98]">적중률</div>
            <div className="text-lg font-bold text-[#b45309] mt-0.5">{accuracy}%</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#627d98]">누적 피해</div>
            <div className="text-lg font-bold text-[#047857] mt-0.5">{hud.stats.p1Damage}</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#627d98]">스킬 활용</div>
            <div className="text-lg font-bold text-[#0369a1] mt-0.5">{hud.stats.p1SkillsUsed}회</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#627d98]">거점 점령</div>
            <div className="text-lg font-bold text-[#b45309] mt-0.5">{hud.stats.p1Captures}회</div>
          </div>
          <div>
            <div className="text-[11px] font-sans text-[#627d98]">전투 시간</div>
            <div className="text-lg font-bold text-[#102a43] mt-0.5">
              {Math.round(hud.stats.elapsedSec)}초
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="rounded-lg w-full py-3 bg-[#f5b800] hover:bg-[#ffc824] border-2 border-[#102a43] shadow-[0_3px_0_#102a43] text-[#102a43] font-bold text-sm cursor-pointer"
          >
            다시 싸우기
          </button>
          <button
            type="button"
            onClick={onToTitle}
            className="rounded-lg w-full py-2.5 bg-[#f4f0e6] hover:bg-[#e6e0d2] border-2 border-[#054276] text-[#102a43] font-semibold text-sm cursor-pointer"
          >
            친구 · 맵 변경
          </button>
        </div>
      </div>
    </div>
  );
};
