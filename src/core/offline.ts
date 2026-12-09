/**
 * 离线进度结算：加载存档时对比上次保存时间，
 * 推进世界并生成"离开期间发生了什么"的摘要。
 */
import type { GameState } from './types';
import { tickWorld } from './state';
import { readyPlotCount } from './crops';
import { readyAnimalCount } from './animals';
import { maxEnergy } from './balance';

export interface OfflineSummary {
  awayMs: number;
  cropsReady: number;
  animalsReady: number;
  beastsArrived: number;
  weedsGrown: number;
  cropsTrampled: number;
  energyRestored: number;
  petGift: string | null;
}

const MIN_AWAY_MS = 3 * 60_000;

/**
 * 结算离线期间的世界变化。返回 null 表示离开时间太短不弹摘要。
 *
 * 幂等：推进基准是 state.lastTickAt（世界真正演化到的时刻），而不是 savedAt。
 * 若加载时世界已推进过，这里再用同一个 now 结算也不会重复发放或提前清零。
 */
export function settleOffline(state: GameState, now: number): OfflineSummary | null {
  const awayMs = now - state.savedAt;
  const energyBefore = state.player.energy;
  // 离开以来真正新增的成熟作物：以世界上次推进到的时刻为基线
  const since = state.lastTickAt > 0 && state.lastTickAt < now ? state.lastTickAt : state.savedAt;
  const readyBefore = readyPlotCount(state, since);
  const animalsBefore = readyAnimalCount(state, since);

  const tick = tickWorld(state, now);

  if (awayMs < MIN_AWAY_MS) return null;
  return {
    awayMs,
    cropsReady: Math.max(0, readyPlotCount(state, now) - readyBefore),
    animalsReady: Math.max(0, readyAnimalCount(state, now) - animalsBefore),
    beastsArrived: tick.beastsArrived,
    weedsGrown: tick.weedsGrown,
    cropsTrampled: tick.cropsTrampled,
    energyRestored: Math.min(maxEnergy(state.player.level), state.player.energy) - energyBefore,
    petGift: tick.petGift,
  };
}
