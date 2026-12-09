/**
 * 邻居社交：每个 NPC 邻居有自己的持久化小岛（作物/杂草/野兽），
 * 随时间惰性演化。玩家可拜访、帮工（浇水/除草/驱兽 → 声望+好友度）、
 * 捣蛋（恶作剧 → 声望+但掉好友度）、雇佣（金币 → 邻居来你岛干活）。
 */
import type { ActionResult, BeastInstance, GameEvent, GameState, NeighborPersona, NeighborPlot, NeighborState } from './types';
import { allCrops, allBeasts, allNeighbors, beastDef, cropDef, neighborDef } from './registry';
import {
  ENERGY_COST, HELP_COIN, HELP_FRIENDSHIP_GAIN, HELP_PER_NEIGHBOR_PER_DAY, HELP_REPUTATION,
  HELP_XP, HIRE_COST, HIRE_FRIENDSHIP_GAIN, NEIGHBOR_BEAST_INTERVAL_MS, NEIGHBOR_BEAST_LEAVE_MS,
  MAX_NEIGHBOR_SCHEDULE_STEPS, NEIGHBOR_CYCLE_MS, NEIGHBOR_MAX_BEASTS, NEIGHBOR_MAX_WEEDS, NEIGHBOR_WEED_INTERVAL_MS,
  PRANK_PER_NEIGHBOR_PER_DAY, PRANK_REPUTATION,
  PRANK_FRIENDSHIP_LOSS, WATER_COOLDOWN_MS, WATER_SPEEDUP_RATIO, friendshipLevel,
} from './balance';
import { gainCoins, gainReputation, gainXp, spendCoins, spendEnergy } from './player';
import { cropView } from './crops';
import { clearWeed as clearOwnWeed } from './weeds';
import { dayKey } from './quests';
import { hashSeed, mulberry32, pick, randInt, type Rng } from './rng';
import { fail } from './types';

/** 邻居岛 uid 段起点：与玩家岛（从 1 开始）区分开 */
const NEIGHBOR_UID_BASE = 1_000_000;

/** 邻居可种的作物池（按低等级作物为主） */
function npcCropPool(): string[] {
  return allCrops().filter((c) => !c.isTree && c.unlockLevel <= 12).map((c) => c.id);
}

/** 从邻居岛状态里分配一个新 uid（持久化计数，重载后不撞号） */
function nUid(ns: NeighborState): number {
  ns.uidCounter += 1;
  return NEIGHBOR_UID_BASE + ns.uidCounter;
}

function between(rng: Rng, [lo, hi]: readonly [number, number]): number {
  return lo + Math.floor(rng() * (hi - lo));
}

/** 邻居岛的演化随机源：按邻居种子 + 时间窗派生，切片访问也得到相同结果 */
function simRng(ns: NeighborState, now: number): Rng {
  const persona = neighborDef(ns.defId);
  return mulberry32(hashSeed(`${persona.islandSeed}:${ns.defId}:${Math.floor(now / 3600_000)}`));
}

/**
 * 按绝对时间对齐一个演化事件的下一个触发时刻：
 * 先用"基准时刻 + 最小间隔"推出下一次，再用确定性哈希加一段 0..span 的相位。
 */
function scheduleFrom(state: NeighborState, kind: 'weed' | 'beast', anchor: number, now: number): number {
  const interval = kind === 'weed' ? NEIGHBOR_WEED_INTERVAL_MS : NEIGHBOR_BEAST_INTERVAL_MS;
  const span = Math.max(1, interval[1] - interval[0]);
  const base = Math.max(now, anchor) + interval[0];
  const phase = hashSeed(`${state.defId}:${kind}:${Math.floor(anchor / 3600_000)}`) % span;
  return base + phase;
}

export function generateNeighborState(persona: NeighborPersona, now: number): NeighborState {
  const rng = mulberry32(persona.islandSeed);
  const pool = npcCropPool();
  const plots: NeighborPlot[] = [];
  let uidCounter = 0;
  const nextId = (): number => NEIGHBOR_UID_BASE + (++uidCounter);
  const plotCount = randInt(rng, 6, 10);
  // 地块排成靠中心的小田字块
  const baseX = 7 + randInt(rng, 0, 2);
  const baseY = 7 + randInt(rng, 0, 2);
  for (let i = 0; i < plotCount; i++) {
    const x = baseX + (i % 4);
    const y = baseY + Math.floor(i / 4);
    const defId = persona.favoriteCrop && rng() < 0.35 ? persona.favoriteCrop : pick(rng, pool);
    const def = cropDef(defId);
    // 每块地一个独立的轮作节拍：起点在过去，周期 4-8 小时
    const cycleMs = between(rng, NEIGHBOR_CYCLE_MS);
    const cycles = 1 + Math.floor(rng() * 3);
    plots.push({
      uid: nextId(),
      x, y,
      cycleAnchor: now - cycles * cycleMs,
      cycleMs,
      crop: {
        defId,
        plantedAt: now - Math.floor(rng() * def.growMs),
        wateredBonusMs: 0,
        lastWateredAt: 0,
      },
    });
  }
  const weeds: NeighborState['weeds'] = [];
  const weedCount = randInt(rng, 2, 4);
  for (let i = 0; i < weedCount; i++) {
    weeds.push({ uid: nextId(), x: baseX - 2 - (i % 2), y: baseY + i });
  }
  return {
    defId: persona.id,
    friendship: 0,
    plots,
    weeds,
    beasts: [],
    placements: [],
    simulatedAt: now,
    nextWeedAt: now + between(rng, NEIGHBOR_WEED_INTERVAL_MS),
    nextBeastAt: now + between(rng, NEIGHBOR_BEAST_INTERVAL_MS),
    uidCounter: uidCounter,
    helpedToday: 0,
    prankedToday: 0,
    helpDay: dayKey(now),
  };
}

export function initNeighbors(state: GameState, now: number): void {
  // 老档/异常存档里邻居数组可能为空或缺少新字段：逐个校验并补齐
  if (state.neighbors.length === 0) {
    state.neighbors = allNeighbors().map((p) => generateNeighborState(p, now));
    return;
  }
  for (const ns of state.neighbors) ensureNeighborState(ns, now);
}

/**
 * 兼容旧存档：补齐邻居岛新增字段（轮作节拍、杂草/野兽排程、uid 计数），
 * 并修正与邻居 uid 段冲突的 uid。只补齐缺失/非法字段，不重置已有进度。
 */
function ensureNeighborState(ns: NeighborState, now: number): void {
  const legacy = ns as NeighborState & Partial<NeighborState>;
  if (typeof legacy.uidCounter !== 'number') {
    let maxUid = 0;
    for (const p of ns.plots ?? []) maxUid = Math.max(maxUid, p.uid);
    for (const w of ns.weeds ?? []) maxUid = Math.max(maxUid, w.uid);
    for (const b of ns.beasts ?? []) maxUid = Math.max(maxUid, b.uid);
    ns.uidCounter = Math.max(0, maxUid - NEIGHBOR_UID_BASE);
  }
  if (typeof ns.nextWeedAt !== 'number' || !(ns.nextWeedAt > 0)) {
    const rng = mulberry32(hashSeed(`weeds:${ns.defId}`));
    ns.nextWeedAt = now + between(rng, NEIGHBOR_WEED_INTERVAL_MS);
  }
  if (typeof ns.nextBeastAt !== 'number' || !(ns.nextBeastAt > 0)) {
    const rng = mulberry32(hashSeed(`beasts:${ns.defId}`));
    ns.nextBeastAt = now + between(rng, NEIGHBOR_BEAST_INTERVAL_MS);
  }
  for (const plot of ns.plots) {
    const rng = mulberry32(hashSeed(`cycle:${ns.defId}:${plot.uid}`));
    if (typeof (plot as NeighborPlot).cycleMs !== 'number' || !((plot as NeighborPlot).cycleMs! > 0)) {
      (plot as NeighborPlot).cycleMs = between(rng, NEIGHBOR_CYCLE_MS);
    }
    if (typeof (plot as NeighborPlot).cycleAnchor !== 'number') {
      (plot as NeighborPlot).cycleAnchor = ns.simulatedAt ?? now;
    }
  }
}

export function neighborByDefId(state: GameState, defId: string): NeighborState | undefined {
  return state.neighbors.find((n) => n.defId === defId);
}

/**
 * 按绝对时间对一块地做"轮作"：每过 cycleMs，NPC 收走成熟作物并补种下一茬。
 * 因为节拍由 cycleAnchor + k*cycleMs 决定，无论拜访/离线把时间切成多少段，
 * 收敛到同一个结果；每块地每帧最多算一次，不会随访问次数增长。
 */
function settleNeighborPlot(plot: NeighborPlot, persona: NeighborPersona, now: number): void {
  const cycleMs = plot.cycleMs && plot.cycleMs > 0 ? plot.cycleMs : NEIGHBOR_CYCLE_MS[0];
  let anchor = typeof plot.cycleAnchor === 'number' ? plot.cycleAnchor : now;
  // 没走完一个周期：地块保持原样（可能已被玩家帮工浇水加速）
  if (now < anchor + cycleMs) return;
  // 快进到最后一个已经过去的节拍点；空地和枯萎/成熟滞留的地块一并按节拍收菜补种
  const k = Math.floor((now - anchor) / cycleMs);
  anchor += k * cycleMs;
  const rng = mulberry32(hashSeed(`${persona.islandSeed}:${plot.uid}:${anchor}`));
  const pool = npcCropPool();
  const defId = rng() < 0.3 ? persona.favoriteCrop : pick(rng, pool);
  const def = cropDef(defId);
  // 补种时间落在这个周期的前段，剩余生长时间按真实时间继续推进
  const plantedAt = anchor + Math.floor(rng() * Math.min(def.growMs * 0.6, cycleMs * 0.5));
  plot.crop = { defId, plantedAt, wateredBonusMs: 0, lastWateredAt: 0 };
  plot.cycleAnchor = anchor;
  plot.cycleMs = cycleMs;
}

/**
 * 惰性演化邻居岛：作物轮作、杂草与野兽按各自排程生长/出现，均有密度上限。
 * 所有推进都以持久化的绝对时间戳为基准（simulatedAt / nextWeedAt / nextBeastAt），
 * 因此参观、离线、长时间挂机与来回切换多次得到一致结果。
 */
export function simulateNeighbor(ns: NeighborState, now: number): void {
  const persona = neighborDef(ns.defId);

  // ---- 作物轮作（每块地独立节拍）
  for (const plot of ns.plots) settleNeighborPlot(plot, persona, now);

  // ---- 野兽：到点的排程各迎来一只，岛上最多同时 NEIGHBOR_MAX_BEASTS 只，
  // 超出的最早到达者自行离开（不会破坏邻居作物）。规则只依赖时间窗内的排程点，
  // 与访问频率无关：逐段访问与一次性大跳跃结果一致。
  if (typeof ns.nextBeastAt !== 'number' || ns.nextBeastAt === 0) {
    ns.nextBeastAt = now + between(simRng(ns, now), NEIGHBOR_BEAST_INTERVAL_MS);
  }
  const BEAST_WINDOW = now - NEIGHBOR_BEAST_LEAVE_MS;
  const beastSpawns: number[] = [];
  let steps = 0;
  while (ns.nextBeastAt <= now && steps < MAX_NEIGHBOR_SCHEDULE_STEPS) {
    steps++;
    if (ns.nextBeastAt >= BEAST_WINDOW) beastSpawns.push(ns.nextBeastAt);
    ns.nextBeastAt = scheduleFrom(ns, 'beast', ns.nextBeastAt, ns.nextBeastAt);
  }
  if (ns.nextBeastAt <= now) ns.nextBeastAt = scheduleFrom(ns, 'beast', now, now);
  const beastQueue: BeastInstance[] = ns.beasts.filter((b) => b.spawnedAt + NEIGHBOR_BEAST_LEAVE_MS > now);
  for (const t of beastSpawns) {
    const rng = simRng(ns, t);
    const defId = pick(rng, allBeastsForLevel(ns));
    beastQueue.push({
      uid: nUid(ns), defId,
      x: 5 + randInt(rng, 0, 8),
      y: 5 + randInt(rng, 0, 8),
      hp: cropDefSafeHp(defId),
      spawnedAt: t,
    });
  }
  beastQueue.sort((a, b) => a.spawnedAt - b.spawnedAt);
  while (beastQueue.length > NEIGHBOR_MAX_BEASTS) beastQueue.shift();
  ns.beasts = beastQueue;

  // ---- 杂草：按排程缓慢生长，数量有上限（上限内的排程点才生成，规则与频率无关）
  if (typeof ns.nextWeedAt !== 'number' || ns.nextWeedAt === 0) {
    ns.nextWeedAt = now + between(simRng(ns, now), NEIGHBOR_WEED_INTERVAL_MS);
  }
  const weedQueue: { uid: number; x: number; y: number }[] = ns.weeds.slice();
  steps = 0;
  while (ns.nextWeedAt <= now && steps < MAX_NEIGHBOR_SCHEDULE_STEPS) {
    steps++;
    const rng = simRng(ns, ns.nextWeedAt);
    const weed = { uid: nUid(ns), x: 4 + randInt(rng, 0, 11), y: 4 + randInt(rng, 0, 11) };
    if (weedQueue.length < NEIGHBOR_MAX_WEEDS) weedQueue.push(weed);
    ns.nextWeedAt = scheduleFrom(ns, 'weed', ns.nextWeedAt, ns.nextWeedAt);
  }
  if (ns.nextWeedAt <= now) ns.nextWeedAt = scheduleFrom(ns, 'weed', now, now);
  ns.weeds = weedQueue;

  ns.simulatedAt = Math.max(ns.simulatedAt, now);
  resetNeighborDaily(ns, now);
}

/** 按日重置邻居互动次数（只依赖日期，重复加载/多次演化都幂等） */
export function resetNeighborDaily(ns: NeighborState, now: number): void {
  const day = dayKey(now);
  if (ns.helpDay !== day) {
    ns.helpDay = day;
    ns.helpedToday = 0;
    ns.prankedToday = 0;
  }
}

/** 邻居岛可能出现的野兽（与玩家等级无关，邻居也有自己的野兽烦恼） */
function allBeastsForLevel(_ns: NeighborState): string[] {
  return allBeasts().filter((b) => b.minLevel <= 6).map((b) => b.id);
}

function cropDefSafeHp(defId: string): number {
  try { return beastDef(defId).hp; } catch { return 2; }
}

function friendshipGain(state: GameState, ns: NeighborState, amount: number): GameEvent[] {
  const before = friendshipLevel(ns.friendship);
  ns.friendship = Math.max(0, ns.friendship + amount);
  const after = friendshipLevel(ns.friendship);
  const events: GameEvent[] = [];
  if (after > before) {
    // 好友度升级：邻居送礼
    const gift = 50 * after;
    events.push(...gainCoins(state, gift));
    events.push({ type: 'toast', target: 'msg.friendGift', amount: gift, data: ns.defId });
  }
  return events;
}

function helpGuard(ns: NeighborState, now: number): string | null {
  simulateNeighbor(ns, now);
  if (ns.helpedToday >= HELP_PER_NEIGHBOR_PER_DAY) return 'msg.helpLimit';
  return null;
}

function applyHelpReward(state: GameState, ns: NeighborState): GameEvent[] {
  ns.helpedToday += 1;
  gainReputation(state, HELP_REPUTATION);
  const events: GameEvent[] = [
    { type: 'helpNeighbor', target: ns.defId, amount: 1 },
    ...gainCoins(state, HELP_COIN),
    ...gainXp(state, HELP_XP),
    ...friendshipGain(state, ns, HELP_FRIENDSHIP_GAIN),
  ];
  return events;
}

/** 帮邻居浇水 */
export function helpWater(state: GameState, ns: NeighborState, plotUid: number, now: number): ActionResult {
  const guard = helpGuard(ns, now);
  if (guard) return fail(guard);
  const plot = ns.plots.find((p) => p.uid === plotUid);
  if (!plot || !plot.crop) return fail('msg.noCrop');
  const view = cropView(plot.crop, now);
  if (view.stage === 'ready' || view.stage === 'withered') return fail('msg.noNeedWater');
  if (now - plot.crop.lastWateredAt < WATER_COOLDOWN_MS) return fail('msg.waterCd');
  if (!spendEnergy(state, ENERGY_COST.helpNeighbor, now)) return fail('msg.noEnergy');
  plot.crop.wateredBonusMs += Math.round(view.etaMs * WATER_SPEEDUP_RATIO);
  plot.crop.lastWateredAt = now;
  return { ok: true, events: applyHelpReward(state, ns) };
}

/** 帮邻居除草 */
export function helpWeed(state: GameState, ns: NeighborState, weedUid: number, now: number): ActionResult {
  const guard = helpGuard(ns, now);
  if (guard) return fail(guard);
  const idx = ns.weeds.findIndex((w) => w.uid === weedUid);
  if (idx < 0) return fail('msg.notFound');
  if (!spendEnergy(state, ENERGY_COST.helpNeighbor, now)) return fail('msg.noEnergy');
  ns.weeds.splice(idx, 1);
  return { ok: true, events: applyHelpReward(state, ns) };
}

/** 帮邻居驱赶野兽（邻居岛的野兽一键驱逐） */
export function helpChaseBeast(state: GameState, ns: NeighborState, beastUid: number, now: number): ActionResult {
  const guard = helpGuard(ns, now);
  if (guard) return fail(guard);
  const idx = ns.beasts.findIndex((b) => b.uid === beastUid);
  if (idx < 0) return fail('msg.notFound');
  if (!spendEnergy(state, ENERGY_COST.helpNeighbor, now)) return fail('msg.noEnergy');
  ns.beasts.splice(idx, 1);
  return { ok: true, events: applyHelpReward(state, ns) };
}

/** 捣蛋：往邻居岛丢一株杂草，赚声望但掉好友度（原版特色：捣蛋得声望） */
export function prankNeighbor(state: GameState, ns: NeighborState, now: number): ActionResult {
  simulateNeighbor(ns, now);
  if (ns.prankedToday >= PRANK_PER_NEIGHBOR_PER_DAY) return fail('msg.prankLimit');
  if (!spendEnergy(state, ENERGY_COST.prank, now)) return fail('msg.noEnergy');
  ns.prankedToday += 1;
  ns.weeds.push({ uid: nUid(ns), x: 6 + Math.floor(Math.random() * 6), y: 6 + Math.floor(Math.random() * 6) });
  ns.friendship = Math.max(0, ns.friendship - PRANK_FRIENDSHIP_LOSS);
  gainReputation(state, PRANK_REPUTATION);
  return {
    ok: true,
    events: [{ type: 'prank', target: ns.defId, amount: 1 }],
  };
}

/** 雇佣邻居来自己岛干活：浇水全部 + 除草全部 + 驱兽全部（不耗能量） */
export function hireNeighbor(state: GameState, ns: NeighborState, now: number): ActionResult {
  simulateNeighbor(ns, now);
  if (!spendCoins(state, HIRE_COST)) return fail('msg.noCoins');
  let works = 0;
  for (const plot of state.plots) {
    if (!plot.crop) continue;
    const view = cropView(plot.crop, now);
    if (view.stage !== 'ready' && view.stage !== 'withered' && now - plot.crop.lastWateredAt >= WATER_COOLDOWN_MS) {
      plot.crop.wateredBonusMs += Math.round(view.etaMs * WATER_SPEEDUP_RATIO);
      plot.crop.lastWateredAt = now;
      works++;
    }
  }
  while (state.weeds.length > 0) {
    state.weeds.pop();
    works++;
  }
  while (state.beasts.length > 0) {
    state.beasts.pop();
    works++;
  }
  const events: GameEvent[] = [
    { type: 'hire', target: ns.defId, amount: 1 },
    ...friendshipGain(state, ns, HIRE_FRIENDSHIP_GAIN),
    { type: 'toast', target: 'msg.hireDone', amount: works },
  ];
  return { ok: true, events };
}

/** 进入邻居岛（拜访事件） */
export function visitNeighbor(state: GameState, defId: string, now: number): ActionResult {
  const ns = neighborByDefId(state, defId);
  if (!ns) return fail('msg.notFound');
  simulateNeighbor(ns, now);
  return { ok: true, events: [{ type: 'visit', target: defId, amount: 1 }] };
}

export { clearOwnWeed };
