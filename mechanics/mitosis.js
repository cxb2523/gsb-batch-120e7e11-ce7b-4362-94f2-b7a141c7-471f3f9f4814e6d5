/* =====================================================================
   mechanics/mitosis.js —— 有丝分裂（哈利的细胞博士用）
   可插拔机制示例：完全用引擎钩子实现，不改 engine.js。角色写 mechanic:'mitosis' 即可用。

   —— 设计（第三版：与时间回溯协同）——
     · 细胞正常掉血（AoE / 爆发 / 近战都真能打）
     · 每当整个菌落累计掉血跨过一档（splitFrac × 初始血量），分裂一次
     · 分裂 = 把当前血最多的细胞对半分成两个（血量守恒，不凭空变强）
     · 分裂次数封顶 maxSplits —— 所以最多 maxSplits+1 个细胞
     · 血量太低的细胞不再分裂；掉光即死

   一个菌落（同源细胞）共享一份「账本」col：
     dmg         累计承受伤害
     splitsUsed  已用分裂次数
     step/maxSplits  分裂档位
     budget      该菌落的**总血量预算**：初始血量。分裂只是把现有血量对半分，
                 不新造血量；所以任意时刻所有活细胞血量之和不得超过它——回溯最容易
                 破坏的正是这一点（把母细胞血量拉回旧值、而快照后分裂出的子细胞还在场，
                 总和就会翻倍，于是"怎么打都打不死"）。fromSnapshot 据此对账。

   时间回溯协作（引擎契约见 engine.js rewindApply）：
     snapshot(f)     把该细胞的账本引用 + 血量/累计伤害/分裂次数子账本交给快照项
     fromSnapshot()  回溯时把账本倒回该时点，并按预算对账（同一菌落只对一次）
     onRemoved()     细胞被回溯抹掉时从成员表移除
   注意：同源细胞引用同一个 col 对象，所以账本只有一份，回溯只需恢复一次（幂等）。
   ===================================================================== */

// 对半分裂一个细胞（血量守恒）。captured 是本帧已分裂过的细胞集合：
// 新分裂出的子细胞在同一帧内不得再被结算，避免"一次爆发伤害 → 母子连环分裂"的增殖。
function mitosisSplitOnce(col, p, captured){
  // 计入本帧尚未并入 fighters 的待生成细胞，否则同一帧多次分裂会绕过 cap
  const pending = pendingSpawns.filter(u => u.colony === col);
  const cells = fighters.filter(u => u.alive() && u.colony === col &&
                                     !(captured && captured.has(u)));
  if(!cells.length || cells.length + pending.length >= (p.cap ?? 8)) return;
  cells.sort((a, b) => b.hp - a.hp);
  const m = cells[0];
  if(m.hp < (p.dieHp ?? 2)) return;           // 太少血，分了只是白送两个残血

  const h = m.hp / 2;
  m.hp = h;
  const u = new Fighter(m.c, m.team, m.x, m.y);
  u.colony = col;                              // 关键：共用同一个菌落状态（覆盖 init 新建的那个）
  u.hp = h;
  u.gen = (m.gen || 0) + 1;                    // 世代：回溯抹除/父子关系用
  u.parentCell = m;                            // 谁是它的母细胞（诊断 + 回溯清理）
  if(!col.members) col.members=[];
  col.members.push(u);
  if(captured) captured.add(u);                // 本帧新生：冻结结算，下一帧才参与分裂

  const a = Math.random() * 6.283, rp = p.repel ?? 150;
  m.vx = -Math.cos(a)*rp; m.vy = -Math.sin(a)*rp;
  u.vx =  Math.cos(a)*rp; u.vy =  Math.sin(a)*rp;
  u.x += Math.cos(a)*m.r; u.y += Math.sin(a)*m.r;
  spawnUnit(u, m);                            // src=母细胞，回溯抹除时一并回收它的子弹
}

// 菌落总血量预算 = 初始血量（分裂只把血量对半分，不新造血量）。
// 任意时刻所有活细胞的血量之和不应超过它——回溯最容易破坏的正是这一点：
// 若把"母细胞"血量拉回旧值，而它在快照后才分裂出的子细胞仍在场上，总和就会翻倍。
const colonyBudget = col => col.baseHp;

// 按预算把一组活细胞的血量按比例压缩（总血量不得超过 budget）
function clampColonyToBudget(col){
  const cells = fighters.filter(u => u.alive() && u.colony === col);
  let total = 0;
  for(const c of cells) total += Math.max(0, c.hp);
  const budget = colonyBudget(col);
  if(total > budget && total > 0){
    const k = budget / total;
    for(const c of cells) c.hp *= k;
  }
}

registerMechanic('mitosis', {

  init(f, p){
    // 菌落共享状态：所有同源细胞引用同一个对象（分裂时手动传递）
    f.colony = {
      dmg: 0,                                  // 整个菌落累计承受的伤害
      splitsUsed: 0,
      maxSplits: p.maxSplits ?? 4,
      step: (p.splitFrac ?? 0.20) * f.maxHp,   // 每跨一个 step 就分裂
      baseHp: f.maxHp,                         // 初始总血量（预算基准）
      members: [f],                            // 本局该菌落的全部细胞（含已阵亡，供回溯对账）
      pendingSplits: 0,                        // 同帧内待结算的分裂（防止同一帧重复计入/重复分裂）
      lastFrame: -1,
    };
    f.gen = 0;
  },

  // 受伤：正常掉血（AoE/爆发/近战都生效），并按累计掉血触发分裂
  onHurt(f, amt, p){
    if(f.markT > 0) amt *= f.markMul;                 // 保留苏铭·魔印放大，让他仍能克制
    if(recMode && amt >= 1) floaters.push({ x:f.x, y:f.y-f.r-4, v:amt, t:0.85 });
    f.hp -= amt;                                       // 真实掉血

    const col = f.colony;
    if(col){
      col.dmg += amt;
      // 同帧内多次受伤：先累计，统一在帧末结算一档，避免"一次 AoE 连跳数级"制造重复细胞
      if(col.lastFrame !== battleFrame){
        col.lastFrame = battleFrame;
        col.pendingSplits = 0;
      }
      while(col.splitsUsed + col.pendingSplits < col.maxSplits &&
            col.dmg >= (col.splitsUsed + col.pendingSplits + 1) * col.step){
        col.pendingSplits++;
      }
    }
    return true;   // 已接管掉血（含分裂），引擎不再重复扣血
  },

  // 帧末结算：把本帧累计的待分裂兑现（新分裂出的细胞本帧冻结，防止同帧重复结算）
  tickFrame(f, p){
    const col = f.colony;
    if(!col || col.pendingSplits<=0) return;
    const n = col.pendingSplits; col.pendingSplits = 0;
    const captured = new Set();
    for(let k=0;k<n;k++){
      if(col.splitsUsed >= col.maxSplits) break;
      const before = fighters.filter(u=>u.alive()&&u.colony===col).length
                   + pendingSpawns.filter(u=>u.colony===col).length;
      col.splitsUsed++;
      mitosisSplitOnce(col, p, captured);
      const after = fighters.filter(u=>u.alive()&&u.colony===col).length
                  + pendingSpawns.filter(u=>u.colony===col).length;
      if(after === before){ col.splitsUsed--; }   // 没分出来（血太少/到上限）：这档不算
    }
    clampColonyToBudget(col);
  },

  /* ---------- 时间回溯钩子 ---------- */
  // 快照：账本引用 + 该细胞在此刻的血量/累计伤害子账本
  snapshot(f, p){
    const col = f.colony;
    if(!col) return null;
    return { col, hp: f.hp, dmg: col.dmg, splits: col.splitsUsed, gen: f.gen, alive: f.hp>0 };
  },
  // 回溯恢复：把账本倒回快照时点，并按预算对账（同一菌落同一次回溯只对账一次）
  fromSnapshot(f, rec, snapT, p, token){
    const m = rec && rec.m;
    if(!m || !m.col) return;
    f.gen = m.gen;
    const col = m.col;
    if(token !== undefined && col._rewindToken === token) return;
    if(token !== undefined) col._rewindToken = token;
    col.dmg = m.dmg;
    col.splitsUsed = m.splits;
    col.pendingSplits = 0;       // 本帧待结算的分裂属于"快照之后"的未来，一并作废
    col.lastFrame = -1;
    if(col.members) col.members = col.members.filter(u=>fighters.includes(u));
    clampColonyToBudget(col);
  },
  // 被回溯抹掉的细胞：从成员表移除（账本回退由 fromSnapshot 统一处理）
  onRemoved(f, p){
    const col = f.colony;
    if(!col) return;
    if(col.members) col.members = col.members.filter(u=>u!==f);
  },

  draw(f, ctx, p){
    // 细胞膜微光：血越满越亮，一堆细胞里看得出谁厚
    const frac = Math.max(0, Math.min(1, f.hp / (f.maxHp || 100)));
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r + 3, 0, 6.283);
    ctx.strokeStyle = `rgba(90,150,255,${0.22 + 0.5*frac})`;
    ctx.lineWidth = 2; ctx.stroke();
  },
});
