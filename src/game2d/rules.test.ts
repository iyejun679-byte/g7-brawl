import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ARENAS,
  ARENA_ORDER,
  CLASS_ORDER,
  CLASS_SPECS,
  GROUND_Y,
  MIMIC_SKILLS,
  checkMatchWinner,
  computeAiCommand,
  computeEffectiveAttackCooldown,
  computeEffectiveMeleeDamage,
  computeEffectiveMoveSpeed,
  computeMaxJumpHeight,
  createFighter,
  getFighterHeight,
  pickNextMimicSkill,
  resolveMeleeHitbox,
} from './rules';
import { DuelSimulation } from './simulation';
import type { FighterCommandInput } from './types';

function neutralCmd(overrides: Partial<FighterCommandInput> = {}): FighterCommandInput {
  return {
    moveDir: 0,
    jump: false,
    crouch: false,
    roll: false,
    aimAngle: 0,
    attackHeld: false,
    attackJustPressed: false,
    skills: [false, false],
    skillEHeld: false,
    ...overrides,
  };
}

test('all 5 WMS friends updated damages, cooldowns, and Ian Counter + Chopstick specs', () => {
  assert.deepEqual(CLASS_ORDER, ['sean', 'andy', 'mj', 'ian', 'jun']);
  assert.equal(CLASS_SPECS.mj.heightScale, 1.15);
  assert.equal(CLASS_SPECS.sean.meleeDamage, 17);
  assert.equal(CLASS_SPECS.sean.skills[1].cooldown, 3.0);
  assert.equal(CLASS_SPECS.mj.meleeDamage, 17);
  assert.equal(CLASS_SPECS.mj.moveSpeed, 239);
  assert.equal(CLASS_SPECS.jun.meleeDamage, 17);
  assert.equal(CLASS_SPECS.ian.rangedBasic, true);
  assert.equal(CLASS_SPECS.ian.meleeDamage, 6);
  assert.equal(CLASS_SPECS.ian.skills[0].id, 'ai_mimic');
  assert.equal(CLASS_SPECS.ian.skills[1].id, 'jukppang');
  assert.deepEqual(ARENA_ORDER, ['wms_hall', 'wms_courtyard', 'wms_rooftop']);
  const mapImgs = ARENA_ORDER.map((id) => ARENAS[id].backdropImage);
  assert.equal(new Set(mapImgs).size, 3, 'Each arena must have its own distinct map image');
  assert.ok(mapImgs.every((src) => src.startsWith('/maps/')));
  assert.ok(MIMIC_SKILLS.length >= 8);

  const fMj = createFighter('p1', 'mj', false, 200, GROUND_Y);
  const fSean = createFighter('p2', 'sean', true, 400, GROUND_Y);
  assert.ok(getFighterHeight(fMj) > getFighterHeight(fSean));

  // Verify pickNextMimicSkill strictly picks from the active opponent's skills
  const vsJun1 = pickNextMimicSkill(undefined, 'jun');
  assert.ok(vsJun1.id === 'jun_q' || vsJun1.id === 'jun_e');
  const vsJun2 = pickNextMimicSkill(vsJun1.id, 'jun');
  assert.ok((vsJun2.id === 'jun_q' || vsJun2.id === 'jun_e') && vsJun2.id !== vsJun1.id);

  // Verify Sean laptop durability & Jun 3 golf balls initialize properly
  assert.equal(fSean.seanLaptopHp, 5);
  assert.equal(fSean.seanLaptopMaxHp, 5);
  const fJun = createFighter('p1', 'jun', false, 200, GROUND_Y);
  assert.equal(fJun.junBalls, 3);
  assert.equal(fJun.junBallMax, 3);
});

test('jump height reaches airborne platform tiers across all WMS arenas', () => {
  for (const aid of ARENA_ORDER) {
    const arena = ARENAS[aid];
    const sortedYs = [...new Set(arena.platforms.map((p) => p.y))].sort((a, b) => b - a);
    for (const cid of CLASS_ORDER) {
      const maxJump = computeMaxJumpHeight(cid);
      for (let i = 0; i < sortedYs.length - 1; i++) {
        const stepUp = sortedYs[i] - sortedYs[i + 1];
        assert.ok(
          maxJump > stepUp + 12,
          `${cid} maxJump ${maxJump.toFixed(1)} too low for step ${stepUp} in ${aid}`,
        );
      }
    }
  }
});

test('Sean slow, Andy pants-down, Andy frenzy, and MJ concussion debuffs apply accurately', () => {
  const f = createFighter('p1', 'sean', false, 200, GROUND_Y);
  const baseSpd = computeEffectiveMoveSpeed(f);
  const baseCd = computeEffectiveAttackCooldown(f);

  f.concussedTimer = 4.5;
  assert.equal(computeEffectiveMoveSpeed(f), baseSpd * 0.5);
  assert.equal(computeEffectiveAttackCooldown(f), baseCd * 2.0);
  f.concussedTimer = 0;

  f.lacesTiedTimer = 3.6;
  assert.ok(computeEffectiveMoveSpeed(f) < baseSpd);
  assert.ok(computeEffectiveMeleeDamage(f, 0) < CLASS_SPECS.sean.meleeDamage);
  f.lacesTiedTimer = 0;

  const andy = createFighter('p1', 'andy', false, 200, GROUND_Y);
  const andySpd = computeEffectiveMoveSpeed(andy);
  andy.andyFrenzyTimer = 4.0;
  assert.ok(computeEffectiveMoveSpeed(andy) > andySpd * 1.3);
});

test('Ian [E] Jukppang coils back then lands heavy haymaker, and 20-chopstick reload triggers', () => {
  const sim = new DuelSimulation(
    {
      mode: 'local2p',
      difficulty: 'normal',
      arenaId: 'wms_courtyard',
      p1Class: 'ian',
      p2Class: 'mj',
      p3Class: 'jun',
      roundsToWin: 3,
    },
    'playing',
  );
  sim.p1.x = 500;
  sim.p2.x = 560;
  const mjStartHp = sim.p2.hp;

  // Trigger [E] 죽빵 -> windup phase first
  sim.step(0.016, neutralCmd({ skills: [false, true] }), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(sim.p1.ianPunchPhase, 'windup');

  // Advance through windup into punch impact
  for (let i = 0; i < 28; i++) {
    sim.p2.x = Math.min(sim.p2.x, sim.p1.x + 70);
    sim.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
  }
  assert.ok(sim.p2.hp < mjStartHp - 18, 'Jukppang should deal heavy haymaker damage');
  assert.ok(sim.p2.stunTimer > 0, 'Jukppang should briefly stun target');

  // Test 20-chopstick reload trigger
  sim.p1.ianChopsticks = 1;
  sim.p1.attackCooldown = 0;
  sim.p1.ianPunchPhase = 'none';
  sim.step(0.016, neutralCmd({ attackJustPressed: true, attackHeld: true }), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(sim.p1.ianChopsticks, 0);
  assert.ok(sim.p1.ianReloadTimer > 1.0, 'Empty chopstick bundle must trigger reload');
});

test('Sean thrown [E] laptop shatters on ground, keeps durability intact, and swaps to a different model', () => {
  const sim = new DuelSimulation(
    {
      mode: 'local2p',
      difficulty: 'normal',
      arenaId: 'wms_courtyard',
      p1Class: 'sean',
      p2Class: 'andy',
      p3Class: 'jun',
      roundsToWin: 3,
    },
    'playing',
  );
  sim.p1.x = 200;
  sim.p2.x = 1200;
  const startModel = sim.p1.seanLaptopKind;
  const startHp = sim.p1.seanLaptopHp;
  sim.step(0.016, neutralCmd({ skills: [false, true], aimAngle: 0.25 }), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(sim.p1.skillCooldowns[1], 3.0);
  assert.equal(sim.p1.seanLaptopHp, startHp, 'Throwing laptop must NOT wear durability');
  assert.ok(sim.p1.seanLaptopReloadTimer > 0, 'Throwing should trigger quick fresh-model pullout');

  let sawShatter = false;
  for (let i = 0; i < 120; i++) {
    sim.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
    const evs = sim.drainEvents();
    if (evs.some((e) => e.type === 'laptop_shatter')) {
      sawShatter = true;
    }
  }
  assert.equal(sawShatter, true, 'Thrown laptop must emit laptop_shatter debris when landing');
  assert.notEqual(sim.p1.seanLaptopKind, startModel, 'Reload must equip a different laptop model');
});

test('Andy [Q] dashes when far, skips dash when close; MJ [Q] trips and [E] grabs before throwing', () => {
  const simAndy = new DuelSimulation(
    {
      mode: 'local2p',
      difficulty: 'normal',
      arenaId: 'wms_hall',
      p1Class: 'andy',
      p2Class: 'sean',
      p3Class: 'jun',
      roundsToWin: 3,
    },
    'playing',
  );
  // Far: dashes first
  simAndy.p1.x = 300;
  simAndy.p2.x = 520;
  simAndy.step(0.016, neutralCmd({ skills: [true, false] }), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(simAndy.p1.andyLacePhase, 'dash');

  // Close: instant yank without dashing
  simAndy.p1.skillCooldowns[0] = 0;
  simAndy.p1.andyLacePhase = 'none';
  simAndy.p1.x = 300;
  simAndy.p2.x = 355;
  simAndy.step(0.016, neutralCmd({ skills: [true, false] }), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(simAndy.p1.andyLacePhase, 'yank');
  assert.ok(simAndy.p2.lacesTiedTimer > 0);

  // MJ Q trip -> rising & E grab-swing-throw
  const simMj = new DuelSimulation(
    {
      mode: 'local2p',
      difficulty: 'normal',
      arenaId: 'wms_hall',
      p1Class: 'mj',
      p2Class: 'sean',
      p3Class: 'jun',
      roundsToWin: 3,
    },
    'playing',
  );
  simMj.p1.x = 500;
  simMj.p2.x = 560;
  simMj.step(0.016, neutralCmd({ skills: [true, false] }), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(simMj.p1.mjStompPhase, 'trip');
  for (let i = 0; i < 20; i++) {
    simMj.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
    if ((simMj.p1.mjStompPhase as string) === 'rising') break;
  }
  assert.equal(simMj.p1.mjStompPhase as string, 'rising', 'Trip sweep should connect and launch MJ upward');
  assert.ok(simMj.p2.knockedDownTimer > 0, 'Trip sweep should knock enemy down');

  simMj.p1.mjStompPhase = 'none';
  simMj.p1.skillCooldowns[1] = 0;
  simMj.p2.x = 550;
  simMj.step(0.016, neutralCmd({ skills: [false, true] }), neutralCmd({ aimAngle: Math.PI }));
  assert.ok(simMj.p1.mjGrabTimer > 0, 'MJ [E] must enter wrist/ankle grab-swing state');
  assert.equal(simMj.p2.mjGrabbedById, 'p1');
});

test('Jun golf charging, quadruped speed, and AI command work for all 5 friends', () => {
  const jun = createFighter('p1', 'jun', false, 200, GROUND_Y);
  assert.equal(computeEffectiveMeleeDamage(jun, 1.0), 38);
  const normalSpd = computeEffectiveMoveSpeed(jun);
  jun.junQuadTimer = 5.0;
  assert.ok(computeEffectiveMoveSpeed(jun) > normalSpd * 1.35);

  const enemy = createFighter('p2', 'mj', true, 320, GROUND_Y);
  assert.equal(resolveMeleeHitbox(jun, enemy), false);
  enemy.x = 265;
  assert.equal(resolveMeleeHitbox(jun, enemy), true);

  for (const cid of CLASS_ORDER) {
    const bot = createFighter('p1', cid, true, 200, GROUND_Y, 'andy');
    const cmd = computeAiCommand(bot, enemy, 'normal', ARENAS.wms_courtyard.platforms, 0.016);
    assert.ok(typeof cmd.aimAngle === 'number');
  }
});

test('DuelSimulation verifies Sean 5-hit laptop break + 1.5s reload, Jun 0.55s charge + 3 balls, and Ian strict mimic motion', () => {
  const simSean = new DuelSimulation(
    {
      mode: 'local2p',
      difficulty: 'normal',
      arenaId: 'wms_courtyard',
      p1Class: 'sean',
      p2Class: 'andy',
      p3Class: 'jun',
      roundsToWin: 3,
    },
    'playing',
  );
  simSean.p1.x = 500;
  simSean.p2.x = 545;

  let breakShatter = false;
  for (let hit = 0; hit < 5; hit++) {
    simSean.p1.attackCooldown = 0;
    simSean.p2.hp = 100;
    simSean.step(0.016, neutralCmd({ attackJustPressed: true, attackHeld: true }), neutralCmd({ aimAngle: Math.PI }));
    for (let f = 0; f < 16; f++) {
      simSean.p2.x = 545;
      simSean.p2.vx = 0;
      simSean.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
      if (simSean.drainEvents().some((e) => e.type === 'laptop_shatter')) {
        breakShatter = true;
      }
    }
  }
  assert.equal(simSean.p1.seanLaptopHp, 0);
  assert.equal(breakShatter, true, 'Breaking laptop on 5th hit should shatter with debris');
  assert.ok(simSean.p1.seanLaptopReloadTimer > 1.0 && simSean.p1.seanLaptopReloadTimer <= 1.5);

  for (let f = 0; f < 100; f++) {
    simSean.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
  }
  assert.equal(simSean.p1.seanLaptopReloadTimer, 0);
  assert.equal(simSean.p1.seanLaptopHp, 5);

  const simJun = new DuelSimulation(
    {
      mode: 'local2p',
      difficulty: 'normal',
      arenaId: 'wms_courtyard',
      p1Class: 'jun',
      p2Class: 'mj',
      p3Class: 'andy',
      roundsToWin: 3,
    },
    'playing',
  );
  for (let f = 0; f < 36; f++) {
    simJun.step(0.016, neutralCmd({ attackHeld: true }), neutralCmd({ aimAngle: Math.PI }));
  }
  assert.ok(simJun.p1.chargeRatio >= 0.95);
  simJun.step(0.016, neutralCmd({ attackHeld: false }), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(simJun.p1.junBalls, 3);

  for (let b = 0; b < 3; b++) {
    simJun.p1.skillCooldowns[1] = 0;
    simJun.step(0.016, neutralCmd({ skills: [false, true], skillEHeld: true }), neutralCmd({ aimAngle: Math.PI }));
    assert.equal(simJun.p1.junECharging, true);
    simJun.step(0.016, neutralCmd({ skillEHeld: false }), neutralCmd({ aimAngle: Math.PI }));
    assert.equal(simJun.p1.skillCooldowns[1], 0.4);
  }
  assert.equal(simJun.p1.junBalls, 0);

  // Mid-match character switching must be ignored while playing
  simJun.switchFighterClass('p1', 'andy');
  assert.equal(simJun.p1.cls, 'jun');

  const simIan = new DuelSimulation(
    {
      mode: 'local2p',
      difficulty: 'normal',
      arenaId: 'wms_courtyard',
      p1Class: 'ian',
      p2Class: 'jun',
      p3Class: 'sean',
      roundsToWin: 3,
    },
    'playing',
  );
  assert.ok(simIan.p1.ianAiSkillId.startsWith('jun_'));
  simIan.p1.ianAiSkillId = 'jun_q';
  simIan.p1.ianAiMimicLabel = '4족 보행';
  simIan.step(0.016, neutralCmd({ skills: [true, false] }), neutralCmd({ aimAngle: Math.PI }));
  assert.ok(simIan.p1.junQuadTimer > 0, 'Ian mimicking Jun Q must enter exact 4-legged crawl state');
});

test('1:1:1 ffa3 mode spawns P3, ends round only when <= 1 alive, and awards P3 match win', () => {
  const sim = new DuelSimulation(
    {
      mode: 'ffa3',
      difficulty: 'normal',
      arenaId: 'wms_courtyard',
      p1Class: 'sean',
      p2Class: 'mj',
      p3Class: 'jun',
      roundsToWin: 3,
    },
    'playing',
  );
  assert.ok(sim.p3 !== null, 'ffa3 must spawn a 3rd fighter');
  assert.equal(sim.p3?.id, 'p3');
  assert.equal(sim.p3?.cls, 'jun');

  // KO only P2 — round must continue because P1 and P3 are both alive
  sim.p2.hp = 0;
  sim.p2.ko = true;
  sim.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(sim.p3Wins, 0);
  assert.equal(sim.roundOverTimer, 0);

  // Now KO P1 as well — only P3 remains, so P3 wins the round
  sim.p1.hp = 0;
  sim.p1.ko = true;
  sim.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
  assert.equal(sim.p3Wins, 1);
  assert.ok(sim.roundOverTimer > 0);
  assert.ok(sim.roundBannerText?.includes('AI 3'));

  for (let i = 0; i < 120; i++) {
    sim.step(0.016, neutralCmd(), neutralCmd({ aimAngle: Math.PI }));
    if (sim.phase !== 'playing') break;
  }
  assert.equal(sim.phase, 'round_draft');

  assert.equal(checkMatchWinner(0, 0, 3, 3), 'p3');
  assert.equal(checkMatchWinner(2, 3, 3, 2), 'p2');
});
