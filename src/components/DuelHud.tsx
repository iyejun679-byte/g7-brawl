import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Pause, Volume2, VolumeX, Zap } from 'lucide-react';
import { CLASS_SPECS, LAPTOP_LABEL_KO } from '../game2d/rules';
import type { DuelHudSnapshot, SkillSlot } from '../game2d/types';

interface DuelHudProps {
  hud: DuelHudSnapshot;
  onTriggerSkill: (slot: SkillSlot) => void;
  onToggleMute: () => void;
  onPause: () => void;
}

const PERK_LABEL: Record<string, string> = {
  extra_cushion: '매점 패딩',
  energy_drink: '핫식스',
  heavy_swing: '물리 스윙',
  gym_shoes: '에어 운동화',
};

export const DuelHud: React.FC<DuelHudProps> = ({
  hud,
  onTriggerSkill,
  onToggleMute,
  onPause,
}) => {
  const [skillBarHidden, setSkillBarHidden] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyH') {
        setSkillBarHidden((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const p1Spec = CLASS_SPECS[hud.p1.cls];
  const p2Spec = CLASS_SPECS[hud.p2.cls];
  const p3Spec = hud.p3 ? CLASS_SPECS[hud.p3.cls] : null;

  const isFfa3 = hud.mode === 'ffa3' && Boolean(hud.p3 && p3Spec);

  const injuryBadges: string[] = [];
  if (hud.p1.injuries.head >= 0.45) injuryBadges.push('머리 부상');
  if (hud.p1.injuries.torso >= 0.45) injuryBadges.push('몸통 부상');
  if (hud.p1.injuries.legs >= 0.45) injuryBadges.push('다리 부상');

  const capRatio = Math.min(100, Math.abs(hud.captureProgress));
  const capColor =
    hud.captureOwner === 'p3'
      ? 'bg-amber-500'
      : hud.captureProgress > 0
        ? 'bg-[#0369a1]'
        : hud.captureProgress < 0
          ? 'bg-rose-600'
          : 'bg-[#cbd2d9]';

  const captureLabel =
    hud.captureOwner === null
      ? '중앙 거점 중립'
      : hud.captureOwner === 'p1'
        ? 'P1 거점 확보'
        : hud.captureOwner === 'p3'
          ? 'AI 3 점령'
          : '상대 점령';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none text-[#102a43]">
      {/* TOP MATCH SCOREBOARD (Warm School Cardstock) */}
      <div className="fixed top-2.5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
        {isFfa3 && hud.p3 && p3Spec ? (
          <div
            data-testid="scoreboard-ffa3"
            className="rounded-lg flex items-stretch bg-[#fdfcf9]/96 border-2 border-[#054276] px-3 py-1.5 gap-2.5 shadow-[0_3px_0_rgba(5,66,118,0.35)]"
          >
            {/* P1 */}
            <div className="w-40 md:w-48 flex flex-col justify-between">
              <div className="flex items-baseline justify-between mb-0.5">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="rounded text-[9px] font-mono-hud font-bold px-1 py-0.5 bg-[#054276] text-white shrink-0">
                    P1
                  </span>
                  <span className="font-display text-xs font-bold text-[#102a43] truncate">
                    {p1Spec.nameKo}
                  </span>
                </div>
                <span data-testid="p1-hp" className="font-mono-hud text-sm font-bold text-[#102a43]">
                  {hud.p1.hp}
                </span>
              </div>
              <div className="relative w-full h-2.5 rounded-sm bg-[#e6e0d2] border border-[#054276]/40 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-200"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p1.trailHp / hud.p1.maxHp) * 100))}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 bg-[#10b981]"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p1.hp / hud.p1.maxHp) * 100))}%` }}
                />
              </div>
              <div className="flex items-center gap-1 mt-1">
                {Array.from({ length: hud.roundsToWin }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`w-3.5 h-1.5 rounded-xs ${
                      idx < hud.p1Wins ? 'bg-[#054276]' : 'bg-[#d9d2c5]'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Center Round */}
            <div className="px-2.5 border-x border-[#d6cfc0] flex flex-col justify-center text-center shrink-0 min-w-[78px]">
              <div className="text-[9px] font-bold text-[#054276]">{hud.roundNumber}R 삼자난투</div>
              <div className="font-mono-hud text-sm font-bold text-[#102a43] leading-tight">
                {hud.p1Wins}:{hud.p2Wins}:{hud.p3Wins}
              </div>
              <div className="text-[9px] text-[#486581]">{captureLabel}</div>
            </div>

            {/* AI 2 */}
            <div className="w-40 md:w-44 flex flex-col justify-between">
              <div className="flex items-baseline justify-between mb-0.5">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="rounded text-[9px] font-mono-hud font-bold px-1 py-0.5 bg-[#dc2626] text-white shrink-0">
                    AI2
                  </span>
                  <span className="font-display text-xs font-bold text-[#102a43] truncate">
                    {p2Spec.nameKo}
                  </span>
                </div>
                <span data-testid="p2-hp" className="font-mono-hud text-sm font-bold text-[#102a43]">
                  {hud.p2.hp <= 0 ? 'KO' : hud.p2.hp}
                </span>
              </div>
              <div className="relative w-full h-2.5 rounded-sm bg-[#e6e0d2] border border-[#dc2626]/40 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-rose-200"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p2.trailHp / hud.p2.maxHp) * 100))}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 bg-[#ef4444]"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p2.hp / hud.p2.maxHp) * 100))}%` }}
                />
              </div>
              <div className="flex items-center gap-1 mt-1">
                {Array.from({ length: hud.roundsToWin }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`w-3.5 h-1.5 rounded-xs ${
                      idx < hud.p2Wins ? 'bg-[#dc2626]' : 'bg-[#d9d2c5]'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* AI 3 */}
            <div className="w-40 md:w-44 flex flex-col justify-between">
              <div className="flex items-baseline justify-between mb-0.5">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="rounded text-[9px] font-mono-hud font-bold px-1 py-0.5 bg-[#d97706] text-white shrink-0">
                    AI3
                  </span>
                  <span className="font-display text-xs font-bold text-[#102a43] truncate">
                    {p3Spec.nameKo}
                  </span>
                </div>
                <span data-testid="p3-hp" className="font-mono-hud text-sm font-bold text-[#102a43]">
                  {hud.p3.ko || hud.p3.hp <= 0 ? 'KO' : hud.p3.hp}
                </span>
              </div>
              <div className="relative w-full h-2.5 rounded-sm bg-[#e6e0d2] border border-[#d97706]/40 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-200"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p3.trailHp / hud.p3.maxHp) * 100))}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 bg-[#f59e0b]"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p3.hp / hud.p3.maxHp) * 100))}%` }}
                />
              </div>
              <div className="flex items-center gap-1 mt-1">
                {Array.from({ length: hud.roundsToWin }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`w-3.5 h-1.5 rounded-xs ${
                      idx < hud.p3Wins ? 'bg-[#d97706]' : 'bg-[#d9d2c5]'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg flex items-stretch bg-[#fdfcf9]/96 border-2 border-[#054276] px-4 py-2 gap-3.5 shadow-[0_3px_0_rgba(5,66,118,0.35)]">
            {/* P1 Bar */}
            <div className="w-52 md:w-64 flex flex-col justify-between">
              <div className="flex items-baseline justify-between mb-1">
                <div className="flex items-center gap-1.5">
                  <span className="rounded font-mono-hud text-[10px] font-bold px-1.5 py-0.5 bg-[#054276] text-white">
                    P1
                  </span>
                  <span className="font-display text-sm font-bold text-[#102a43] whitespace-nowrap">
                    {p1Spec.displayName}
                    {hud.p1.cls === 'mj' ? ' 180cm' : ''}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5 font-mono-hud">
                  {hud.p1.shield > 0 && (
                    <span className="text-[11px] text-[#0369a1] font-bold">+{hud.p1.shield}</span>
                  )}
                  <span data-testid="p1-hp" className="text-base font-bold text-[#102a43] leading-none">
                    {hud.p1.hp}
                  </span>
                </div>
              </div>

              {hud.p1.maxShield > 0 && (
                <div className="w-full h-1 bg-[#e6e0d2] mb-0.5 overflow-hidden rounded-full">
                  <div
                    className="h-full bg-[#0284c7]"
                    style={{ width: `${Math.max(0, Math.min(100, (hud.p1.shield / hud.p1.maxShield) * 100))}%` }}
                  />
                </div>
              )}

              <div className="relative w-full h-3 rounded-sm bg-[#e6e0d2] border border-[#054276]/45 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-200"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p1.trailHp / hud.p1.maxHp) * 100))}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 bg-[#10b981]"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p1.hp / hud.p1.maxHp) * 100))}%` }}
                />
              </div>

              <div className="flex items-center justify-between mt-1.5">
                <div className="flex items-center gap-1.5">
                  {Array.from({ length: hud.roundsToWin }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`w-4 h-1.5 rounded-xs ${
                        idx < hud.p1Wins ? 'bg-[#054276]' : 'bg-[#d9d2c5]'
                      }`}
                    />
                  ))}
                </div>
                {hud.p1Streak >= 2 && (
                  <span className="text-[10px] font-mono-hud font-bold text-[#b45309]">
                    {hud.p1Streak}연승
                  </span>
                )}
              </div>
            </div>

            {/* Center Score */}
            <div className="px-3.5 border-x border-[#d6cfc0] text-center shrink-0 min-w-[100px] flex flex-col justify-between">
              <div className="text-[10px] font-bold text-[#054276]">{hud.roundNumber}라운드</div>
              <div className="font-mono-hud text-lg font-bold text-[#102a43] leading-none my-0.5">
                {hud.p1Wins} : {hud.p2Wins}
              </div>
              <div className="text-[10px] font-medium text-[#486581]">{captureLabel}</div>
              <div className="w-full h-1 bg-[#e6e0d2] mt-1 overflow-hidden rounded-full">
                <div className={`h-full ${capColor}`} style={{ width: `${capRatio}%` }} />
              </div>
            </div>

            {/* P2 / AI Bar */}
            <div className="w-52 md:w-64 flex flex-col justify-between">
              <div className="flex items-baseline justify-between mb-1">
                <div className="flex items-baseline gap-1.5 font-mono-hud">
                  <span data-testid="p2-hp" className="text-base font-bold text-[#102a43] leading-none">
                    {hud.p2.hp}
                  </span>
                  {hud.p2.shield > 0 && (
                    <span className="text-[11px] text-[#0369a1] font-bold">+{hud.p2.shield}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-sm font-bold text-[#102a43] whitespace-nowrap">
                    {p2Spec.displayName}
                    {hud.p2.cls === 'mj' ? ' 180cm' : ''}
                  </span>
                  <span className="rounded font-mono-hud text-[10px] font-bold px-1.5 py-0.5 bg-[#dc2626] text-white">
                    {hud.p2.isBot ? 'AI' : 'P2'}
                  </span>
                </div>
              </div>

              <div className="w-full h-1 bg-[#e6e0d2] mb-0.5 overflow-hidden flex justify-end rounded-full">
                <div
                  className="h-full bg-[#0284c7]"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p2.shield / 60) * 100))}%` }}
                />
              </div>

              <div className="relative w-full h-3 rounded-sm bg-[#e6e0d2] border border-[#dc2626]/45 overflow-hidden">
                <div
                  className="absolute inset-y-0 right-0 bg-rose-200"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p2.trailHp / hud.p2.maxHp) * 100))}%` }}
                />
                <div
                  className="absolute inset-y-0 right-0 bg-[#ef4444]"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.p2.hp / hud.p2.maxHp) * 100))}%` }}
                />
              </div>

              <div className="flex items-center justify-end gap-1.5 mt-1.5">
                {Array.from({ length: hud.roundsToWin }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`w-4 h-1.5 rounded-xs ${
                      idx < hud.p2Wins ? 'bg-[#dc2626]' : 'bg-[#d9d2c5]'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {(hud.p1Perks.length > 0 || hud.roundMissionText) && (
          <div className="rounded px-2.5 py-0.5 bg-[#fdfcf9]/92 border border-[#054276]/30 text-[10px] font-bold text-[#054276] whitespace-nowrap">
            {hud.roundMissionText}
            {hud.p1Perks.length > 0 && (
              <span>
                {hud.roundMissionText ? ' · ' : ''}
                {hud.p1Perks.map((p) => PERK_LABEL[p] || p).join(' · ')}
              </span>
            )}
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Sound Mute & Pause Utility Buttons */}
      <div className="fixed top-2.5 right-3.5 flex items-center gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          aria-label={hud.muted ? '소리 켜기' : '음소거'}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="rounded-lg p-2 bg-[#fdfcf9]/95 hover:bg-[#fff9e0] border-2 border-[#054276] text-[#054276] shadow-[0_2px_0_#054276] cursor-pointer"
        >
          {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="일시정지"
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          className="rounded-lg p-2 bg-[#fdfcf9]/95 hover:bg-[#fff9e0] border-2 border-[#054276] text-[#054276] shadow-[0_2px_0_#054276] cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>

      {/* CENTER ROUND / KO BANNER */}
      {hud.roundBannerText && (
        <div className="rounded-lg fixed top-32 left-1/2 -translate-x-1/2 px-7 py-2 bg-[#fdfcf9]/96 border-2 border-[#054276] shadow-[0_4px_0_#054276] font-arcade text-2xl md:text-3xl text-[#054276] whitespace-nowrap">
          {hud.roundBannerText}
        </div>
      )}

      {/* BOTTOM-LEFT: Ultra-Compact Arcade Skill Keycaps */}
      {skillBarHidden ? (
        <div
          data-testid="skill-bar-collapsed"
          className="rounded-lg fixed bottom-2 left-2 bg-[#fdfcf9]/95 border-2 border-[#054276] shadow-[0_2px_0_#054276] px-2 py-1 flex items-center gap-2 pointer-events-auto"
        >
          <span className="font-display text-[11px] font-bold text-[#102a43] whitespace-nowrap">
            {p1Spec.nameKo}
          </span>
          <span className="text-[10px] font-mono-hud text-[#334e68] whitespace-nowrap">
            Q {hud.p1.skills[0].ready ? 'OK' : `${hud.p1.skills[0].cooldown.toFixed(0)}s`} · E{' '}
            {hud.p1.skills[1].ready ? 'OK' : `${hud.p1.skills[1].cooldown.toFixed(0)}s`}
          </span>
          <button
            type="button"
            tabIndex={-1}
            data-testid="toggle-skill-bar"
            onClick={(e) => {
              e.currentTarget.blur();
              setSkillBarHidden(false);
            }}
            className="rounded inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-[#054276] text-white text-[9px] font-bold cursor-pointer whitespace-nowrap"
          >
            <ChevronUp className="w-2.5 h-2.5" />
            H
          </button>
        </div>
      ) : (
        <div
          data-testid="skill-bar-expanded"
          className="rounded-xl fixed bottom-2 left-2 bg-[#fdfcf9]/96 border-2 border-[#054276] shadow-[0_3px_0_rgba(5,66,118,0.45)] px-2 py-1.5 flex flex-col gap-1 pointer-events-auto w-[216px]"
        >
          {/* Compact Top Identity + Status Badges */}
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1 min-w-0 truncate">
              <span className="font-display text-[10px] font-bold text-[#102a43] whitespace-nowrap">
                {p1Spec.nameKo}
              </span>
              {hud.p1.cls === 'ian' && (
                <span
                  data-testid="ian-ai-badge"
                  className="text-[9px] font-bold text-[#0369a1] whitespace-nowrap truncate"
                >
                  · {hud.p1.ianAiMimicLabel}
                </span>
              )}
              {hud.p1.ianPunchActive && (
                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-[#dc2626] whitespace-nowrap">
                  <Zap className="w-2.5 h-2.5" />
                  죽빵 각!
                </span>
              )}
              {!hud.p1.ianPunchActive && hud.p1.activeBuffs.slice(0, 1).map((b) => (
                <span key={b} className="text-[9px] font-bold text-[#047857] whitespace-nowrap truncate">
                  · {b}
                </span>
              ))}
              {hud.p1.debuffs.slice(0, 1).map((d) => (
                <span key={d} className="text-[9px] font-bold text-[#be123c] whitespace-nowrap truncate">
                  · {d}
                </span>
              ))}
              {hud.p1.debuffs.length === 0 && injuryBadges.length > 0 && (
                <span className="text-[9px] font-bold text-[#b91c1c] whitespace-nowrap">
                  · {injuryBadges[0]}
                </span>
              )}
            </div>

            <button
              type="button"
              tabIndex={-1}
              data-testid="toggle-skill-bar"
              aria-label="스킬바 숨기기"
              onClick={(e) => {
                e.currentTarget.blur();
                setSkillBarHidden(true);
              }}
              className="rounded inline-flex items-center px-1 py-0.5 bg-[#e6e0d2] hover:bg-[#dad2c0] text-[9px] font-bold text-[#102a43] cursor-pointer shrink-0"
            >
              <ChevronDown className="w-2.5 h-2.5" />
            </button>
          </div>

          {/* Sean Laptop Model + Durability / Reload */}
          {hud.p1.cls === 'sean' && (
            <div data-testid="sean-laptop-hud" className="flex items-center gap-1.5">
              <span className="text-[9px] font-mono-hud font-bold text-[#054276] whitespace-nowrap">
                {hud.p1.seanLaptopReloadTimer > 0
                  ? `교체 ${hud.p1.seanLaptopReloadTimer.toFixed(1)}s`
                  : `${LAPTOP_LABEL_KO[hud.p1.seanLaptopKind]} ${hud.p1.seanLaptopHp}/${hud.p1.seanLaptopMaxHp}`}
              </span>
              <div className="flex-1 h-1.5 rounded-full bg-[#e6e0d2] overflow-hidden">
                <div
                  className={`h-full ${
                    hud.p1.seanLaptopReloadTimer > 0
                      ? 'bg-[#f59e0b]'
                      : hud.p1.seanLaptopHp <= 1
                        ? 'bg-[#ef4444]'
                        : 'bg-[#0284c7]'
                  }`}
                  style={{
                    width: `${
                      hud.p1.seanLaptopReloadTimer > 0
                        ? Math.max(
                            5,
                            Math.round(
                              (1 - hud.p1.seanLaptopReloadTimer / Math.max(0.2, hud.p1.seanLaptopReloadMax)) * 100,
                            ),
                          )
                        : Math.round((hud.p1.seanLaptopHp / Math.max(1, hud.p1.seanLaptopMaxHp)) * 100)
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Ian 20-Chopsticks Bundle + Reload */}
          {hud.p1.cls === 'ian' && (
            <div data-testid="ian-chopstick-hud" className="flex items-center gap-1.5">
              <span className="text-[9px] font-mono-hud font-bold text-[#b45309] whitespace-nowrap">
                {hud.p1.ianReloadTimer > 0
                  ? `젓가락 뜯는 중 ${hud.p1.ianReloadTimer.toFixed(1)}s`
                  : `젓가락 ${hud.p1.ianChopsticks}/${hud.p1.ianChopstickMax}`}
              </span>
              <div className="flex-1 h-1.5 rounded-full bg-[#e6e0d2] overflow-hidden">
                <div
                  className={`h-full ${
                    hud.p1.ianReloadTimer > 0
                      ? 'bg-[#f59e0b]'
                      : hud.p1.ianChopsticks <= 4
                        ? 'bg-[#ef4444]'
                        : 'bg-[#d97706]'
                  }`}
                  style={{
                    width: `${
                      hud.p1.ianReloadTimer > 0
                        ? Math.max(5, Math.round((1 - hud.p1.ianReloadTimer / 1.25) * 100))
                        : Math.round((hud.p1.ianChopsticks / Math.max(1, hud.p1.ianChopstickMax)) * 100)
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Jun Charge + 3 Golf Balls */}
          {hud.p1.cls === 'jun' && (
            <div data-testid="jun-golf-hud" className="flex items-center gap-1.5">
              <span className="text-[9px] font-mono-hud font-bold text-[#b45309] whitespace-nowrap">
                {hud.p1.junECharging
                  ? `E ${Math.round(hud.p1.junEChargeRatio * 100)}%`
                  : hud.p1.charging
                    ? `샷 ${Math.round(hud.p1.chargeRatio * 100)}%`
                    : `공 ${hud.p1.junBalls}/${hud.p1.junBallMax}`}
              </span>
              <div className="flex items-center gap-0.5">
                {Array.from({ length: hud.p1.junBallMax }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`w-2 h-2 rounded-full border ${
                      idx < hud.p1.junBalls
                        ? 'bg-white border-[#102a43]'
                        : 'bg-[#d9d2c5] border-[#9fb3c8]'
                    }`}
                  />
                ))}
              </div>
              <div className="flex-1 h-1.5 rounded-full bg-[#e6e0d2] overflow-hidden">
                <div
                  className={`h-full ${hud.p1.junECharging ? 'bg-[#0284c7]' : 'bg-[#f59e0b]'}`}
                  style={{
                    width: `${Math.round(Math.max(hud.p1.chargeRatio, hud.p1.junEChargeRatio) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Ultra-Compact 2 Skill Keycaps [Q][E] */}
          <div className="grid grid-cols-2 gap-1">
            {hud.p1.skills.map((sk, idx) => {
              const specSkill = p1Spec.skills[idx];
              const isActive = sk.activeRemaining > 0 && sk.maxDuration > 0.4;
              const activePct = isActive
                ? Math.min(100, (sk.activeRemaining / sk.maxDuration) * 100)
                : 0;
              const cdPct =
                !sk.ready && sk.maxCooldown > 0
                  ? Math.min(100, (sk.cooldown / sk.maxCooldown) * 100)
                  : 0;
              return (
                <button
                  key={sk.id}
                  type="button"
                  tabIndex={-1}
                  data-testid={`hud-skill-${sk.keyHint.toLowerCase()}`}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onTriggerSkill(idx as SkillSlot);
                  }}
                  className={`rounded-md relative text-left px-1.5 py-1 border-2 cursor-pointer transition-colors overflow-hidden ${
                    isActive
                      ? 'bg-[#e0f2fe] border-[#0369a1]'
                      : sk.ready
                        ? 'bg-[#f4f0e6] border-[#054276] hover:bg-[#fff9e0]'
                        : 'bg-[#ebe6da] border-[#b6ae9d]'
                  }`}
                >
                  {!sk.ready && (
                    <div
                      className="absolute inset-y-0 left-0 bg-[#9fb3c8]/35 pointer-events-none"
                      style={{ width: `${cdPct}%` }}
                    />
                  )}
                  <div className="relative flex items-center justify-between gap-1">
                    <span
                      className="rounded inline-flex items-center justify-center w-4 h-4 text-[9px] font-mono-hud font-bold text-[#102a43] border border-[#102a43] shrink-0"
                      style={{ backgroundColor: sk.ready || isActive ? specSkill.color : '#cbd2d9' }}
                    >
                      {sk.keyHint}
                    </span>
                    <span className="text-[9px] font-mono-hud font-bold text-[#102a43] whitespace-nowrap">
                      {isActive
                        ? `${sk.activeRemaining.toFixed(1)}s`
                        : sk.ready
                          ? 'OK'
                          : `${sk.cooldown.toFixed(1)}s`}
                    </span>
                  </div>
                  <div className="relative text-[10px] font-bold text-[#102a43] mt-0.5 whitespace-nowrap truncate">
                    {sk.nameKo}
                  </div>
                  {isActive && (
                    <div
                      className="absolute bottom-0 left-0 h-0.5 bg-[#0369a1]"
                      style={{ width: `${activePct}%` }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* BOTTOM-RIGHT (Local 2P Mode — Non-overlapping key reminder) */}
      {hud.mode === 'local2p' && (
        <div
          data-testid="local2p-hud-reminder"
          className="rounded-lg fixed bottom-2 right-2.5 bg-[#fdfcf9]/95 border-2 border-[#dc2626] shadow-[0_3px_0_rgba(190,18,60,0.35)] px-3 py-1.5"
        >
          <div className="text-[11px] font-bold text-[#be123c]">
            P2 · {p2Spec.nameKo} ({p2Spec.weaponNameKo})
          </div>
          <div className="text-[10px] text-[#334e68] mt-0.5 font-mono-hud">
            ←↑↓→ 이동 · J 공격 · K/L 스킬 · R-Shift 구르기
          </div>
        </div>
      )}
    </div>
  );
};
