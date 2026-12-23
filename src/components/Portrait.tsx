import { useEffect, useRef } from 'react';
import { drawCartoonHead } from '../game2d/heads';
import type { FighterClass } from '../game2d/types';

export function Portrait({ cls, size = 36, band = null }: { cls: FighterClass; size?: number; band?: string | null }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const d = Math.min(2, window.devicePixelRatio || 1);
    c.width = size * d;
    c.height = size * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.translate(size * 0.5, size * 0.55);
    drawCartoonHead(ctx, cls, size * 0.36, 'calm', 1, band);
  }, [cls, size, band]);
  return <canvas ref={ref} aria-hidden style={{ width: size, height: size }} className="shrink-0" />;
}
