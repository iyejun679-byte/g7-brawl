import type { FighterClass } from './types';

export type Mood = 'calm' | 'attack' | 'hurt' | 'ko' | 'dizzy' | 'rage';

const INK = '#0f172a';

interface Look {
  skin: string;
  hair: string;
  shine: string;
}

const LOOKS: Record<FighterClass, Look> = {
  sean: { skin: '#f3cbab', hair: '#2b211d', shine: '#5b4437' },
  andy: { skin: '#f5cfb0', hair: '#1d1a1f', shine: '#4a4350' },
  mj: { skin: '#eec39f', hair: '#17181d', shine: '#3d4150' },
  ian: { skin: '#f1c6a3', hair: '#20242e', shine: '#4b566b' },
  jun: { skin: '#efc4a0', hair: '#3a261a', shine: '#7a5236' },
};

/**
 * Original cartoon head, facing right, centred on (0,0) with radius r.
 * The headband carries the player's colour so eleven fighters stay easy to tell apart.
 */
export function drawCartoonHead(
  ctx: CanvasRenderingContext2D,
  cls: FighterClass,
  r: number,
  mood: Mood,
  elapsed: number,
  band: string | null,
  flash = false,
) {
  const look = LOOKS[cls];
  const u = r / 14.5;
  ctx.save();
  ctx.scale(u, u);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (flash) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 14.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Headband tails behind the head
  if (band) {
    const w = Math.sin(elapsed * 9) * 2.2;
    ctx.fillStyle = band;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.1;
    for (const dy of [0, 4]) {
      ctx.beginPath();
      ctx.moveTo(-12, -4);
      ctx.quadraticCurveTo(-18, -5 + dy + w * 0.5, -23, -3 + dy * 1.5 + w);
      ctx.lineTo(-21, 0.4 + dy * 1.5 + w);
      ctx.quadraticCurveTo(-17, -1.5 + dy, -12, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Hair volume behind the face
  ctx.fillStyle = look.hair;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (cls === 'jun') {
    // Curly outline
    const bumps = 10;
    for (let i = 0; i <= bumps; i++) {
      const a = Math.PI * 0.86 + (i / bumps) * Math.PI * 1.16;
      const x = Math.cos(a) * 15;
      const y = -2.5 + Math.sin(a) * 15;
      ctx.moveTo(x + 4.6, y);
      ctx.arc(x, y, 4.6, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-0.5, -2.5, 14, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.arc(-0.8, -1.6, 15.2, Math.PI * 0.72, Math.PI * 2.06);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Face
  ctx.fillStyle = look.skin;
  ctx.beginPath();
  ctx.moveTo(-9.5, -7);
  ctx.quadraticCurveTo(-11, 5, -5, 11);
  ctx.quadraticCurveTo(1.5, 15.6, 8, 11);
  ctx.quadraticCurveTo(13.4, 6, 12.6, -3);
  ctx.quadraticCurveTo(12, -10, 4, -11);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.stroke();

  // Ear
  ctx.beginPath();
  ctx.ellipse(-8.6, 2.2, 3, 3.7, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Cheek
  ctx.fillStyle = mood === 'rage' ? 'rgba(239,68,68,0.6)' : 'rgba(244,114,96,0.32)';
  ctx.beginPath();
  ctx.ellipse(1.2, 6, 2.8, 1.8, 0, 0, Math.PI * 2);
  ctx.ellipse(10.2, 5.4, 1.8, 1.7, 0, 0, Math.PI * 2);
  ctx.fill();

  drawEyes(ctx, mood, elapsed, cls);
  drawMouth(ctx, mood);

  // Glasses
  if (cls === 'jun') {
    ctx.fillStyle = '#0b1020';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-1.4, -3, 7.2, 5.4, 2.2);
    ctx.roundRect(7.4, -3, 5.8, 5.2, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-1.4, -1.4);
    ctx.lineTo(-8, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0.6, 0.6);
    ctx.lineTo(2.8, -1.8);
    ctx.moveTo(8.8, 0.4);
    ctx.lineTo(10.4, -1.6);
    ctx.stroke();
  } else if (cls !== 'mj') {
    ctx.strokeStyle = cls === 'ian' ? '#111827' : cls === 'sean' ? '#334155' : '#475569';
    ctx.lineWidth = cls === 'ian' ? 1.7 : 1.15;
    ctx.fillStyle = 'rgba(224,242,254,0.28)';
    ctx.beginPath();
    if (cls === 'ian') {
      ctx.roundRect(-1.6, -3.6, 7.4, 6.4, 1.5);
      ctx.roundRect(7.2, -3.6, 6, 6.2, 1.5);
    } else {
      ctx.ellipse(2.2, -0.4, 3.9, 3.7, 0, 0, Math.PI * 2);
      ctx.moveTo(13.2, -0.4);
      ctx.ellipse(10, -0.4, 3.2, 3.6, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-1.7, -0.8);
    ctx.lineTo(-7.6, 0.2);
    ctx.stroke();
  }

  drawFringe(ctx, cls, look);

  if (band) {
    ctx.fillStyle = band;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-13.6, -6.6);
    ctx.quadraticCurveTo(0, -10.4, 13, -8.6);
    ctx.lineTo(13.4, -5.2);
    ctx.quadraticCurveTo(0, -6.8, -13.8, -2.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-9, -6.6);
    ctx.quadraticCurveTo(1, -9, 10.5, -7.8);
    ctx.stroke();
  }
  ctx.restore();
}

function drawEyes(ctx: CanvasRenderingContext2D, mood: Mood, elapsed: number, cls: FighterClass) {
  const eyes = [
    { x: 3, y: -0.2 },
    { x: 9.8, y: -0.4 },
  ];
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 1.6;
  const blink = mood === 'calm' && (elapsed + cls.length * 0.7) % 3.4 < 0.12;
  for (let i = 0; i < 2; i++) {
    const { x, y } = eyes[i];
    ctx.beginPath();
    if (mood === 'ko') {
      ctx.moveTo(x - 1.9, y - 1.9);
      ctx.lineTo(x + 1.9, y + 1.9);
      ctx.moveTo(x + 1.9, y - 1.9);
      ctx.lineTo(x - 1.9, y + 1.9);
      ctx.stroke();
    } else if (mood === 'hurt') {
      const s = i === 0 ? 1 : -1;
      ctx.moveTo(x - 1.7 * s, y - 1.8);
      ctx.lineTo(x + 1.5 * s, y);
      ctx.lineTo(x - 1.7 * s, y + 1.8);
      ctx.stroke();
    } else if (mood === 'dizzy') {
      ctx.lineWidth = 1.1;
      for (let a = 0; a < 11; a += 0.6) {
        const rr = a * 0.23;
        const px = x + Math.cos(a + elapsed * 8) * rr;
        const py = y + Math.sin(a + elapsed * 8) * rr;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.lineWidth = 1.6;
    } else if (blink) {
      ctx.moveTo(x - 1.8, y);
      ctx.lineTo(x + 1.8, y);
      ctx.stroke();
    } else {
      ctx.ellipse(x, y, 1.5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + 0.5, y - 0.8, 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      if (mood === 'attack' || mood === 'rage') {
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        const s = i === 0 ? 1 : -1;
        ctx.moveTo(x - 2.3 * s, y - 4.6);
        ctx.lineTo(x + 2 * s, y - 2.9);
        ctx.stroke();
        ctx.lineWidth = 1.6;
      }
    }
  }
}

function drawMouth(ctx: CanvasRenderingContext2D, mood: Mood) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (mood === 'attack' || mood === 'rage') {
    ctx.fillStyle = '#7f1d1d';
    ctx.moveTo(3.4, 5.6);
    ctx.quadraticCurveTo(7, 4.6, 10.2, 5.4);
    ctx.quadraticCurveTo(9.6, 11, 6.6, 10.8);
    ctx.quadraticCurveTo(3.8, 10.2, 3.4, 5.6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(4.4, 5.6, 5, 1.3);
  } else if (mood === 'hurt' || mood === 'ko') {
    ctx.moveTo(4, 8.4);
    ctx.quadraticCurveTo(5.4, 6.4, 6.8, 8.2);
    ctx.quadraticCurveTo(8, 9.8, 9.6, 7.8);
    ctx.stroke();
  } else if (mood === 'dizzy') {
    ctx.fillStyle = '#7f1d1d';
    ctx.ellipse(6.8, 8, 2, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.moveTo(4, 7);
    ctx.quadraticCurveTo(7.2, 9.8, 10, 6.6);
    ctx.stroke();
  }
}

function drawFringe(ctx: CanvasRenderingContext2D, cls: FighterClass, look: Look) {
  ctx.fillStyle = look.hair;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (cls === 'sean') {
    // Straight bowl fringe
    ctx.moveTo(-14.6, 1);
    ctx.quadraticCurveTo(-16, -15, 0, -16.6);
    ctx.quadraticCurveTo(14, -16.4, 14.4, -4.2);
    ctx.lineTo(11, -5);
    ctx.lineTo(9.2, -3.4);
    ctx.lineTo(6.2, -5.2);
    ctx.lineTo(3.2, -3.2);
    ctx.lineTo(0, -5);
    ctx.lineTo(-3.4, -2.6);
    ctx.lineTo(-7.4, -4);
    ctx.lineTo(-9.6, 1.6);
  } else if (cls === 'andy') {
    // Thick straight fringe, a little messy on top
    ctx.moveTo(-14.4, 1);
    ctx.quadraticCurveTo(-17, -14, -6, -17.4);
    ctx.lineTo(-3, -16);
    ctx.lineTo(1, -18.6);
    ctx.lineTo(4, -16.4);
    ctx.quadraticCurveTo(15, -16, 14.6, -4.6);
    ctx.lineTo(11.6, -6.4);
    ctx.lineTo(8.6, -3.6);
    ctx.lineTo(6, -6.2);
    ctx.lineTo(1.6, -3);
    ctx.lineTo(-0.6, -5.8);
    ctx.lineTo(-5.4, -2.4);
    ctx.lineTo(-9.4, 1.2);
  } else if (cls === 'mj') {
    // Short, brushed up at the front
    ctx.moveTo(-14.2, 0);
    ctx.quadraticCurveTo(-16, -14, -3, -17.2);
    ctx.lineTo(1, -15.6);
    ctx.lineTo(4, -19);
    ctx.lineTo(7, -15.4);
    ctx.lineTo(11.4, -17);
    ctx.lineTo(12, -12.4);
    ctx.quadraticCurveTo(14.6, -9, 13, -6);
    ctx.quadraticCurveTo(4, -9.6, -5, -6.4);
    ctx.lineTo(-9.4, -0.6);
  } else if (cls === 'ian') {
    // Side-parted, thick
    ctx.moveTo(-14.6, 1.6);
    ctx.quadraticCurveTo(-17, -15, -1, -17.6);
    ctx.quadraticCurveTo(15.6, -18, 14.6, -4.4);
    ctx.quadraticCurveTo(10, -4.4, 6.6, -9.4);
    ctx.quadraticCurveTo(2, -3.8, -5, -4.2);
    ctx.lineTo(-9.4, 1.4);
  } else {
    // Big curly mop: overlapping curls, outline first so they merge into one shape
    const curls = [
      [-12.6, -3.4, 4], [-12, -10, 4.8], [-6.4, -14.6, 5], [0.4, -16, 5.2], [7, -14.2, 5],
      [12.2, -9.6, 4.4], [13, -5, 3], [8, -7.6, 3.6], [2.4, -7.4, 4], [-3.6, -6.6, 4.2], [-8.6, -4.6, 3.8],
    ] as const;
    for (const [x, y, r] of curls) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.fill();
    ctx.strokeStyle = look.shine;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const [x, y, r] of curls.slice(1, 9)) {
      ctx.moveTo(x + r * 0.5 * Math.cos(3.4), y + r * 0.5 * Math.sin(3.4));
      ctx.arc(x, y, r * 0.5, 3.4, 5.6);
    }
    ctx.stroke();
    return;
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Shine
  ctx.strokeStyle = look.shine;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(-1, -2, 12.4, Math.PI * 1.22, Math.PI * 1.5);
  ctx.stroke();
}
