import { GROUND_Y, WORLD_H, WORLD_W } from './rules';
import type { ArenaSpec, CoverCrate, ExplosiveBarrel, PickupItem, Platform } from './types';

const INK = '#0f172a';
const images = new Map<string, HTMLImageElement>();

export function getLoadedImage(url: string): HTMLImageElement | null {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    images.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

let bgKey = '';
let bgCanvas: HTMLCanvasElement | null = null;

/** Painted backdrop with a soft parallax. Pre-scaled once per size so each frame is a single copy. */
export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
  arena: ArenaSpec,
  camX: number,
  camY: number,
) {
  const OVER = 1.14;
  const worldW = arena.width ?? WORLD_W;
  const key = `${arena.id}:${Math.round(w)}x${Math.round(h)}@${dpr}`;
  if (bgKey !== key) {
    const photo = getLoadedImage(arena.backdropImage);
    if (!photo) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, arena.skyTop);
      g.addColorStop(1, arena.skyBottom);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    const c = bgCanvas ?? document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * OVER * dpr));
    c.height = Math.max(1, Math.round(h * OVER * dpr));
    const o = c.getContext('2d', { alpha: false })!;
    o.imageSmoothingQuality = 'high';
    const k = Math.max(c.width / photo.naturalWidth, c.height / photo.naturalHeight);
    const dw = photo.naturalWidth * k;
    const dh = photo.naturalHeight * k;
    o.drawImage(photo, (c.width - dw) * 0.5, (c.height - dh) * 0.5, dw, dh);
    // Knock the painting back a step so fighters read in front of it, and settle the corners.
    o.fillStyle = arena.id === 'wms_rooftop' ? 'rgba(24,16,52,0.2)' : 'rgba(240,246,255,0.2)';
    o.fillRect(0, 0, c.width, c.height);
    const v = o.createRadialGradient(c.width / 2, c.height * 0.45, c.height * 0.4, c.width / 2, c.height * 0.5, c.width * 0.72);
    v.addColorStop(0, 'rgba(10,18,40,0)');
    v.addColorStop(1, 'rgba(10,18,40,0.34)');
    o.fillStyle = v;
    o.fillRect(0, 0, c.width, c.height);
    bgCanvas = c;
    bgKey = key;
  }
  const px = Math.max(-1, Math.min(1, (camX - worldW * 0.5) / (worldW * 0.5)));
  const py = Math.max(-1, Math.min(1, (camY - WORLD_H * 0.5) / (WORLD_H * 0.5)));
  const mx = (w * (OVER - 1)) / 2;
  const my = (h * (OVER - 1)) / 2;
  ctx.drawImage(bgCanvas!, -mx - px * mx * 0.95, -my - py * my * 0.6, w * OVER, h * OVER);
}

export function drawCaptureZone(
  ctx: CanvasRenderingContext2D,
  arena: ArenaSpec,
  view: { color: string; label: string | null; progress: number },
  elapsed: number,
) {
  const cz = arena.captureZone;
  const cx = cz.x + cz.w * 0.5;
  const by = cz.y + cz.h;
  ctx.save();
  const g = ctx.createLinearGradient(0, by - 70, 0, by);
  g.addColorStop(0, `${view.color}00`);
  g.addColorStop(1, `${view.color}66`);
  ctx.fillStyle = g;
  ctx.fillRect(cz.x, by - 70, cz.w, 70);

  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, by);
  ctx.lineTo(cx, cz.y - 2);
  ctx.stroke();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Waving flag
  ctx.beginPath();
  ctx.moveTo(cx, cz.y);
  for (let i = 0; i <= 8; i++) ctx.lineTo(cx + i * 6, cz.y + Math.sin(elapsed * 6 - i * 0.8) * i * 0.42);
  for (let i = 8; i >= 0; i--) ctx.lineTo(cx + i * 6, cz.y + 26 + Math.sin(elapsed * 6 - i * 0.8) * i * 0.42);
  ctx.closePath();
  ctx.fillStyle = view.color;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  const label = view.label ?? cz.labelKo;
  ctx.font = '700 12px "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  const tw = ctx.measureText(label).width + 18;
  ctx.fillStyle = 'rgba(15,23,42,0.82)';
  ctx.beginPath();
  ctx.roundRect(cx - tw / 2, cz.y - 28, tw, 20, 7);
  ctx.fill();
  if (!view.label && view.progress > 0) {
    ctx.fillStyle = view.color;
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2, cz.y - 11, tw * view.progress, 4, 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, cx, cz.y - 14);
  ctx.restore();
}

export function drawPlatforms(ctx: CanvasRenderingContext2D, arena: ArenaSpec, x0: number, x1: number) {
  for (const p of arena.platforms) {
    if (p.x > x1 || p.x + p.w < x0) continue;
    if (p.id === 'floor') drawFloor(ctx, arena, p, x0, x1);
    else drawPlatform(ctx, p);
  }
}

function drawFloor(ctx: CanvasRenderingContext2D, arena: ArenaSpec, p: Platform, x0: number, x1: number) {
  const w = x1 - x0;
  const g = ctx.createLinearGradient(0, p.y, 0, p.y + 130);
  if (p.material === 'turf') {
    g.addColorStop(0, '#2f9e44');
    g.addColorStop(1, '#14532d');
  } else {
    g.addColorStop(0, arena.id === 'wms_rooftop' ? '#9a6238' : '#c08a52');
    g.addColorStop(1, arena.id === 'wms_rooftop' ? '#4a2c17' : '#7a4c26');
  }
  ctx.fillStyle = g;
  ctx.fillRect(x0, p.y, w, 460);

  if (p.material === 'turf') {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (let x = Math.floor(x0 / 160) * 160; x < x1; x += 160) ctx.fillRect(x, p.y + 6, 80, 460);
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    for (let x = Math.floor(x0 / 9) * 9; x < x1; x += 9) {
      const hgt = 5 + ((x * 7) % 5);
      ctx.moveTo(x, p.y + 4);
      ctx.lineTo(x + 3, p.y - hgt * 0.7);
      ctx.lineTo(x + 6, p.y + 4);
    }
    ctx.fill();
    ctx.fillRect(x0, p.y + 1, w, 5);
  } else {
    ctx.strokeStyle = 'rgba(40,20,8,0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = Math.floor(x0 / 120) * 120; x < x1; x += 120) {
      ctx.moveTo(x, p.y + 9);
      ctx.lineTo(x, p.y + 40);
      ctx.moveTo(x + 60, p.y + 40);
      ctx.lineTo(x + 60, p.y + 78);
    }
    ctx.moveTo(x0, p.y + 40);
    ctx.lineTo(x1, p.y + 40);
    ctx.moveTo(x0, p.y + 78);
    ctx.lineTo(x1, p.y + 78);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,236,200,0.5)';
    ctx.fillRect(x0, p.y, w, 5);
  }
  ctx.fillStyle = 'rgba(15,23,42,0.7)';
  ctx.fillRect(x0, p.y - 1, w, 2);
}

function drawPlatform(ctx: CanvasRenderingContext2D, p: Platform) {
  ctx.save();
  // Shadow falling on whatever is behind
  ctx.fillStyle = 'rgba(15,23,42,0.18)';
  ctx.beginPath();
  ctx.roundRect(p.x + 6, p.y + p.h + 2, p.w - 4, 9, 4);
  ctx.fill();

  const [top, body, dark] =
    p.material === 'blue_steel'
      ? ['#7cb4ff', '#2563eb', '#1e3a8a']
      : p.material === 'glass_frame'
        ? ['#bae6fd', '#38587c', '#1e293b']
        : p.material === 'wood_deck'
          ? ['#e8b57e', '#a86f42', '#6d4224']
          : ['#ffffff', '#cbd5e1', '#7c8ba1'];
  const g = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
  g.addColorStop(0, body);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(p.x, p.y, p.w, p.h, 5);
  ctx.fill();

  ctx.save();
  ctx.clip();
  if (p.material === 'wood_deck') {
    ctx.strokeStyle = 'rgba(50,25,10,0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = p.x + 52; x < p.x + p.w; x += 52) {
      ctx.moveTo(x, p.y + 5);
      ctx.lineTo(x, p.y + p.h);
    }
    ctx.stroke();
  } else if (p.material === 'blue_steel') {
    ctx.strokeStyle = 'rgba(191,219,254,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = p.x; x < p.x + p.w; x += 24) {
      ctx.moveTo(x, p.y + p.h);
      ctx.lineTo(x + 12, p.y + 6);
      ctx.lineTo(x + 24, p.y + p.h);
    }
    ctx.stroke();
  } else if (p.material === 'glass_frame') {
    ctx.fillStyle = 'rgba(186,230,253,0.5)';
    for (let x = p.x + 5; x < p.x + p.w; x += 40) ctx.fillRect(x, p.y + 8, 31, p.h - 12);
  } else {
    ctx.fillStyle = 'rgba(100,116,139,0.35)';
    for (let x = p.x + 80; x < p.x + p.w; x += 80) ctx.fillRect(x, p.y + 5, 2, p.h);
  }
  ctx.fillStyle = top;
  ctx.fillRect(p.x, p.y, p.w, 5);
  ctx.restore();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(p.x, p.y, p.w, p.h, 5);
  ctx.stroke();
  ctx.restore();
}

export function drawCrate(ctx: CanvasRenderingContext2D, cr: CoverCrate) {
  const { x, y, w, h } = cr;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.fillStyle = 'rgba(15,23,42,0.25)';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h, w * 0.56, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  if (cr.kind === 'desk') {
    ctx.fillStyle = '#64748b';
    for (const lx of [x + 5, x + w - 11]) {
      ctx.fillRect(lx, y + 9, 6, h - 9);
      ctx.strokeRect(lx, y + 9, 6, h - 9);
    }
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x + 7, y + 11, w - 14, 13);
    ctx.strokeRect(x + 7, y + 11, w - 14, 13);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(x + 13, y + 14, 13, 8);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(x + 27, y + 15, 10, 7);
    ctx.fillStyle = '#d9a066';
    ctx.beginPath();
    ctx.roundRect(x - 2, y, w + 4, 11, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillRect(x + 2, y + 2, w - 8, 2);
  } else if (cr.kind === 'locker') {
    ctx.fillStyle = '#5b7ba6';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#83a4cf';
    for (const lx of [x + 4, x + w / 2 + 2]) {
      ctx.fillRect(lx, y + 4, w / 2 - 6, h - 9);
      ctx.strokeRect(lx, y + 4, w / 2 - 6, h - 9);
    }
    ctx.fillStyle = INK;
    for (const lx of [x + 9, x + w / 2 + 7]) for (let i = 0; i < 3; i++) ctx.fillRect(lx, y + 11 + i * 5, w / 2 - 16, 2);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(x + w / 2 - 7, y + h * 0.55, 3, 7);
    ctx.fillRect(x + w / 2 + 5, y + h * 0.55, 3, 7);
  } else {
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();
    ctx.stroke();
    const caps = ['#ef4444', '#22c55e', '#f59e0b', '#ef4444'];
    const cw = (w - 12) / 4;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = caps[i];
      ctx.beginPath();
      ctx.roundRect(x + 6 + i * cw, y - 7, cw - 3, 11, 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(x + 5, y + 10, w - 10, 10);
    ctx.fillRect(x + 5, y + 26, w - 10, 10);
    ctx.strokeRect(x + 5, y + 10, w - 10, 10);
    ctx.strokeRect(x + 5, y + 26, w - 10, 10);
  }
  if (cr.hp < cr.maxHp * 0.65) {
    ctx.strokeStyle = 'rgba(15,23,42,0.9)';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.25, y + 6);
    ctx.lineTo(x + w * 0.52, y + h * 0.42);
    ctx.lineTo(x + w * 0.36, y + h * 0.58);
    ctx.lineTo(x + w * 0.6, y + h - 8);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBarrel(ctx: CanvasRenderingContext2D, br: ExplosiveBarrel, elapsed: number) {
  const { x, y, w, h } = br;
  ctx.save();
  if (br.hp < br.maxHp) ctx.translate(Math.sin(elapsed * 50) * 1.6, 0);
  ctx.fillStyle = 'rgba(15,23,42,0.25)';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h, w * 0.6, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#f87171');
  g.addColorStop(0.35, '#dc2626');
  g.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = g;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y + 3, w, h - 3, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + 4, w / 2 - 1, 4.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Warning triangle: this one goes boom
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y + 15);
  ctx.lineTo(x + w - 5, y + 34);
  ctx.lineTo(x + 5, y + 34);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.fillRect(x + w / 2 - 1.2, y + 21, 2.4, 6.5);
  ctx.fillRect(x + w / 2 - 1.2, y + 29.4, 2.4, 2.4);
  ctx.restore();
}

const PICKUP_COLOR: Record<PickupItem['kind'], string> = {
  medkit: '#34d399',
  shield: '#38bdf8',
  cooldown: '#a855f7',
  speed: '#f97316',
};

export function drawPickup(
  ctx: CanvasRenderingContext2D,
  pk: Pick<PickupItem, 'x' | 'y' | 'kind'>,
  elapsed: number,
) {
  const bob = Math.sin(elapsed * 3.4 + pk.x * 0.02) * 4;
  const col = PICKUP_COLOR[pk.kind];
  ctx.save();
  ctx.fillStyle = 'rgba(15,23,42,0.22)';
  ctx.beginPath();
  ctx.ellipse(pk.x, pk.y - 1, 15 - bob * 0.5, 3.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(pk.x, pk.y - 27 + bob);

  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 27);
  glow.addColorStop(0, `${col}aa`);
  glow.addColorStop(1, `${col}00`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 27, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  if (pk.kind === 'medkit') {
    // Chocolate milk carton
    ctx.fillStyle = '#8b5a34';
    ctx.beginPath();
    ctx.rect(-9, -6, 18, 20);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.moveTo(-9, -6);
    ctx.lineTo(-5, -14);
    ctx.lineTo(5, -14);
    ctx.lineTo(9, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-9, 1, 18, 6);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-1.4, 1.2, 2.8, 5.6);
    ctx.fillRect(-2.9, 2.6, 5.8, 2.8);
  } else if (pk.kind === 'shield') {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.quadraticCurveTo(6, -10, 12, -10);
    ctx.quadraticCurveTo(12, 6, 0, 14);
    ctx.quadraticCurveTo(-12, 6, -12, -10);
    ctx.quadraticCurveTo(-6, -10, 0, -14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.quadraticCurveTo(-5, -7, -8.6, -7);
    ctx.quadraticCurveTo(-8, 4, 0, 9.4);
    ctx.fill();
  } else if (pk.kind === 'cooldown') {
    // Energy can
    ctx.fillStyle = '#7c3aed';
    ctx.beginPath();
    ctx.roundRect(-8, -13, 16, 27, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e9d5ff';
    ctx.fillRect(-6, -12, 12, 3);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(2.4, -7);
    ctx.lineTo(-4.6, 2);
    ctx.lineTo(-0.4, 2);
    ctx.lineTo(-2.4, 10);
    ctx.lineTo(4.8, -0.6);
    ctx.lineTo(0.6, -0.6);
    ctx.closePath();
    ctx.fill();
  } else {
    // Running shoe
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(-13, -8);
    ctx.lineTo(-4, -9);
    ctx.quadraticCurveTo(-1, -1, 9, 0);
    ctx.quadraticCurveTo(15, 1, 14, 8);
    ctx.lineTo(-13, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(-14, 6, 29, 5, 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-9, 3);
    ctx.lineTo(-2, -4);
    ctx.moveTo(-4, 3);
    ctx.lineTo(2, -2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Height of the surface under a point, for contact shadows. */
export function surfaceBelow(arena: ArenaSpec, x: number, y: number): number {
  let best = GROUND_Y;
  for (const p of arena.platforms) {
    if (x < p.x || x > p.x + p.w) continue;
    if (p.y >= y - 6 && p.y < best) best = p.y;
  }
  return best;
}
