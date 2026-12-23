import { ARENAS, GROUND_Y, WORLD_H, WORLD_W } from './rules.ts';
import type { ArenaId, ArenaSpec, SupplyKind } from './types.ts';

export const BRAWL_W = 3200;

const cache = new Map<ArenaId, ArenaSpec>();

/**
 * Online arena: the original stage, its mirror image, and a bridge in the middle.
 * Twice the width gives 11 players room to breathe while keeping the layouts they know.
 */
export function getBrawlArena(id: ArenaId): ArenaSpec {
  const hit = cache.get(id);
  if (hit) return hit;
  const base = ARENAS[id];
  const mx = (x: number, w = 0) => BRAWL_W - x - w;
  const bridge = base.platforms.find((p) => p.material === 'white_concrete')?.material ?? 'white_concrete';

  const platforms: ArenaSpec['platforms'] = [
    { ...base.platforms[0], w: BRAWL_W, h: WORLD_H - GROUND_Y },
  ];
  for (const p of base.platforms.slice(1)) {
    // Keep a clear gap for the centre bridge.
    const w = Math.min(p.w, 1440 - p.x);
    platforms.push({ ...p, w });
    platforms.push({ ...p, id: `${p.id}_m`, x: mx(p.x, w), w });
  }
  platforms.push({ id: 'bridge_low', x: 1470, y: 610, w: 260, h: 20, oneWay: true, material: bridge });
  platforms.push({ id: 'bridge_top', x: 1510, y: 440, w: 180, h: 18, oneWay: true, material: bridge });

  const pickups: Array<{ x: number; y: number; kind: SupplyKind }> = [];
  for (const p of base.pickupSpots) {
    pickups.push({ ...p }, { ...p, x: mx(p.x) });
  }
  pickups.push({ x: 1600, y: 440, kind: 'medkit' });

  const arena: ArenaSpec = {
    ...base,
    width: BRAWL_W,
    platforms,
    crates: base.crates.flatMap((c) => [c, { ...c, id: `${c.id}_m`, x: mx(c.x, c.w) }]),
    barrels: base.barrels.flatMap((b) => [b, { ...b, id: `${b.id}_m`, x: mx(b.x, b.w) }]),
    captureZone: { x: 1470, y: 500, w: 260, h: 110, labelKo: '중앙 다리' },
    pickupSpots: pickups,
  };
  cache.set(id, arena);
  return arena;
}

/** Eleven spread-out starting points, alternating ground and platforms. */
export function getBrawlSpawns(id: ArenaId): Array<{ x: number; y: number }> {
  const arena = getBrawlArena(id);
  const spots: Array<{ x: number; y: number }> = [];
  for (const x of [120, 700, 1250, 1600, 1950, 2500, 3080]) spots.push({ x, y: GROUND_Y });
  for (const p of arena.platforms.slice(1)) {
    if (p.y > 500 && p.w >= 200) spots.push({ x: p.x + p.w * 0.5, y: p.y });
  }
  return spots;
}

export function arenaWidth(a: ArenaSpec): number {
  return a.width ?? WORLD_W;
}
