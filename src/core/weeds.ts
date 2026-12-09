/**
 * 杂草：随时间在岛上生长，清理得少量金币/经验（也是邻居帮工的对象）。
 */
import type { ActionResult, GameState } from './types';
import { ENERGY_COST, MAX_CATCHUP_STEPS, MAX_WEEDS, WEED_COIN, WEED_INTERVAL_MS, WEED_XP } from './balance';
import { gainCoins, gainXp, nextUid, spendEnergy } from './player';
import { findStableFreeGrass } from './island';
import { hashSeed, mulberry32 } from './rng';
import { fail } from './types';

/**
 * 下一株杂草的生长时刻：由上一个排程时刻确定性地推出。
 * 不消耗全局随机数 → 无论时间被切成多少帧/多少次加载，排程都沿真实时间连续推进。
 */
function nextWeedTime(state: GameState, from: number): number {
  const [lo, hi] = WEED_INTERVAL_MS;
  const rng = mulberry32(hashSeed(`${state.seed}:weed-schedule:${from}`));
  return from + lo + Math.floor(rng() * (hi - lo));
}

/** 推进杂草生长；返回新增数量 */
export function tickWeeds(state: GameState, now: number): number {
  let grown = 0;
  const anchor = state.lastTickAt > 0 && state.lastTickAt < now
    ? state.lastTickAt
    : state.savedAt > 0 && state.savedAt < now ? state.savedAt : now;
  if (state.nextWeedAt === 0) {
    // 首次排程从上次保存起算，离线加载时接续真实时间而不是从当前时刻重新起步
    state.nextWeedAt = nextWeedTime(state, anchor);
  }
  let guard = 0;
  while (now >= state.nextWeedAt && guard < MAX_CATCHUP_STEPS) {
    guard++;
    if (state.weeds.length >= MAX_WEEDS) {
      // 已到上限：本轮不再生成，但排程仍沿确定性序列前进（保持与切片无关）
      state.nextWeedAt = nextWeedTime(state, state.nextWeedAt);
      continue;
    }
    const rng = mulberry32(hashSeed(`${state.seed}:weed:${state.nextWeedAt}`));
    const spot = findStableFreeGrass(state, rng);
    if (spot) {
      state.weeds.push({ uid: nextUid(state), x: spot.x, y: spot.y, spawnedAt: state.nextWeedAt });
      grown++;
    }
    state.nextWeedAt = nextWeedTime(state, state.nextWeedAt);
  }
  if (guard >= MAX_CATCHUP_STEPS && now >= state.nextWeedAt) {
    // 极端长离线：按确定性序列把剩余排程推进到 now 之后（不重置随机相位）
    let skipped = 0;
    while (now >= state.nextWeedAt && skipped < MAX_CATCHUP_STEPS * 8) {
      state.nextWeedAt = nextWeedTime(state, state.nextWeedAt);
      skipped++;
    }
  }
  return grown;
}

export function clearWeed(state: GameState, uid: number, now: number): ActionResult {
  const idx = state.weeds.findIndex((w) => w.uid === uid);
  if (idx < 0) return fail('msg.notFound');
  if (!spendEnergy(state, ENERGY_COST.clearWeed, now)) return fail('msg.noEnergy');
  state.weeds.splice(idx, 1);
  const coinEvents = gainCoins(state, WEED_COIN);
  const levelEvents = gainXp(state, WEED_XP);
  return { ok: true, events: [{ type: 'clearWeed', amount: 1 }, ...coinEvents, ...levelEvents] };
}
