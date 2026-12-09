/**
 * 野兽入侵：按计划刷新 → 破坏作物 → 玩家战斗驱逐。
 * 战斗是回合制命中：每次攻击耗 1 能量，有暴击；野兽会反击破坏作物。
 */
import type { ActionResult, BeastInstance, GameState } from './types';
import { allBeasts, beastDef } from './registry';
import { BEAST_LEAVE_MS, ENERGY_COST, MAX_BEASTS, beastIntervalMs } from './balance';
import { addItem, gainCoins, gainXp, nextUid, petHasSkill, spendEnergy } from './player';
import { findStableFreeGrass } from './island';
import { hashSeed, mulberry32, rollChance, rollInt, rollWeighted } from './rng';
import { fail } from './types';

export function beastByUid(state: GameState, uid: number): BeastInstance | undefined {
  return state.beasts.find((b) => b.uid === uid);
}

/**
 * 下一次野兽出现时刻：由"上一个排程时刻"确定性地推出，
 * 不消耗全局随机数，因此无论把时间切成多少帧/多少次加载，排程都沿真实时间连续推进。
 */
function nextBeastTime(state: GameState, from: number): number {
  const [lo, hi] = beastIntervalMs(state.player.level);
  const rng = mulberry32(hashSeed(`${state.seed}:beast-schedule:${from}`));
  return from + lo + Math.floor(rng() * (hi - lo));
}

/**
 * 推进野兽刷新（tick 调用）。
 * 小狗宠物（scare_beast）会按 CD 自动吓跑一只野兽。
 * 返回"真正留在岛上"的新增野兽数（离线汇总用）。
 *
 * 时间轴规则：野兽到达后滞留 BEAST_LEAVE_MS 便自行离开（安静地离开，不破坏作物；
 * 只有玩家战斗时的反击才会踩作物）。补算时只考虑最近 BEAST_LEAVE_MS 内的排程点，
 * 因此：
 * - 长时间挂机/离线后岛上野兽密度始终不超过 MAX_BEASTS，不会一次性堆积；
 * - 结果只取决于当前时间窗口，逐帧推进与一次性大跳跃完全一致；
 * - 更早的排程点直接跳过（那些野兽早就离开了），单次推进耗时恒为有界。
 */
/** 单次推进最多沿排程链前进的步数（仅防御异常时钟；正常离线数月远小于此值） */
const MAX_SCHEDULE_STEPS = 2_000_000;

export function tickBeasts(state: GameState, now: number): number {
  const anchor = state.lastTickAt > 0 && state.lastTickAt < now
    ? state.lastTickAt
    : state.savedAt > 0 && state.savedAt < now ? state.savedAt : now;
  if (state.nextBeastAt <= 0) {
    // 首次排程从上次推进时刻起算：离线加载时接续真实时间，而不是从当前时刻重新起步
    state.nextBeastAt = nextBeastTime(state, anchor);
  }

  // 排程序列由 nextBeastAt 确定性递推，与调用频率无关。
  // 到 now 时仍可能活着的野兽，只能来自 [now - BEAST_LEAVE_MS, now] 内的排程点；
  // 窗口外的排程点仍沿链前进（相位不丢）但不再生成，因此长时间挂机不会堆积野兽。
  const windowStart = now - BEAST_LEAVE_MS;
  const spawns: number[] = [];
  let steps = 0;
  while (state.nextBeastAt <= now && steps < MAX_SCHEDULE_STEPS) {
    steps++;
    if (state.nextBeastAt >= windowStart) spawns.push(state.nextBeastAt);
    state.nextBeastAt = nextBeastTime(state, state.nextBeastAt);
  }
  if (state.nextBeastAt <= now) {
    // 异常时钟（排程点数超出防御上限）：从窗口起点按确定性间隔重新对齐，保证推进有界
    state.nextBeastAt = nextBeastTime(state, windowStart);
  }

  // 存活集合 = 仍在本地的旧野兽 ∪ 窗口内每个排程点迎来的新野兽，最多 MAX_BEASTS 只。
  // 超出密度的最早到达者离开（不踩作物）。这套规则只依赖当前窗口，天然与切片无关。
  const candidates: BeastInstance[] = [];
  const newIds = new Set<number>();
  for (const b of state.beasts) {
    if (b.spawnedAt + BEAST_LEAVE_MS > now) candidates.push(b);
  }
  for (const t of spawns) {
    const rng = mulberry32(hashSeed(`${state.seed}:beast:${t}`));
    const pool = allBeasts().filter((b) => state.player.level >= b.minLevel);
    if (pool.length === 0) continue;
    const weights = pool.map((b) => (b.rare ? 1 : 6));
    const def = rollWeighted(pool, weights, rng);
    const spot = findStableFreeGrass(state, rng);
    if (!spot) continue;
    const beast: BeastInstance = {
      uid: nextUid(state), defId: def.id, x: spot.x, y: spot.y,
      hp: def.hp, spawnedAt: t,
    };
    candidates.push(beast);
    newIds.add(beast.uid);
  }
  candidates.sort((a, b) => a.spawnedAt - b.spawnedAt);
  while (candidates.length > MAX_BEASTS) candidates.shift();
  state.beasts = candidates;
  // 只把"还留在岛上"的新野兽计入到达数：被密度上限挤走的过路野兽不算
  let spawned = 0;
  for (const b of state.beasts) if (newIds.has(b.uid)) spawned++;
  // lastTickAt 由 tickWorld 统一在本次推进全部完成后更新（杂草也依赖它）
  // 宠物驱兽
  for (const pet of state.pets) {
    if (!petHasSkill(state, pet.defId, 'scare_beast')) continue;
    if (now - pet.skillUsedAt < 2 * 3600_000) continue;
    if (state.beasts.length === 0) continue;
    state.beasts.shift();
    pet.skillUsedAt = now;
  }
  return spawned;
}

/**
 * 结算在 t 时刻及之前应离开的野兽。自然离开不破坏作物（只有玩家战斗的反击才会），
 * 因此这一步是纯时间清理，不依赖任何随机数。
 */
function departBeasts(state: GameState, t: number): number {
  const before = state.beasts.length;
  state.beasts = state.beasts.filter((b) => b.spawnedAt + BEAST_LEAVE_MS > t);
  return before - state.beasts.length;
}

export interface FightRound {
  hit: boolean;
  crit: boolean;
  defeated: boolean;
  /** 反击破坏的作物地块 uid（null = 未破坏） */
  trampledPlotUid: number | null;
  coins: number;
  drop: string | null;
}

/**
 * 攻击一次。timing ∈ [0,1] 是小游戏的打击精度：
 * >0.9 暴击（2 伤害）；>0.35 命中（1 伤害）；否则落空且野兽反击。
 */
export function fightBeast(state: GameState, uid: number, timing: number, now: number): ActionResult & { round?: FightRound } {
  const beast = beastByUid(state, uid);
  if (!beast) return fail('msg.notFound');
  if (!spendEnergy(state, ENERGY_COST.fight, now)) return fail('msg.noEnergy');
  const def = beastDef(beast.defId);

  const crit = timing >= 0.9;
  const hit = timing >= 0.35;
  const dmg = crit ? 2 : hit ? 1 : 0;
  beast.hp -= dmg;

  const round: FightRound = { hit, crit, defeated: false, trampledPlotUid: null, coins: 0, drop: null };
  const events: ActionResult['events'] = [];

  if (beast.hp <= 0) {
    round.defeated = true;
    round.coins = rollInt(def.coinMin, def.coinMax);
    gainCoins(state, round.coins);
    if (def.dropId && rollChance(def.dropChance ?? 0)) {
      round.drop = def.dropId;
      addItem(state, def.dropId, 1);
    }
    const levelEvents = gainXp(state, def.xp);
    state.beasts = state.beasts.filter((b) => b.uid !== uid);
    state.collections.beasts[def.id] = (state.collections.beasts[def.id] || 0) + 1;
    events.push({ type: 'beastKill', target: def.id, amount: 1 }, ...levelEvents);
  } else if (!hit) {
    // 反击：按 atk 概率破坏一株未成熟作物
    if (rollChance(Math.min(0.9, def.atk * 0.25))) {
      const victims = state.plots.filter((p) => p.crop);
      if (victims.length > 0) {
        const v = victims[rollInt(0, victims.length - 1)];
        v.crop = null;
        round.trampledPlotUid = v.uid;
      }
    }
  }
  return { ok: true, events, round };
}

/** 野兽滞留超时后自行离开（安静离开，不破坏作物）。tickBeasts 已内部清理，这里供单独调用。 */
export function tickBeastMischief(state: GameState, now: number): number {
  return departBeasts(state, now);
}
