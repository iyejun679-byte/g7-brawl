import { drawCartoonHead, type Mood } from './heads';
import { CLASS_SPECS, LAPTOP_LABEL_KO, WORLD_H, WORLD_W, createFighter } from './rules';
import {
  drawBackdrop,
  drawBarrel,
  drawCaptureZone,
  drawCrate,
  drawPickup,
  drawPlatforms,
  surfaceBelow,
} from './stage';
import type {
  ArenaSpec,
  CoverCrate,
  ExplosiveBarrel,
  FighterClass,
  FighterId,
  FighterState,
  FloatingCallout,
  LaptopKind,
  Particle,
  PickupItem,
  Projectile,
} from './types';

export interface CameraView {
  x: number;
  y: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
}

export interface FighterTag {
  label: string;
  color: string;
  hp: string;
  isSelf: boolean;
  crown?: boolean;
}

export interface RenderFrameState {
  arena: ArenaSpec;
  fighters: FighterState[];
  tag: (f: FighterState) => FighterTag;
  crates: CoverCrate[];
  barrels: ExplosiveBarrel[];
  pickups: Array<Pick<PickupItem, 'x' | 'y' | 'kind' | 'active'>>;
  projectiles: Projectile[];
  particles: Particle[];
  callouts: FloatingCallout[];
  capture: { color: string; label: string | null; progress: number };
  camera: CameraView;
  cursorWorldX: number;
  cursorWorldY: number;
  showCursorReticle: boolean;
  reticleFighter?: FighterState;
  elapsed: number;
  dpr?: number;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function computeLocalAimPitch(facing: 1 | -1, aimAngle: number): number {
  const raw = facing === 1 ? aimAngle : Math.PI - aimAngle;
  let wrapped = ((raw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (wrapped > Math.PI) wrapped -= Math.PI * 2;
  return Math.max(-1.05, Math.min(1.05, wrapped));
}

export function renderArenaFrame(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  state: RenderFrameState,
) {
  const { arena, camera } = state;
  ctx.save();
  const scale = Math.min(canvasW / WORLD_W, canvasH / WORLD_H) * camera.zoom;
  drawBackdrop(ctx, canvasW, canvasH, state.dpr ?? 1, arena, camera.x, camera.y);

  ctx.translate(canvasW * 0.5 + camera.shakeX, canvasH * 0.5 + camera.shakeY);
  ctx.scale(scale, scale);
  ctx.translate(-camera.x, -camera.y);

  // Visible slice of the world, with room for tall names and wide swings
  const x0 = camera.x - canvasW / scale / 2 - 40;
  const x1 = camera.x + canvasW / scale / 2 + 40;
  const seen = (x: number, pad = 120) => x > x0 - pad && x < x1 + pad;

  drawCaptureZone(ctx, arena, state.capture, state.elapsed);
  drawPlatforms(ctx, arena, x0, x1);
  for (const cr of state.crates) if (!cr.destroyed && seen(cr.x)) drawCrate(ctx, cr);
  for (const br of state.barrels) if (!br.exploded && seen(br.x)) drawBarrel(ctx, br, state.elapsed);
  for (const pk of state.pickups) if (pk.active && seen(pk.x)) drawPickup(ctx, pk, state.elapsed);

  // Downed fighters go behind, your own fighter goes in front.
  const depth = (f: FighterState) => (f.ko || f.knockedDownTimer > 0 ? 0 : state.tag(f).isSelf ? 2 : 1);
  const list = state.fighters.filter((f) => seen(f.x)).sort((a, b) => depth(a) - depth(b));
  for (const f of list) drawWmsFighter(ctx, f, state.elapsed, state.tag(f), surfaceBelow(arena, f.x, f.y));

  for (const pr of state.projectiles) if (pr.active && seen(pr.x)) drawProjectile(ctx, pr);
  for (const pt of state.particles) if (pt.active && seen(pt.x)) drawParticle(ctx, pt);

  for (const c of state.callouts) {
    if (!c.active || !seen(c.x, 300)) continue;
    const age = c.maxLife - c.life;
    const pop = age < 0.12 ? 0.6 + (age / 0.12) * 0.6 : age < 0.2 ? 1.2 - ((age - 0.12) / 0.08) * 0.2 : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, c.life / (c.maxLife * 0.35)));
    ctx.translate(c.x, c.y);
    ctx.scale(pop, pop);
    ctx.font = `${Math.round(17 * c.scale)}px "Black Han Sans", "Noto Sans KR", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(8, 11, 16, 0.92)';
    ctx.strokeText(c.text, 0, 0);
    ctx.fillStyle = c.color;
    ctx.fillText(c.text, 0, 0);
    ctx.restore();
  }

  const owner = state.reticleFighter ?? state.fighters[0];
  if (state.showCursorReticle && owner && !owner.ko) {
    drawAimReticle(ctx, owner, state.cursorWorldX, state.cursorWorldY);
  }
  ctx.restore();
}

function moodOf(f: FighterState): Mood {
  if (f.ko) return 'ko';
  if (f.concussedTimer > 0) return 'dizzy';
  if (f.hitTilt > 0.06 || f.hitTilt < -0.06 || f.knockedDownTimer > 0 || f.mjGrabbedById) return 'hurt';
  if (f.andyFrenzyTimer > 0) return 'rage';
  if (f.swingAnimTimer > 0 || f.windupTimer > 0 || f.ianPunchPhase !== 'none' || f.seanSpinTimer > 0 || f.mjStompPhase !== 'none') {
    return 'attack';
  }
  return 'calm';
}

function drawWmsFighter(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  elapsed: number,
  tag: FighterTag,
  surfaceY: number,
) {
  const spec = CLASS_SPECS[f.cls];
  const hScale = spec.heightScale; // 1.15 for MJ (~180cm!) vs 1.0 for others

  ctx.save();

  // Shadow stays on the surface below, so jumps read as height
  const lift = Math.max(0, surfaceY - f.y);
  const shade = Math.max(0.25, 1 - lift / 420);
  ctx.fillStyle = `rgba(8, 12, 24, ${0.36 * shade})`;
  ctx.beginPath();
  ctx.ellipse(
    f.x,
    surfaceY + 1,
    (f.ko || f.knockedDownTimer > 0 ? 32 : f.junQuadTimer > 0 ? 28 : 19 * hScale) * shade,
    4.8 * shade,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Speed streaks for rolls, dashes and hard knockback
  if (!f.ko && (f.rolling || f.andyLacePhase === 'dash' || f.ianPunchPhase === 'punch' || Math.abs(f.vx) > 540)) {
    const dir = Math.sign(f.vx) || f.facing;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const y = f.y - 12 - i * 17;
      const len = 34 + ((i * 37 + Math.floor(elapsed * 30) * 13) % 30);
      ctx.strokeStyle = i % 2 ? 'rgba(255,255,255,0.75)' : `${tag.color}b0`;
      ctx.lineWidth = 3.4 - i * 0.4;
      ctx.beginPath();
      ctx.moveTo(f.x - dir * 22, y);
      ctx.lineTo(f.x - dir * (22 + len), y);
      ctx.stroke();
    }
  }

  ctx.translate(f.x, f.y);

  // Your own fighter gets a soft ring at the feet: easy to find in a crowd of eleven
  if (tag.isSelf && !f.ko) {
    ctx.strokeStyle = tag.color;
    ctx.globalAlpha = 0.75 + Math.sin(elapsed * 5) * 0.2;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, 1, 27 * hScale, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Buff & Active Skill Auras behind fighter
  if (!f.ko) {
    // Ian Jukppang windup tension aura (coiled glowing fist glint!)
    if (f.ianPunchPhase === 'windup') {
      const pulse = 1 + Math.sin(elapsed * 42) * 0.12;
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + elapsed * 10;
        ctx.beginPath();
        ctx.moveTo(-f.facing * 20 + Math.cos(ang) * 14, -52 + Math.sin(ang) * 14);
        ctx.lineTo(-f.facing * 20 + Math.cos(ang) * 28 * pulse, -52 + Math.sin(ang) * 28 * pulse);
        ctx.stroke();
      }
      ctx.restore();
    } else if (f.ianPunchPhase === 'punch') {
      ctx.save();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
      ctx.beginPath();
      ctx.moveTo(f.facing * 12, -68);
      ctx.lineTo(f.facing * 72, -52);
      ctx.lineTo(f.facing * 12, -32);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Andy REAL wild tantrum effects (anger vein #, jagged speed lines, flying sweat drops!)
    if (f.andyFrenzyTimer > 0) {
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.6;
      const vx = Math.sin(elapsed * 45) * 4;
      const vy = -88 + Math.cos(elapsed * 38) * 3;
      // Classic comic angry vein cross (#)
      ctx.beginPath();
      ctx.moveTo(vx + 12, vy);
      ctx.lineTo(vx + 18, vy + 6);
      ctx.moveTo(vx + 22, vy);
      ctx.lineTo(vx + 16, vy + 6);
      ctx.moveTo(vx + 12, vy + 10);
      ctx.lineTo(vx + 18, vy + 4);
      ctx.moveTo(vx + 22, vy + 10);
      ctx.lineTo(vx + 16, vy + 4);
      ctx.stroke();
      // Wild chaotic speed slashes
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 4; i++) {
        const sy = -22 - i * 16;
        const jx = Math.sin(elapsed * 60 + i * 2) * 14;
        ctx.beginPath();
        ctx.moveTo(-26 + jx, sy);
        ctx.lineTo(-40 + jx, sy + (i % 2 === 0 ? -4 : 4));
        ctx.moveTo(26 - jx, sy);
        ctx.lineTo(40 - jx, sy + (i % 2 === 0 ? 4 : -4));
        ctx.stroke();
      }
      ctx.restore();
    }
    if (f.seanSpinTimer > 0) {
      const spinA = (2.2 - f.seanSpinTimer) * 16;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, -52, 46, spinA, spinA + Math.PI * 1.45);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -52, 54, spinA + Math.PI, spinA + Math.PI * 2.25);
      ctx.stroke();
    }
    if (f.mjStompPhase === 'trip') {
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.9)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(f.facing * 18, -14, 24, f.facing === 1 ? -0.3 : Math.PI - 0.8, f.facing === 1 ? 0.8 : Math.PI + 0.3);
      ctx.stroke();
    } else if (f.mjStompPhase === 'rising') {
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
      ctx.lineWidth = 2.5;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 10, -4);
        ctx.lineTo(i * 10, 24);
        ctx.stroke();
      }
    } else if (f.mjStompPhase === 'diving') {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 2, 28, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -24, 34, 0.25, Math.PI - 0.25);
      ctx.stroke();
    }
  }

  ctx.save();
  if (f.ko) {
    ctx.globalAlpha = 0.85;
    ctx.rotate(f.koAngle);
  } else if (f.knockedDownTimer > 0) {
    ctx.translate(0, -10);
    ctx.rotate(-f.facing * (Math.PI * 0.48));
  } else if (f.mjGrabbedById) {
    // Flailing upside-down while being swung by MJ!
    ctx.translate(0, -18);
    ctx.rotate(elapsed * 14 * f.facing);
  } else if (f.rolling) {
    const rollProg = 1 - f.rollTimer / 0.32;
    ctx.translate(0, -26);
    ctx.rotate(f.rollDir * rollProg * Math.PI * 2);
    ctx.translate(0, 26);
  } else if (f.andyFrenzyTimer > 0) {
    // Frantic wild tantrum jitter, hopping & body tilt!
    const hop = Math.abs(Math.sin(elapsed * 26)) * -6;
    const shakeX = Math.sin(elapsed * 65) * 4.5;
    const wobble = Math.sin(elapsed * 32) * 0.14;
    ctx.translate(shakeX, hop);
    ctx.rotate(wobble + f.hitTilt);
    ctx.scale(f.scaleX, f.scaleY);
  } else if (f.andyLacePhase === 'dash') {
    ctx.rotate(f.facing * 0.28);
    ctx.scale(f.scaleX, f.scaleY);
  } else if (f.ianPunchPhase === 'windup') {
    ctx.rotate(-f.facing * 0.24);
    ctx.scale(f.scaleX * 0.96, f.scaleY * 1.04);
  } else if (f.ianPunchPhase === 'punch') {
    ctx.rotate(f.facing * 0.26);
    ctx.scale(f.scaleX * 1.08, f.scaleY * 0.95);
  } else {
    ctx.rotate(f.hitTilt);
    ctx.scale(f.scaleX, f.scaleY);
  }

  // Height scaling (MJ visibly towers at ~180cm!)
  ctx.scale(hScale, hScale);

  const isQuad = f.junQuadTimer > 0;
  const isMoving = f.grounded && Math.abs(f.vx) > 18;
  const stride = isMoving ? Math.sin(f.walkPhase) : f.grounded ? 0 : 0.42;
  const idleBreath = !isMoving && f.grounded && !f.ko && !f.rolling ? Math.sin(elapsed * 3.6 + f.x * 0.01) * 1.1 : 0;
  const walkBob = isMoving ? Math.abs(Math.sin(f.walkPhase)) * -1.8 : 0;

  const outfit = getFriendOutfitPalette(f.cls);

  if (isQuad) {
    drawJunQuadrupedBody(ctx, f, outfit, stride, elapsed, tag.color);
  } else {
    const crouchDrop = f.crouching || f.rolling ? 20 : 0;
    const hipY = -32 + crouchDrop * 0.45 + idleBreath * 0.4 + walkBob;
    const shoulderY = -56 + crouchDrop + idleBreath + walkBob;

    // Subtle upper-body lean for windup anticipation & strike follow-through!
    let torsoMotionLean = 0;
    let lungeShiftX = 0;
    if (f.windupTimer > 0) {
      torsoMotionLean = -0.18;
      lungeShiftX = -3;
    } else if (f.swingAnimTimer > 0) {
      const swingProg = easeOutCubic(1 - f.swingAnimTimer / Math.max(0.05, f.swingMaxTime));
      torsoMotionLean = (1 - swingProg) * 0.24 + 0.06;
      lungeShiftX = (1 - swingProg) * 5.5 + 1.5;
    } else if (f.charging || f.junECharging) {
      const cr = Math.max(f.chargeRatio, f.junEChargeRatio);
      torsoMotionLean = -0.16 * cr;
    } else if (f.ianPunchPhase === 'windup') {
      torsoMotionLean = -0.34;
      lungeShiftX = -6;
    } else if (f.ianPunchPhase === 'punch') {
      torsoMotionLean = 0.34;
      lungeShiftX = 11;
    }

    // Fixed non-folding forward-knee IK legs!
    drawFriendLegs(ctx, f, hipY, stride * 13, crouchDrop, outfit, elapsed);

    ctx.save();
    const baseTorsoTilt = f.crouching ? 0.14 : 0.04;
    ctx.translate(f.facing * lungeShiftX, hipY);
    ctx.rotate(f.facing * (baseTorsoTilt + torsoMotionLean));

    if (f.hitFlashTimer > 0) {
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, -11, -28, 22, 29, 4);
      ctx.fill();
    } else {
      drawFriendTorsoOutfit(ctx, f, outfit);
    }

    ctx.save();
    ctx.translate(f.facing * 1.5, -39);
    const localPitch = computeLocalAimPitch(f.facing, f.aimAngle);
    ctx.rotate(f.facing * Math.max(-0.24, Math.min(0.24, localPitch * 0.22)));
    drawHead(ctx, f, 15.6, tag.color, elapsed);
    ctx.restore();

    ctx.restore(); // end torso

    // Arms & Weapons in torso-synced shoulder origin
    if (!f.rolling) {
      drawFriendWeaponAndArms(ctx, f, outfit, shoulderY, lungeShiftX, torsoMotionLean, elapsed);
    }
  }

  ctx.restore(); // end body transform & hScale

  if (f.invulnTimer > 0 && !f.ko) {
    const a = Math.min(1, f.invulnTimer * 2);
    const g = ctx.createRadialGradient(0, -42, 14, 0, -42, 58);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.8, `rgba(125,211,252,${0.28 * a})`);
    g.addColorStop(1, `rgba(255,255,255,${0.75 * a})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, -42, 44, 56, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Upright Overhead UI (Name, HP/Shield, Debuffs, Jun Ball Pips, Sean Reload Bar)
  if (!f.ko) {
    const barW = 48;
    const bodyTop = f.knockedDownTimer > 0 ? -38 : isQuad ? -46 : -94 * hScale + (f.crouching ? 18 : 0);

    if (f.concussedTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const ang = elapsed * 5.2 + i * ((Math.PI * 2) / 3);
        const sx = Math.cos(ang) * 18;
        const sy = bodyTop + 14 + Math.sin(ang) * 5;
        drawStarShape(ctx, sx, sy, 5, '#facc15', '#854d0e');
      }
    }

    // Jun Golf Charge Gauge (Basic OR [E] Golf Shot) & 3 Golf Ball Pips
    if (f.cls === 'jun') {
      const chargeVal = Math.max(f.chargeRatio, f.junEChargeRatio);
      if ((f.charging || f.junECharging) && chargeVal > 0) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(-barW * 0.5, bodyTop - 31, barW, 6);
        ctx.fillStyle = f.junECharging ? '#38bdf8' : chargeVal > 0.8 ? '#f43f5e' : '#facc15';
        ctx.fillRect(-barW * 0.5, bodyTop - 31, barW * chargeVal, 6);
      }
      // 3 Golf Ball stock pips
      for (let b = 0; b < f.junBallMax; b++) {
        const bx = -10 + b * 10;
        const by = bodyTop - 26;
        ctx.fillStyle = b < f.junBalls ? '#ffffff' : 'rgba(51, 65, 85, 0.75)';
        ctx.beginPath();
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = b < f.junBalls ? '#0f172a' : '#64748b';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }

    // Sean Laptop Reload Progress Bar OR Durability Pips
    if (f.cls === 'sean') {
      if (f.seanLaptopReloadTimer > 0) {
        const prog = 1 - Math.min(1, f.seanLaptopReloadTimer / Math.max(0.2, f.seanLaptopReloadMax));
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fillRect(-barW * 0.5, bodyTop - 31, barW, 6);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(-barW * 0.5, bodyTop - 31, barW * prog, 6);
      } else {
        for (let d = 0; d < f.seanLaptopMaxHp; d++) {
          ctx.fillStyle = d < f.seanLaptopHp ? (f.seanLaptopHp <= 1 ? '#f87171' : '#38bdf8') : 'rgba(30, 41, 59, 0.85)';
          ctx.fillRect(-17 + d * 7, bodyTop - 27, 5, 3);
        }
      }
    }

    // Ian 20-Chopstick Reload Bar
    if (f.cls === 'ian' && f.ianReloadTimer > 0) {
      const prog = 1 - Math.min(1, f.ianReloadTimer / 1.25);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fillRect(-barW * 0.5, bodyTop - 31, barW, 6);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(-barW * 0.5, bodyTop - 31, barW * prog, 6);
    }

    ctx.fillStyle = tag.color;
    ctx.font = `700 ${tag.isSelf ? 12 : 11}px "Noto Sans KR", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    const lw = Math.min(118, ctx.measureText(tag.label).width) + 12;
    ctx.fillStyle = 'rgba(15,23,42,0.82)';
    ctx.beginPath();
    ctx.roundRect(-lw / 2, bodyTop - 20, lw, 16, 5);
    ctx.fill();
    ctx.fillStyle = tag.color;
    ctx.fillRect(-lw / 2 + 5, bodyTop - 6, lw - 10, 2);
    ctx.fillStyle = tag.isSelf ? '#fde047' : '#ffffff';
    ctx.fillText(tag.label, 0, bodyTop - 8.6, 118);
    if (tag.crown) drawCrown(ctx, 0, bodyTop - 32 - (f.cls === 'jun' || f.cls === 'sean' ? 10 : 0));

    // HP Bar
    ctx.fillStyle = 'rgba(9, 13, 18, 0.88)';
    ctx.fillRect(-barW * 0.5 - 1, bodyTop - 1, barW + 2, 7);
    const trailW = Math.max(0, (f.trailHp / f.maxHp) * barW);
    const hpW = Math.max(0, (f.hp / f.maxHp) * barW);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-barW * 0.5, bodyTop, trailW, 5);
    ctx.fillStyle = tag.hp;
    ctx.fillRect(-barW * 0.5, bodyTop, hpW, 5);

    if (f.shield > 0) {
      const shW = Math.min(barW, (f.shield / f.maxShield) * barW);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-barW * 0.5, bodyTop - 3, shW, 2.5);
    }

    // Status text above HP
    let statusText = '';
    let statusColor = '#fbbf24';
    if (f.ianPunchPhase === 'windup') {
      statusText = '죽빵 각!';
      statusColor = '#ef4444';
    } else if (f.ianReloadTimer > 0) {
      statusText = `젓가락 재장전 ${f.ianReloadTimer.toFixed(1)}s`;
      statusColor = '#fbbf24';
    } else if (f.seanLaptopReloadTimer > 0) {
      statusText = `새 노트북 개봉 ${f.seanLaptopReloadTimer.toFixed(1)}s`;
      statusColor = '#38bdf8';
    } else if (f.lacesTiedTimer > 0) {
      statusText = '신발끈 묶임! 능력 ↓';
      statusColor = '#f43f5e';
    } else if (f.knockedDownTimer > 0) {
      statusText = '넘어짐!!';
      statusColor = '#fb923c';
    } else if (f.concussedTimer > 0) {
      statusText = '뇌진탕 (50%↓)';
      statusColor = '#facc15';
    } else if (f.slowedTimer > 0) {
      statusText = '노트북 둔화';
      statusColor = '#38bdf8';
    } else if (f.junQuadTimer > 0) {
      statusText = '4족 보행!';
      statusColor = '#c084fc';
    } else if (f.andyFrenzyTimer > 0) {
      statusText = '지랄 폭주!';
      statusColor = '#ef4444';
    }

    if (statusText) {
      ctx.font = '700 9px "Noto Sans KR", sans-serif';
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2.6;
      ctx.strokeText(statusText, 0, bodyTop - (tag.crown ? 52 : 37));
      ctx.fillStyle = statusColor;
      ctx.fillText(statusText, 0, bodyTop - (tag.crown ? 52 : 37));
    }
  }

  ctx.restore();
}

interface OutfitPalette {
  shirt: string;
  shirtSecondary: string;
  pants: string;
  shoe: string;
  skin: string;
}

function getFriendOutfitPalette(cls: FighterClass): OutfitPalette {
  switch (cls) {
    case 'sean':
      return {
        shirt: '#c7b8a1',
        shirtSecondary: '#9ec5e8',
        pants: '#334155',
        shoe: '#e2e8f0',
        skin: '#f0c7a8',
      };
    case 'andy':
      return {
        shirt: '#16a34a',
        shirtSecondary: '#15803d',
        pants: '#9ca3af',
        shoe: '#9ca3af',
        skin: '#f0c7a8',
      };
    case 'mj':
      return {
        shirt: '#7c5338',
        shirtSecondary: '#5e3d27',
        pants: '#1e293b',
        shoe: '#0f172a',
        skin: '#ecc2a1',
      };
    case 'ian':
      return {
        shirt: '#2563eb',
        shirtSecondary: '#1d4ed8',
        pants: '#1f2937',
        shoe: '#334155',
        skin: '#efc5a5',
      };
    case 'jun':
      return {
        shirt: '#111827',
        shirtSecondary: '#1e3a8a',
        pants: '#18181b',
        shoe: '#111827',
        skin: '#ecc19f',
      };
  }
}

function drawFriendLegs(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  hipY: number,
  stridePx: number,
  crouchDrop: number,
  outfit: OutfitPalette,
  elapsed: number,
) {
  const tied = f.lacesTiedTimer > 0 && !f.ko;
  // Tied laces: tiny shuffling steps, joined by a big bow
  const stride = tied ? Math.max(-4, Math.min(4, stridePx * 0.35)) : stridePx;
  const slipper = f.cls === 'andy';
  const leg = (side: 1 | -1) =>
    drawSingleLeg(
      ctx, side * f.facing * 4, hipY, side * stride, crouchDrop, f.facing,
      outfit.pants, outfit.shoe, slipper, f.injuries.legs,
    );
  leg(-1);
  leg(1);
  if (tied) {
    const wob = Math.sin(elapsed * 14) * 1.4;
    ctx.save();
    ctx.translate(f.facing * 3, -5 + wob * 0.4);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    for (const [w, col] of [[4.4, '#0f172a'], [2.2, '#fde047']] as const) {
      ctx.lineWidth = w;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(-9, 1);
      ctx.lineTo(9, 1);
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-11, -11 + wob, -13, 2, 0, 0);
      ctx.bezierCurveTo(11, -11 - wob, 13, 2, 0, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawSingleLeg(
  ctx: CanvasRenderingContext2D,
  hipX: number,
  hipY: number,
  stridePx: number,
  crouchDrop: number,
  facing: 1 | -1,
  legColor: string,
  shoeColor: string,
  isSlipper: boolean,
  legInjury: number,
) {
  // Clamp stride so legs never hyperextend or fold backward!
  const clampedStride = Math.max(-13, Math.min(13, stridePx));
  const footX = hipX + clampedStride;
  const footY = 0;

  // Knee ALWAYS bends forward in the fighter's facing direction (anatomical IK!)
  const midX = (hipX + footX) * 0.5;
  const kneeForward = crouchDrop > 0 ? 7.5 : 3.5;
  const kneeX = midX + facing * kneeForward;
  const kneeY = hipY + (footY - hipY) * 0.48;

  // Outlined stylized chunky arcade brawler leg with calf tapering & real shoes!
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Ink outline pass
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 10.6;
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(footX, footY - 4.5);
  ctx.stroke();

  // Inner leg fill pass
  ctx.strokeStyle = legColor;
  ctx.lineWidth = 7.4;
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(footX, footY - 4.5);
  ctx.stroke();

  // Soft thigh highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(hipX + facing * 1.2, hipY + 2);
  ctx.lineTo(kneeX + facing * 1.2, kneeY - 1);
  ctx.stroke();

  if (legInjury > 0.6) {
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 0.9;
    ctx.fillRect(kneeX - 3.6, kneeY - 1.8, 7.2, 3.6);
    ctx.strokeRect(kneeX - 3.6, kneeY - 1.8, 7.2, 3.6);
  }

  // Shoe / Triple-stripe athletic slide slipper oriented in `facing` direction
  const shoeW = isSlipper ? 15 : 13;
  const shoeStartX = facing === 1 ? footX - 4.5 : footX + 4.5 - shoeW;

  if (isSlipper) {
    ctx.fillStyle = '#0f172a';
    roundRect(ctx, shoeStartX, footY - 5.5, shoeW, 5.5, 2.2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.fillRect(shoeStartX + 1.5, footY - 5.3, shoeW - 3, 1.4);
    const strapX = facing === 1 ? footX + 1 : footX - 7.5;
    ctx.fillStyle = '#18181b';
    roundRect(ctx, strapX, footY - 8.8, 6.5, 5.2, 1.5);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(strapX + 1.1, footY - 8.2, 1, 4);
    ctx.fillRect(strapX + 2.8, footY - 8.2, 1, 4);
    ctx.fillRect(strapX + 4.5, footY - 8.2, 1, 4);
  } else {
    // Stylized chunky arcade sneaker with white rubber sole & ink outline!
    ctx.fillStyle = shoeColor;
    roundRect(ctx, shoeStartX, footY - 7.5, shoeW, 7.5, 2.8);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(shoeStartX + 1, footY - 2.6, shoeW - 2, 2.2);
    // Toe highlight
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(facing === 1 ? shoeStartX + shoeW - 5 : shoeStartX + 1.5, footY - 6, 3.5, 2);
  }
}

function drawFriendTorsoOutfit(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  outfit: OutfitPalette,
) {
  // Subtle neck bridging shoulders to head so character feels connected & solid!
  ctx.fillStyle = outfit.skin;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  roundRect(ctx, -4, -32, 8, 7, 2);
  ctx.fill();
  ctx.stroke();

  // Chunky rounded-shoulder arcade brawler torso silhouette
  ctx.fillStyle = outfit.shirt;
  ctx.beginPath();
  ctx.moveTo(-11.5, -24);
  ctx.quadraticCurveTo(-12.5, -29.5, -6, -29.5);
  ctx.lineTo(6, -29.5);
  ctx.quadraticCurveTo(12.5, -29.5, 11.5, -24);
  ctx.lineTo(10.5, 0);
  ctx.quadraticCurveTo(0, 3, -10.5, 0);
  ctx.closePath();
  ctx.fill();

  if (f.cls === 'sean') {
    // Open sky-blue zip-up over beige crew tee (clean, NO necklace!)
    ctx.fillStyle = outfit.shirtSecondary;
    roundRect(ctx, -12, -29, 7.6, 30, 3);
    ctx.fill();
    roundRect(ctx, 4.4, -29, 7.6, 30, 3);
    ctx.fill();
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-4.4, -29);
    ctx.lineTo(-4.4, 1);
    ctx.moveTo(4.4, -29);
    ctx.lineTo(4.4, 1);
    ctx.stroke();
    ctx.strokeStyle = '#9a8a73';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, -29, 4.6, 0.15, Math.PI - 0.15);
    ctx.stroke();
  } else if (f.cls === 'andy') {
    // Green varsity crewneck sweatshirt with ribbed collar, hem & playful stripe!
    ctx.fillStyle = '#15803d';
    ctx.fillRect(-10.5, -3, 21, 3.8);
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(-9, -18, 18, 4.5);
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -29, 5, 0.1, Math.PI - 0.1);
    ctx.stroke();
  } else if (f.cls === 'mj') {
    // Brown zip-up hoodie with fluffy hood collar, zipper & kangaroo pocket
    ctx.fillStyle = outfit.shirtSecondary;
    roundRect(ctx, -f.facing * 15, -29, 8.5, 13, 4);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Zipper seam & drawstring cords
    ctx.strokeStyle = '#e7e5e4';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(0, 1);
    ctx.stroke();
    ctx.fillStyle = outfit.shirtSecondary;
    roundRect(ctx, -9, -10, 18, 9, 2.5);
    ctx.fill();
  } else if (f.cls === 'ian') {
    // Blue athletic tee with white shoulder accent & crisp collar
    ctx.fillStyle = '#60a5fa';
    ctx.fillRect(-11, -24, 22, 3.2);
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(-10.5, -3, 21, 3.5);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, -29, 5, 0.1, Math.PI - 0.1);
    ctx.stroke();
  } else if (f.cls === 'jun') {
    // Sleek black open varsity bomber jacket over navy tee
    ctx.fillStyle = outfit.shirtSecondary;
    ctx.fillRect(-5, -29, 10, 29);
    ctx.fillStyle = '#0f172a';
    roundRect(ctx, -12, -29, 7.5, 30, 3);
    ctx.fill();
    roundRect(ctx, 4.5, -29, 7.5, 30, 3);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-12, -3, 7.5, 2.5);
    ctx.fillRect(4.5, -3, 7.5, 2.5);
  }

  // Crisp comic ink outline wrapping the entire torso
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(-11.5, -24);
  ctx.quadraticCurveTo(-12.5, -29.5, -6, -29.5);
  ctx.lineTo(6, -29.5);
  ctx.quadraticCurveTo(12.5, -29.5, 11.5, -24);
  ctx.lineTo(10.5, 0);
  ctx.quadraticCurveTo(0, 3, -10.5, 0);
  ctx.closePath();
  ctx.stroke();

  if (f.injuries.torso > 0.55) {
    ctx.save();
    ctx.translate(f.facing * 2, -15);
    ctx.rotate(0.6);
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 0.9;
    ctx.fillRect(-5.5, -2, 11, 4);
    ctx.strokeRect(-5.5, -2, 11, 4);
    ctx.restore();
  }
}

function drawHead(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  r: number,
  band: string | null,
  elapsed: number,
) {
  ctx.save();
  ctx.scale(f.facing, 1);
  drawCartoonHead(ctx, f.cls, r, moodOf(f), elapsed, band, f.hitFlashTimer > 0.03);
  if (f.injuries.head > 0.45) {
    // Plaster on the cheek after a rough round
    ctx.translate(2, 6);
    ctx.rotate(-0.4);
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 0.8;
    ctx.fillRect(-4.5, -1.8, 9, 3.6);
    ctx.strokeRect(-4.5, -1.8, 9, 3.6);
  }
  ctx.restore();
}

function drawFriendWeaponAndArms(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  outfit: OutfitPalette,
  shoulderY: number,
  lungeShiftX: number,
  torsoMotionLean: number,
  elapsed: number,
) {
  ctx.save();
  // Anchor strictly in facing-mirrored local coordinates so left & right swings are 100% symmetrical!
  ctx.translate(f.facing * (3.5 + lungeShiftX), shoulderY);
  ctx.scale(f.facing, 1);

  const sleeveColor = f.cls === 'sean' ? outfit.shirtSecondary : outfit.shirt;

  // Helper to draw a chunky outlined arcade jointed arm
  const drawJointedArm = (
    elbowX: number,
    elbowY: number,
    handX: number,
    handY: number,
    lineW = 6.2,
    isBackArm = false,
  ) => {
    ctx.save();
    if (isBackArm) ctx.globalAlpha = 0.82;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Ink outline
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = lineW + 2.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    // Sleeve fill
    ctx.strokeStyle = sleeveColor;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    // Expressive outlined hand/fist
    ctx.fillStyle = outfit.skin;
    ctx.beginPath();
    ctx.arc(handX, handY, 4.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  };

  // Sean bag-draw reload animation (pulls out a fresh DIFFERENT computer model!)
  if (f.cls === 'sean' && f.seanLaptopReloadTimer > 0) {
    const reloadProg = 1 - Math.min(1, f.seanLaptopReloadTimer / Math.max(0.2, f.seanLaptopReloadMax));
    ctx.fillStyle = '#1e293b';
    roundRect(ctx, -20, 1, 12, 23, 3);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const pullAngle =
      reloadProg < 0.55
        ? Math.PI * 0.78
        : Math.PI * 0.78 - easeOutCubic((reloadProg - 0.55) / 0.45) * Math.PI * 0.78;
    ctx.rotate(pullAngle);
    drawJointedArm(10, 4, 19, 2);
    if (reloadProg >= 0.45) {
      drawLaptopWeapon(ctx, 18, -3, f.seanLaptopMaxHp, f.seanLaptopMaxHp, elapsed, f.seanLaptopKind);
    }
    ctx.restore();
    return;
  }

  // Ian 20-chopstick paper sleeve reload animation!
  if (f.cls === 'ian' && f.ianReloadTimer > 0) {
    const rProg = 1 - Math.min(1, f.ianReloadTimer / 1.25);
    const snap = Math.sin(rProg * Math.PI * 3) * 0.25;
    drawJointedArm(8, 6, 17, 2 + snap * 6, 5.4, true);
    drawJointedArm(7, 8, 16, 6 - snap * 6, 5.8, false);
    // White/red paper disposable chopstick wrapper sleeve being torn open!
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 1.2;
    roundRect(ctx, 13, -7, 15, 7, 1.5);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#e7c697';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(15, -4);
    ctx.lineTo(31, -8 - rProg * 3);
    ctx.moveTo(15, -2);
    ctx.lineTo(31, 1 + rProg * 3);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Spinning laptop attack (Sean Q OR Ian mimicking Sean Q!):
  if (f.seanSpinTimer > 0) {
    const spinAngle = (2.2 - f.seanSpinTimer) * 16;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(0, 0, 36, spinAngle - 2.5, spinAngle + 0.3);
    ctx.stroke();

    ctx.rotate(spinAngle);
    drawJointedArm(11, -6, 23, -5, 5.6, true);
    drawJointedArm(12, 5, 25, 4, 6.0, false);
    drawLaptopWeapon(ctx, 22, -2, f.seanLaptopHp, f.seanLaptopMaxHp, elapsed, f.seanLaptopKind);
    ctx.restore();
    ctx.restore();
    return;
  }

  // Ian E: 죽빵 (real coiled-back windup -> massive explosive haymaker punch!)
  if (f.cls === 'ian' && f.ianPunchPhase !== 'none') {
    if (f.ianPunchPhase === 'windup') {
      // Guard arm up near face, punching arm coiled WAY back behind shoulder with gleaming fist!
      drawJointedArm(9, 4, 15, -6, 5.5, true);
      drawJointedArm(-10, 4, -22, -3, 6.4, false);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(-23, -3, 8.2 + Math.sin(elapsed * 45) * 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = outfit.skin;
      ctx.strokeStyle = '#991b1b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(-23, -3, 6.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Explosive outstretched cross punch!
      drawJointedArm(-5, 6, -12, 9, 5.4, true);
      drawJointedArm(16, 0, 34, -2, 6.8, false);
      ctx.fillStyle = outfit.skin;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(36, -2, 7.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(38, -2, 13, -0.9, 0.9);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Andy Q: grabbing & yanking pants down motion!
  if (f.cls === 'andy' && f.andyLacePhase !== 'none') {
    const yankDrop = f.andyLacePhase === 'yank' ? 14 : 0;
    drawJointedArm(12, 3 + yankDrop * 0.4, 24, 2 + yankDrop, 5.6, true);
    drawJointedArm(13, 5 + yankDrop * 0.4, 26, 6 + yankDrop, 6.0, false);
    ctx.restore();
    return;
  }

  // Andy E: REAL wild chaotic tantrum windmilling arms!
  if (f.cls === 'andy' && f.andyFrenzyTimer > 0) {
    const a1 = elapsed * 26;
    const a2 = -elapsed * 29 + Math.PI;
    ctx.save();
    ctx.rotate(a1);
    drawJointedArm(10, -4, 21, -2, 5.6, true);
    ctx.restore();
    ctx.save();
    ctx.rotate(a2);
    drawJointedArm(10, 4, 21, 2, 6.0, false);
    drawSlideSlipperWeapon(ctx, 20, 0, 1.05);
    ctx.restore();
    ctx.restore();
    return;
  }

  // MJ E: overhead wrist/ankle grab swing arms!
  if (f.cls === 'mj' && f.mjGrabTimer > 0) {
    const prog = 1 - f.mjGrabTimer / 0.34;
    const armAng = -0.35 - prog * 2.0;
    ctx.rotate(armAng);
    drawJointedArm(12, -4, 24, -2, 6.2, true);
    drawJointedArm(13, 4, 26, 2, 6.6, false);
    ctx.restore();
    return;
  }

  // Determine active weapon visual (Ian adopts the exact mimicked friend's weapon & stance!)
  let weaponCls: FighterClass = f.cls;
  if (f.cls === 'ian' && f.ianMimicVisualTimer > 0 && f.ianMimicVisualSkill) {
    if (f.ianMimicVisualSkill.startsWith('sean_')) weaponCls = 'sean';
    else if (f.ianMimicVisualSkill.startsWith('andy_')) weaponCls = 'andy';
    else if (f.ianMimicVisualSkill.startsWith('mj_')) weaponCls = 'mj';
    else if (f.ianMimicVisualSkill.startsWith('jun_')) weaponCls = 'jun';
  }

  const localPitch = computeLocalAimPitch(f.facing, f.aimAngle);
  const swingProg =
    f.swingAnimTimer > 0
      ? easeOutCubic(1 - f.swingAnimTimer / Math.max(0.05, f.swingMaxTime))
      : 0;
  const windupProg =
    f.windupTimer > 0 ? 1 - Math.min(1, f.windupTimer / Math.max(0.04, CLASS_SPECS[weaponCls].meleeWindup)) : 0;

  let armAngle = localPitch * 0.65;
  let reachBoost = 0;

  if (weaponCls === 'sean') {
    // Two-handed overhead laptop slam: pulls high overhead, then slams down sharply!
    if (f.windupTimer > 0) {
      armAngle = -0.35 - windupProg * 1.45;
    } else if (f.swingAnimTimer > 0) {
      armAngle = -1.8 + swingProg * 2.55;
      reachBoost = Math.sin(swingProg * Math.PI) * 5;
    } else {
      armAngle = localPitch * 0.55 - 0.15;
    }
    // Off-arm supports the slam symmetrically!
    ctx.save();
    ctx.rotate(armAngle - 0.14);
    drawJointedArm(8 + reachBoost * 0.4, 5, 19 + reachBoost, 1, 4.9, true);
    ctx.restore();
  } else if (weaponCls === 'mj') {
    // Boxing stance: back arm tucked by chin, lead arm chambers back & snaps out straight!
    drawJointedArm(5, 8, 12, -2, 5.2, true);
    if (f.windupTimer > 0) {
      armAngle = localPitch * 0.5 - 0.35 * windupProg;
      reachBoost = -6 * windupProg;
    } else if (f.swingAnimTimer > 0) {
      const thrust = Math.sin(Math.min(1, swingProg * 1.15) * Math.PI);
      armAngle = localPitch;
      reachBoost = 12 * thrust;
    } else {
      armAngle = localPitch * 0.65;
      reachBoost = -2;
    }
  } else if (weaponCls === 'andy') {
    // Wrist-snap forehand/backhand slipper slap
    drawJointedArm(-4, 9, -8, 14, 4.8, true);
    if (f.windupTimer > 0) {
      armAngle = localPitch - 0.6 - windupProg * 0.85;
    } else if (f.swingAnimTimer > 0) {
      armAngle = localPitch - 1.45 + swingProg * 2.35;
      reachBoost = Math.sin(swingProg * Math.PI) * 4;
    } else {
      armAngle = localPitch * 0.6 + Math.sin(elapsed * 5) * 0.04;
    }
  } else if (weaponCls === 'jun') {
    // Two-handed golf club grip & smooth swing arc
    const chargeVal = Math.max(f.chargeRatio, f.junEChargeRatio);
    if (f.charging || f.junECharging) {
      armAngle = -0.85 - chargeVal * 1.15;
    } else if (f.windupTimer > 0) {
      armAngle = -1.25 - windupProg * 0.35;
    } else if (f.swingAnimTimer > 0) {
      armAngle = -1.6 + swingProg * 2.65;
    } else {
      armAngle = 0.25 + localPitch * 0.35;
    }
    ctx.save();
    ctx.rotate(armAngle + 0.14);
    drawJointedArm(8, 5, 18, 4, 4.8, true);
    ctx.restore();
  } else if (weaponCls === 'ian') {
    // Clean chopstick sidearm dart stance
    drawJointedArm(-3, 8, 7, 6, 4.8, true);
    if (f.windupTimer > 0) {
      armAngle = localPitch - 0.55 * windupProg;
      reachBoost = -4 * windupProg;
    } else if (f.swingAnimTimer > 0) {
      armAngle = localPitch + (-0.55 + swingProg * 0.9);
      reachBoost = 6 * (1 - swingProg);
    } else {
      armAngle = localPitch;
    }
  }

  ctx.rotate(armAngle - torsoMotionLean * 0.25);

  const elbowX = 9 + reachBoost * 0.45;
  const elbowY = weaponCls === 'mj' ? 2.5 : 4.2;
  const handX = 19 + reachBoost;
  const handY = weaponCls === 'mj' ? 1 : 2.5;
  drawJointedArm(elbowX, elbowY, handX, handY, 5.5, false);

  if (weaponCls === 'sean') {
    const laptopHp = f.cls === 'sean' ? f.seanLaptopHp : 5;
    drawLaptopWeapon(ctx, handX - 2, handY - 4, laptopHp, 5, elapsed, f.seanLaptopKind);
  } else if (weaponCls === 'andy') {
    // Recognizable black curved athletic slide slipper with 3 crisp white stripes!
    ctx.save();
    ctx.translate(handX - 1, handY - 1);
    ctx.rotate(-0.18);
    drawSlideSlipperWeapon(ctx, 0, 0, 1.0);
    ctx.restore();
  } else if (weaponCls === 'mj') {
    // Taped boxer knuckle fist + subtle forearm wrap
    ctx.fillStyle = '#e7e5e4';
    ctx.fillRect(handX - 6, handY - 2.5, 4, 5);
    ctx.fillStyle = outfit.skin;
    ctx.beginPath();
    ctx.arc(handX + 3, handY, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (f.swingAnimTimer > 0) {
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.78)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(handX + 5, handY, 10, -0.75, 0.75);
      ctx.stroke();
    }
  } else if (weaponCls === 'ian') {
    ctx.strokeStyle = '#e7c697';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(handX - 3, handY - 2);
    ctx.lineTo(handX + 21, handY - 5);
    ctx.moveTo(handX - 3, handY + 2);
    ctx.lineTo(handX + 21, handY + 1.5);
    ctx.stroke();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(handX - 3, handY - 2);
    ctx.lineTo(handX + 4, handY - 2.6);
    ctx.moveTo(handX - 3, handY + 2);
    ctx.lineTo(handX + 4, handY + 1.9);
    ctx.stroke();
  } else if (weaponCls === 'jun') {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(handX - 2, handY + 2);
    ctx.lineTo(handX + 36, handY - 12);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    roundRect(ctx, handX - 3, handY - 1, 7, 4, 1.5);
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    roundRect(ctx, handX + 32, handY - 17, 11, 7, 2);
    ctx.fill();
  }

  // Crisp melee swing arc trail
  if (f.swingAnimTimer > 0 && weaponCls !== 'ian' && weaponCls !== 'mj') {
    const spec = CLASS_SPECS[weaponCls];
    ctx.strokeStyle = spec.accentColor;
    ctx.globalAlpha = weaponCls === 'sean' ? 0.72 : 0.55;
    ctx.lineWidth = weaponCls === 'sean' ? 5.5 : 4;
    ctx.beginPath();
    ctx.arc(0, 0, weaponCls === 'sean' ? 46 : 38, -0.85, 0.85);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function drawSlideSlipperWeapon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale = 1,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Curved contoured black athletic slide slipper (삼선 슬리퍼)
  // 1. Curved contoured sole silhouette (heel raised on left, arched toe on right)
  ctx.fillStyle = '#090d14';
  ctx.beginPath();
  ctx.moveTo(-2, -3);
  ctx.quadraticCurveTo(9, 1, 21, -2.5);
  ctx.quadraticCurveTo(23.5, -1, 21.5, 3);
  ctx.quadraticCurveTo(10, 6.2, -1, 4.5);
  ctx.quadraticCurveTo(-4, 2, -2, -3);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Inner contoured footbed highlight (clearly open heel + open toe!)
  ctx.fillStyle = '#27272a';
  ctx.beginPath();
  ctx.moveTo(0, -1.5);
  ctx.quadraticCurveTo(10, 1.5, 19.5, -1);
  ctx.lineTo(19, 1.2);
  ctx.quadraticCurveTo(10, 3.2, 0.5, 1.8);
  ctx.closePath();
  ctx.fill();

  // 2. Wide arched black bridge strap across the midfoot + 3 crisp white slanted stripes!
  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  ctx.moveTo(4, 1);
  ctx.quadraticCurveTo(10.5, -10.5, 16.5, 0.5);
  ctx.lineTo(15, 3.2);
  ctx.quadraticCurveTo(10.5, -4, 5.5, 3.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#52525b';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Three crisp Adidas-style white diagonal stripes on the arched strap!
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.75;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const sx = 7.4 + i * 2.8;
    ctx.beginPath();
    ctx.moveTo(sx - 0.6, 1.5);
    ctx.lineTo(sx + 1.0, -5.2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawJunQuadrupedBody(
  ctx: CanvasRenderingContext2D,
  f: FighterState,
  outfit: OutfitPalette,
  stride: number,
  elapsed: number,
  band: string | null,
) {
  const f1 = Math.sin(elapsed * 22 + f.walkPhase) * 11;
  const f2 = Math.sin(elapsed * 22 + f.walkPhase + Math.PI) * 11;

  ctx.strokeStyle = outfit.pants;
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-f.facing * 16, -24);
  ctx.lineTo(-f.facing * 18 + f1, 0);
  ctx.moveTo(-f.facing * 12, -24);
  ctx.lineTo(-f.facing * 10 + f2, 0);
  ctx.stroke();

  ctx.strokeStyle = outfit.shirt;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(f.facing * 15, -24);
  ctx.lineTo(f.facing * 16 + f2, 0);
  ctx.moveTo(f.facing * 11, -24);
  ctx.lineTo(f.facing * 9 + f1, 0);
  ctx.stroke();

  ctx.fillStyle = f.hitFlashTimer > 0 ? '#ffffff' : outfit.shirt;
  roundRect(ctx, -20, -34, 40, 16, 6);
  ctx.fill();
  ctx.strokeStyle = f.cls === 'ian' ? '#38bdf8' : '#a855f7';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.translate(f.facing * 23, -31);
  drawHead(ctx, f, 14.4, band, elapsed);
  ctx.restore();

  ctx.strokeStyle = f.cls === 'ian' ? 'rgba(56, 189, 248, 0.75)' : 'rgba(192, 132, 252, 0.75)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-f.facing * (22 + i * 8), -32 + i * 7);
    ctx.lineTo(-f.facing * (38 + i * 8 + Math.abs(stride) * 6), -32 + i * 7);
    ctx.stroke();
  }
}

function drawLaptopWeapon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  hp = 5,
  maxHp = 5,
  elapsed = 0,
  kind: LaptopKind = 'macbook',
) {
  const ratio = hp / Math.max(1, maxHp);
  const dmgCount = Math.max(0, maxHp - hp);

  const skinMap: Record<
    LaptopKind,
    { side: string; deck: string; lidBorder: string; accent: string; trackpoint?: boolean }
  > = {
    macbook: { side: '#475569', deck: '#cbd5e1', lidBorder: '#94a3b8', accent: '#38bdf8' },
    gaming: { side: '#0f172a', deck: '#1e293b', lidBorder: '#22c55e', accent: '#22c55e' },
    thinkpad: { side: '#18181b', deck: '#27272a', lidBorder: '#52525b', accent: '#ef4444', trackpoint: true },
    gram: { side: '#cbd5e1', deck: '#f8fafc', lidBorder: '#e2e8f0', accent: '#60a5fa' },
    chromebook: { side: '#032544', deck: '#054276', lidBorder: '#f5b800', accent: '#f5b800' },
  };
  const skin = skinMap[kind];

  ctx.save();
  ctx.translate(x, y);

  // 1. 3/4 clamshell bottom chassis deck + lower side thickness
  ctx.fillStyle = skin.side;
  ctx.beginPath();
  ctx.moveTo(0, 3.8);
  ctx.lineTo(19, 3.8);
  ctx.lineTo(24, -1.2);
  ctx.lineTo(24, 0.7);
  ctx.lineTo(19, 5.8);
  ctx.lineTo(0, 5.8);
  ctx.closePath();
  ctx.fill();

  // Top palm-rest metallic deck surface
  ctx.fillStyle = ratio <= 0.4 ? '#64748b' : skin.deck;
  ctx.beginPath();
  ctx.moveTo(0, 3.8);
  ctx.lineTo(19, 3.8);
  ctx.lineTo(24, -1.8);
  ctx.lineTo(5, -1.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = skin.side;
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Recessed glass trackpad on front palm rest
  ctx.fillStyle = kind === 'gram' ? '#e2e8f0' : kind === 'chromebook' ? '#1e3a8a' : '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(6.5, 3.1);
  ctx.lineTo(12.8, 3.1);
  ctx.lineTo(13.8, 1.8);
  ctx.lineTo(7.5, 1.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.6;
  ctx.stroke();

  // Backlit chiclet keyboard well (drops missing keycaps as durability falls)
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(3.6, 1.3);
  ctx.lineTo(19.6, 1.3);
  ctx.lineTo(22.4, -1.2);
  ctx.lineTo(6.4, -1.2);
  ctx.closePath();
  ctx.fill();

  const keySkipMask = dmgCount >= 2 ? [1, 4, 7] : [];
  ctx.fillStyle =
    kind === 'gaming'
      ? `hsl(${(elapsed * 220) % 360}, 90%, 62%)`
      : ratio <= 0.4
        ? '#475569'
        : '#e2e8f0';
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 6; col++) {
      const idx = row * 6 + col;
      if (keySkipMask.includes(idx)) continue;
      const kx = 5.6 + col * 2.4 + row * 0.9;
      const ky = 0.35 - row * 1.05;
      ctx.fillRect(kx, ky, 1.7, 0.65);
    }
  }
  // Iconic red TrackPoint dot on ThinkPad keyboard!
  if (skin.trackpoint) {
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(13.2, -0.3, 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hinge cylinder rod along rear deck edge
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(5, -1.8);
  ctx.lineTo(24, -1.8);
  ctx.lineTo(23.5, -2.9);
  ctx.lineTo(4.5, -2.9);
  ctx.closePath();
  ctx.fill();

  // 2. Angled 16:10 laptop display lid tilted in 3/4 view (progressively bends & cracks!)
  ctx.save();
  ctx.translate(14.5, -2.2);
  const dmgTilt =
    ratio <= 0.25
      ? 0.28 + Math.sin(elapsed * 26) * 0.08
      : ratio <= 0.45
        ? 0.16 + Math.sin(elapsed * 16) * 0.03
        : ratio <= 0.65
          ? 0.08
          : 0;
  ctx.rotate(dmgTilt);

  // Outer display shell + dark bezel
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(-9.5, 0);
  ctx.lineTo(9.5, 0);
  if (ratio <= 0.25) {
    // Upper-right corner snapped off at 1 HP!
    ctx.lineTo(12.2, -11.5);
    ctx.lineTo(7.2, -15.2);
    ctx.lineTo(4.5, -18.8);
    ctx.lineTo(-6.2, -18.8);
  } else {
    ctx.lineTo(12.8, -18.8);
    ctx.lineTo(-6.2, -18.8);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = skin.lidBorder;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Top webcam pinhole on bezel
  ctx.fillStyle = skin.accent;
  ctx.beginPath();
  ctx.arc(3.2, -17.6, 0.7, 0, Math.PI * 2);
  ctx.fill();

  // Inner bright 16:10 LCD screen showing code editor UI (or damaged crash screen!)
  const glitchOff = ratio <= 0.4 && Math.sin(elapsed * 34) > 0.45;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-8.0, -1.4);
  ctx.lineTo(8.3, -1.4);
  if (ratio <= 0.25) {
    ctx.lineTo(10.4, -10.8);
    ctx.lineTo(5.8, -14.2);
    ctx.lineTo(3.6, -16.6);
    ctx.lineTo(-4.8, -16.6);
  } else {
    ctx.lineTo(11.1, -16.6);
    ctx.lineTo(-4.8, -16.6);
  }
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = glitchOff
    ? '#020617'
    : ratio <= 0.25
      ? '#be123c'
      : ratio <= 0.45
        ? '#b45309'
        : '#0f172a';
  ctx.fill();

  // IDE/Code lines inside the screen when not blanked by glitch
  if (!glitchOff) {
    ctx.fillStyle = ratio <= 0.45 ? '#fda4af' : '#38bdf8';
    ctx.fillRect(-3.8, -15.4, 13.5, 2.0); // IDE titlebar
    ctx.fillStyle = ratio <= 0.45 ? '#fef08a' : '#22d3ee';
    ctx.fillRect(-4.0, -11.8, 7.5, 1.4);
    ctx.fillStyle = ratio <= 0.45 ? '#f87171' : '#34d399';
    ctx.fillRect(-3.0, -9.2, 10.5, 1.4);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(-5.0, -6.6, 8.2, 1.4);
    ctx.fillStyle = ratio <= 0.45 ? '#ef4444' : '#60a5fa';
    ctx.fillRect(-6.0, -4.0, 11.2, 1.4);
  }

  // Large jagged black dead-pixel LCD shatter patch at hp <= 2
  if (ratio <= 0.45) {
    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.moveTo(0.5, -16);
    ctx.lineTo(9.5, -11);
    ctx.lineTo(6.5, -3);
    ctx.lineTo(-1.5, -7);
    ctx.closePath();
    ctx.fill();
  }

  // Screen glass fracture lines starting at hp <= 4
  if (ratio <= 0.8) {
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-4, -15);
    ctx.lineTo(3.5, -8.5);
    ctx.lineTo(0.5, -2.5);
    ctx.stroke();
  }
  if (ratio <= 0.6) {
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(8.5, -14);
    ctx.lineTo(1.5, -8);
    ctx.lineTo(7.2, -3);
    ctx.stroke();
  }
  ctx.restore(); // end inner screen clip

  // Live electric sparks & rising smoke off critically damaged laptop (hp <= 2)
  if (ratio <= 0.45) {
    if (Math.sin(elapsed * 28) > 0) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(2 + Math.cos(elapsed * 19) * 4, -9 + Math.sin(elapsed * 23) * 4, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(1, -8);
      ctx.lineTo(-4, -13);
      ctx.lineTo(-1, -17);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(203, 213, 225, 0.45)';
    ctx.beginPath();
    ctx.arc(2, -20 - ((elapsed * 18) % 8), 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  ctx.restore();
}

function drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x - 11, y + 8);
  ctx.lineTo(x - 12, y - 4);
  ctx.lineTo(x - 5, y + 1);
  ctx.lineTo(x, y - 8);
  ctx.lineTo(x + 5, y + 1);
  ctx.lineTo(x + 12, y - 4);
  ctx.lineTo(x + 11, y + 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawProjectile(ctx: CanvasRenderingContext2D, pr: Projectile) {
  ctx.save();
  ctx.translate(pr.x, pr.y);
  if (pr.kind === 'laptop') {
    ctx.rotate(pr.rotation);
    drawLaptopWeapon(ctx, -11, 5, 3, 5, 0, pr.laptopKind ?? 'macbook');
  } else if (pr.kind === 'chopstick') {
    ctx.strokeStyle = 'rgba(231, 198, 151, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pr.prevX - pr.x, pr.prevY - pr.y);
    ctx.lineTo(0, 0);
    ctx.stroke();

    ctx.rotate(Math.atan2(pr.vy, pr.vx));
    ctx.fillStyle = '#e7c697';
    ctx.beginPath();
    ctx.moveTo(-14, -2);
    ctx.lineTo(15, -0.7);
    ctx.lineTo(15, 0.7);
    ctx.lineTo(-14, 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.fillRect(-14, -2, 6, 4);
  } else {
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pr.prevX - pr.x, pr.prevY - pr.y);
    ctx.lineTo(0, 0);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawParticle(ctx: CanvasRenderingContext2D, pt: Particle) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, pt.alpha * (pt.life / pt.maxLife)));
  ctx.translate(pt.x, pt.y);
  ctx.rotate(pt.angle);
  if (pt.kind === 'ring') {
    const prog = 1 - pt.life / pt.maxLife;
    ctx.strokeStyle = pt.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, pt.size * (0.3 + prog * 1.1), 0, Math.PI * 2);
    ctx.stroke();
  } else if (pt.kind === 'keycap') {
    ctx.fillStyle = pt.color;
    ctx.fillRect(-pt.size * 0.7, -pt.size * 0.5, pt.size * 1.4, pt.size);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-pt.size * 0.7, -pt.size * 0.5, pt.size * 1.4, pt.size);
  } else if (pt.kind === 'star') {
    drawStarShape(ctx, 0, 0, pt.size, pt.color, '#854d0e');
  } else if (pt.kind === 'debris') {
    ctx.fillStyle = pt.color;
    ctx.fillRect(-pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
  } else if (pt.kind === 'flash') {
    const prog = 1 - pt.life / pt.maxLife;
    const R = pt.size * (0.55 + prog * 0.75);
    ctx.fillStyle = pt.color;
    ctx.strokeStyle = 'rgba(15,23,42,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const rad = i % 2 ? R * 0.46 : R * (i % 4 ? 0.8 : 1.1);
      ctx.lineTo(Math.cos((i / 16) * Math.PI * 2) * rad, Math.sin((i / 16) * Math.PI * 2) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (pt.kind === 'confetti') {
    ctx.scale(1, Math.abs(Math.cos(pt.life * 9 + pt.size)));
    ctx.fillStyle = pt.color;
    ctx.fillRect(-pt.size * 0.5, -pt.size * 0.35, pt.size, pt.size * 0.7);
  } else if (pt.kind === 'dust') {
    const prog = 1 - pt.life / pt.maxLife;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(0, 0, pt.size * (0.8 + prog * 0.9), 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStarShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const ang = (i * Math.PI) / 4;
    if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawAimReticle(ctx: CanvasRenderingContext2D, f: FighterState, x: number, y: number) {
  const spec = CLASS_SPECS[f.cls];
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = spec.accentColor;
  ctx.lineWidth = 1.8;
  const gap = f.crouching ? 6 : 10;
  ctx.beginPath();
  ctx.moveTo(-gap - 7, 0);
  ctx.lineTo(-gap, 0);
  ctx.moveTo(gap, 0);
  ctx.lineTo(gap + 7, 0);
  ctx.moveTo(0, -gap - 7);
  ctx.lineTo(0, -gap);
  ctx.moveTo(0, gap);
  ctx.lineTo(0, gap + 7);
  ctx.stroke();
  ctx.fillStyle = spec.accentColor;
  ctx.beginPath();
  ctx.arc(0, 0, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderFighterShowcaseFrame(
  ctx: CanvasRenderingContext2D,
  cls: FighterClass,
  canvasW: number,
  canvasH: number,
  elapsed: number,
  band: string | null = null,
) {
  const spec = CLASS_SPECS[cls];
  const outfit = getFriendOutfitPalette(cls);
  const hScale = spec.heightScale;

  ctx.clearRect(0, 0, canvasW, canvasH);

  // Subtle warm school-studio radial pedestal on light cardstock
  const spotGrad = ctx.createRadialGradient(
    canvasW * 0.5,
    canvasH * 0.56,
    12,
    canvasW * 0.5,
    canvasH * 0.56,
    Math.max(canvasW, canvasH) * 0.58,
  );
  spotGrad.addColorStop(0, `${spec.accentColor}28`);
  spotGrad.addColorStop(0.55, `${spec.accentColor}0e`);
  spotGrad.addColorStop(1, 'rgba(244, 240, 230, 0)');
  ctx.fillStyle = spotGrad;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Clean ink floor stage line
  const groundY = canvasH * 0.85;
  ctx.strokeStyle = 'rgba(5, 66, 118, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(canvasW * 0.14, groundY);
  ctx.lineTo(canvasW * 0.86, groundY);
  ctx.stroke();

  const mockFighter = createFighter('p1', cls, false, 0, 0);
  mockFighter.aimAngle = -0.06;

  const scaleFactor = Math.min(canvasW / 180, canvasH / 230) * 1.48;
  const breath = Math.sin(elapsed * 3.1) * 1.4;
  const hipY = -32 + breath * 0.4;
  const shoulderY = -56 + breath;

  ctx.save();
  ctx.translate(canvasW * 0.48, groundY);
  // Soft ground shadow
  ctx.fillStyle = 'rgba(5, 66, 118, 0.18)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 26 * scaleFactor * 0.52 * hScale, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(scaleFactor * hScale, scaleFactor * hScale);
  drawFriendLegs(ctx, mockFighter, hipY, 0, 0, outfit, elapsed);

  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(0.04);
  drawFriendTorsoOutfit(ctx, mockFighter, outfit);
  ctx.save();
  ctx.translate(1.5, -39);
  drawHead(ctx, mockFighter, 15.6, band, elapsed);
  ctx.restore();
  ctx.restore();

  drawFriendWeaponAndArms(ctx, mockFighter, outfit, shoulderY, 0, 0, elapsed);
  ctx.restore();
}
