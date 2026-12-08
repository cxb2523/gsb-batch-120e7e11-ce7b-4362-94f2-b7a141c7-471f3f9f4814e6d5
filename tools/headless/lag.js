/* tools/headless/lag.js —— 在「回溯发生的那一刻」对比回溯前后的细胞状态
   断言（按目标语义）：
     1. 回溯后的存活细胞数 == 快照时点的存活细胞数（"回到那一刻"）
     2. 回溯后的菌落总血量 == 快照时点的活细胞血量之和（不能因为"母细胞回旧血量
        而分裂子细胞还在"而凭空变多）
     3. 已用分裂次数 == 快照时点的值
     4. 存活细胞数 <= maxSplits+1
     5. 回溯前后场上不得残留"快照时不存在"的细胞（数量不得多于快照时点）
   用法: node tools/headless/lag.js [reps]
*/
const vm=require('vm');
const {install,loadFiles}=require('./shim.js');
const ROOT=process.cwd();
const sb={}; install(sb); vm.createContext(sb);
loadFiles(sb, ROOT);
const ev=c=>vm.runInContext(c,sb,{filename:'eval'});

function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); a=a+0x6D2B79F5|0; t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }

// 记录每轮回溯：在 cicadaRewind 执行前后对比。为了拿到"快照时点"的真实状态，
// 这里让探针按引擎同款规则选快照，并从快照项里读出 hp / 机制账本。
ev(`
var __rew=[];
var __origRewind=cicadaRewind;
cicadaRewind=function(f,s){
  const uses=(f.sk.uses||0);
  if(uses>=s.depths.length) return false;
  const back=s.depths[uses];
  let snap=null;
  for(const h of (f.sk.hist||[])){ if(battleT-h.t>=back) snap=h; else break; }
  if(!snap){ __rew.push({t:+battleT.toFixed(2),ok:false,why:'nohist',uses}); return false; }
  const snapCells = snap.list.filter(r=>r.u.colony && r.u.colony && r.hp>0);
  const snapHp = snapCells.reduce((a,r)=>a+r.hp,0);
  const snapSplits = (()=>{ const r=snapCells[0]; return r&&r.m? r.m.splits : null; })();
  const nowCells = fighters.filter(u=>u.colony);
  const before = { t:+battleT.toFixed(2), ok:true, uses, snapT:+snap.t.toFixed(2),
    snapAlive:snapCells.length, snapHp:+snapHp.toFixed(1), snapSplits,
    nowAlive:nowCells.filter(c=>c.alive()).length, nowHp:+nowCells.reduce((a,c)=>a+Math.max(0,c.hp),0).toFixed(1),
    nowSplits: nowCells.length? nowCells[0].colony.splitsUsed : null };
  const r=__origRewind(f,s);
  const afterCells = fighters.filter(u=>u.colony);
  before.afterAlive = afterCells.filter(c=>c.alive()).length;
  before.afterHp = +afterCells.reduce((a,c)=>a+Math.max(0,c.hp),0).toFixed(1);
  before.afterSplits = afterCells.length? afterCells[0].colony.splitsUsed : null;
  before.maxCells = (afterCells.length? (afterCells[0].colony.maxSplits||4)+1 : 0);
  before.ret = r;
  __rew.push(before);
  return r;
};
`);

function runOne(idL,idR,mapId,seed){
  sb.Math.random=mulberry32(seed);
  ev(`__rew=[]; headless=false; curMap=MAPS.find(m=>m.id===${JSON.stringify(mapId)}); W=curMap.w; H=curMap.h; cv.width=W; cv.height=H;
      teams.L=${JSON.stringify([idL])}; teams.R=${JSON.stringify([idR])};
      startBattle(); running=true;`);
  for(let s=0;s<Math.ceil(60/0.016)+5;s++){ ev('update(0.016)'); if(!ev('running')) break; }
  return ev('JSON.parse(JSON.stringify(__rew))');
}

const reps=+process.argv[2]||2;
const MAP_IDS=['arena','pillars','corridor','lava','edge','round','diamond','cross'];
let bad=0, checked=0;
for(const m of MAP_IDS) for(let r=0;r<reps;r++){
  const logs=runOne('fangyuan','drcell',m,7000+r);
  for(const L of logs){
    if(!L.ok) continue;
    checked++;
    const issues=[];
    if(L.afterAlive!==L.snapAlive) issues.push('alive!=snaps');
    if(L.afterSplits!==L.snapSplits) issues.push('splits!=snaps');
    if(Math.abs(L.afterHp-L.snapHp)>0.01) issues.push('hp!=snaps');
    if(L.afterAlive>L.maxCells) issues.push('alive-over-cap');
    if(L.afterAlive>L.nowAlive && L.afterAlive>L.snapAlive) issues.push('cells-grew');
    if(issues.length){ bad++; console.log(JSON.stringify({map:m,seed:7000+r,...L,issues})); }
  }
}
console.error(`rewinds checked ${checked}, BAD ${bad}`);
