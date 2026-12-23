import { useCallback, useEffect, useRef, useState } from 'react';
import { Duel2DEngine } from './game2d/engine';
import { CLASS_SPECS } from './game2d/rules';
import type {
  DuelMode,
  DuelHudSnapshot,
  FighterId,
  GamePhase,
  MatchConfig,
  TacticalPerk,
} from './game2d/types';
import { DuelTitleScreen, ModeTabs } from './components/DuelTitleScreen';
import { OnlineRoot } from './components/Online';
import { DuelHud } from './components/DuelHud';
import {
  DuelGameOverModal,
  DuelPauseModal,
  DuelRoundDraftModal,
} from './components/DuelModals';

const INITIAL_CONFIG: MatchConfig = {
  mode: 'ai',
  difficulty: 'normal',
  arenaId: 'wms_courtyard',
  p1Class: 'sean',
  p2Class: 'andy',
  p3Class: 'jun',
  roundsToWin: 3,
};

function createInitialHud(cfg: MatchConfig, phase: GamePhase): DuelHudSnapshot {
  const s1 = CLASS_SPECS[cfg.p1Class];
  const s2 = CLASS_SPECS[cfg.p2Class];
  const s3 = CLASS_SPECS[cfg.p3Class];
  return {
    phase,
    mode: cfg.mode,
    arenaId: cfg.arenaId,
    difficulty: cfg.difficulty,
    roundNumber: 1,
    roundsToWin: cfg.roundsToWin,
    p1Wins: 0,
    p2Wins: 0,
    p3Wins: 0,
    p1Streak: 0,
    roundMissionText: '',
    roundBannerText: null,
    winnerId: null,
    captureOwner: null,
    captureProgress: 0,
    p1Perks: [],
    draftOptions: [],
    p1: {
      cls: cfg.p1Class,
      hp: s1.maxHp,
      trailHp: s1.maxHp,
      maxHp: s1.maxHp,
      shield: 0,
      maxShield: 60,
      rolling: false,
      rollReady: true,
      charging: false,
      chargeRatio: 0,
      seanLaptopHp: 5,
      seanLaptopMaxHp: 5,
      seanLaptopReloadTimer: 0,
      seanLaptopReloadMax: 1.4,
      seanLaptopKind: 'macbook',
      ianAiSkillId: 'sean_q',
      ianAiMimicLabel: '노트북 빙빙',
      ianChopsticks: 20,
      ianChopstickMax: 20,
      ianReloadTimer: 0,
      ianPunchActive: false,
      junQuadActive: false,
      junBalls: 3,
      junBallMax: 3,
      junECharging: false,
      junEChargeRatio: 0,
      seanSpinActive: false,
      andyFrenzyActive: false,
      lacesTied: false,
      concussed: false,
      slowed: false,
      knockedDown: false,
      injuries: { head: 0, torso: 0, legs: 0 },
      activeBuffs: [],
      debuffs: [],
      skills: [0, 1].map((idx) => ({
        id: s1.skills[idx].id,
        keyHint: s1.skills[idx].keyHint,
        nameKo: s1.skills[idx].nameKo,
        cooldown: 0,
        maxCooldown: s1.skills[idx].cooldown,
        activeRemaining: 0,
        maxDuration: s1.skills[idx].duration,
        ready: true,
      })) as DuelHudSnapshot['p1']['skills'],
    },
    p2: {
      cls: cfg.p2Class,
      isBot: cfg.mode !== 'local2p',
      hp: s2.maxHp,
      trailHp: s2.maxHp,
      maxHp: s2.maxHp,
      shield: 0,
      seanLaptopHp: 5,
      seanLaptopMaxHp: 5,
      seanLaptopReloadTimer: 0,
      ianAiMimicLabel: '노트북 빙빙',
      junBalls: 3,
      junBallMax: 3,
      lacesTied: false,
      concussed: false,
      slowed: false,
      knockedDown: false,
      injuries: { head: 0, torso: 0, legs: 0 },
    },
    p3:
      cfg.mode === 'ffa3'
        ? {
            cls: cfg.p3Class,
            isBot: true,
            hp: s3.maxHp,
            trailHp: s3.maxHp,
            maxHp: s3.maxHp,
            shield: 0,
            ko: false,
            lacesTied: false,
            concussed: false,
            slowed: false,
            knockedDown: false,
          }
        : undefined,
    localRole: 'p1',
    muted: false,
    stats: {
      p1Attacks: 0,
      p1Hits: 0,
      p1Damage: 0,
      p1SkillsUsed: 0,
      p1Captures: 0,
      p2Damage: 0,
      elapsedSec: 0,
    },
  };
}

export default function App() {
  const [mode, setMode] = useState<DuelMode>('online');
  if (mode === 'online') return <OnlineRoot tabs={<ModeTabs mode={mode} onPick={setMode} />} />;
  return <OfflineGame mode={mode} onOnline={() => setMode('online')} />;
}

function OfflineGame({ mode, onOnline }: { mode: DuelMode; onOnline: () => void }) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Duel2DEngine | null>(null);

  const [config, setConfig] = useState<MatchConfig>({ ...INITIAL_CONFIG, mode });
  const [phase, setPhase] = useState<GamePhase>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 'playing' : 'title';
  });
  const [hud, setHud] = useState<DuelHudSnapshot>(() =>
    createInitialHud(config, phase),
  );
  const [matchResult, setMatchResult] = useState<{
    winner: FighterId;
    snapshot: DuelHudSnapshot;
  } | null>(null);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const eng = new Duel2DEngine(
      el,
      configRef.current,
      {
        onHudUpdate: (snap) => setHud(snap),
        onMatchOver: (winner, snapshot) => {
          setMatchResult({ winner, snapshot });
          setHud(snapshot);
          setPhase('gameover');
        },
        onPhaseChange: (nextPhase, snapshot) => {
          setHud(snapshot);
          setPhase(nextPhase);
        },
      },
      phaseRef.current,
    );

    engineRef.current = eng;

    return () => {
      eng.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setPhase(phase);
  }, [phase]);

  const handleStartMatch = useCallback(() => {
    setMatchResult(null);
    setPhase('playing');
    engineRef.current?.startNewMatch(configRef.current);
  }, []);

  const handleToTitle = useCallback(() => {
    setMatchResult(null);
    setPhase('title');
    engineRef.current?.resetMatch(configRef.current, 'title');
  }, []);

  const handleSelectPerk = useCallback((perkId: TacticalPerk['id']) => {
    engineRef.current?.selectDraftPerk(perkId);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
      if (phaseRef.current === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleStartMatch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleStartMatch]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#f3efe4]">
      <div
        ref={mountRef}
        data-testid="game-canvas-container"
        className="absolute inset-0 w-full h-full"
      />

      {phase === 'title' && (
        <DuelTitleScreen
          config={config}
          onChangeConfig={(next) => {
            if (next.mode === 'online') return onOnline();
            setConfig(next);
            engineRef.current?.resetMatch(next, 'title');
          }}
          onStart={handleStartMatch}
        />
      )}

      {phase === 'playing' && (
        <DuelHud
          hud={hud}
          onTriggerSkill={(slot) => engineRef.current?.triggerPlayerSkill(slot)}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => setPhase('paused')}
        />
      )}

      {phase === 'round_draft' && (
        <DuelRoundDraftModal hud={hud} onSelectPerk={handleSelectPerk} />
      )}

      {phase === 'paused' && (
        <DuelPauseModal
          onResume={() => setPhase('playing')}
          onRestart={handleStartMatch}
          onToTitle={handleToTitle}
        />
      )}

      {phase === 'gameover' && matchResult && (
        <DuelGameOverModal
          winner={matchResult.winner}
          hud={matchResult.snapshot}
          onPlayAgain={handleStartMatch}
          onToTitle={handleToTitle}
        />
      )}
    </div>
  );
}
