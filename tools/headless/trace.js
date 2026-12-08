/* tools/headless/trace.js —— 在真实引擎里跑对局并逐帧检查不变量
   用法: node tools/headless/trace.js [reps]
*/
const vm=require('vm');
const {install,loadFiles}=require('./shim.js');

const ROOT=process.cwd();
const sb={}; install(sb); vm.createContext(sb);
loadFiles(sb, ROOT);
const ev=(code)=>vm.runInContext(code, sb, {filename:'eval'});

// 确定性 RNG
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
let RNG=mulberry32(999);
sb.Math.random = ()=>RNG();
sb.setTimeout = ()=>0;   // 结算卡不真正排队
sb.showResult = ()=>{};
sb.recordResult = ()=>{};   // 避免本地存储副作用

// 在 ctx 里安装检查器，返回异常列表
ev(`
  var __anomalies=[];
  var __lastUses=0;
  var __rewinds=0;
  var __resolve=null;
  function __colonyOfCtx(){
    const c=fighters.find(f=>f.colony);
    return c? c.colony : null;
  }
  function __cellSet(){ return fighters.filter(f=>f.colony); }
  function __check(tag){
    const fy=fighters.find(f=>f.c && f.c.id==='fangyuan');
    if(fy && (fy.sk.uses||0)!==__lastUses){
      if(fy.sk.uses>__lastUses) __rewinds++;
      __lastUses=fy.sk.uses||0;
      __checkRewind(tag);
    }
    // 1) 菌落细胞数不得超过 maxSplits+1
    const cells=__cellSet();
    const col=__colonyOfCtx();
    if(col){
      const maxCells=(col.maxSplits||4)+1;
      const alive=cells.filter(c=>c.alive()).length;
      if(alive>maxCells+1) __anomalies.push({tag,kind:'too-many-cells',alive,maxCells,t:battleT});
      if(col.splitsUsed>maxCells-1) __anomalies.push({tag,kind:'splits-used-over',splitsUsed:col.splitsUsed,t:battleT});
    }
    // 2) 细胞 hp 必须 <= maxHp（护盾单独）
    for(const c of cells) if(c.hp>c.maxHp+1e-6) __anomalies.push({tag,kind:'hp>maxHp',hp:c.hp,max:c.maxHp,t:battleT});
  }
  function __checkRewind(tag){
    const cells=__cellSet();
    const alive=cells.filter(c=>c.alive()).length;
    __rewindsLog.push({t:battleT, uses:__lastUses, cells:cells.length, alive,
      colonyDmg: cells.length? cells[0].colony.dmg : null,
      colonySplits: cells.length? cells[0].colony.splitsUsed : null,
      fighters:fighters.length});
  }
  var __rewindsLog=[];
`);

function runOne(idL, idR, mapId, ts=1, opts={}){
  const seed=opts.seed||7;
  RNG=mulberry32(seed);
  sb.Math.random=()=>RNG();
  sb.__RESET&&0;
  ev(`
    __anomalies=[]; __rewindsLog=[]; __lastUses=0; __rewinds=0;
    curMap=MAPS.find(m=>m.id===${JSON.stringify(mapId)}); W=curMap.w; H=curMap.h; cv.width=W; cv.height=H;
    teams.L=${JSON.stringify([idL])}; teams.R=${JSON.stringify([idR])};
    headless=false;
    // 屏蔽真实循环：直接 startBattle 后再手动逐帧 update + checkEnd
    startBattle(); cancelAnimationFrame(animId); running=true;
  `);
  const dt=0.016; let steps=0; const maxSteps=Math.ceil(60/dt)+5;
  while(steps<maxSteps){
    ev(`update(${dt}); __check(${steps});`);
    steps++;
    const aliveL=ev(`teamAlive('L')`), aliveR=ev(`teamAlive('R')`);
    const bt=ev(`battleT`);
    if(!aliveL||!aliveR||bt>=60) break;
    if(!ev(`running`)) break;   // checkEnd 结束对局
  }
  const out={
    idL,idR,mapId,seed,steps,
    t:+ev('battleT').toFixed(3),
    rewinds:ev('__rewinds'),
    anomalyCount:ev('__anomalies.length'),
    anomalies:ev('JSON.parse(JSON.stringify(__anomalies.slice(0,20)))'),
    rewindLog:ev('JSON.parse(JSON.stringify(__rewindsLog))'),
    final:ev(`JSON.parse(JSON.stringify({
      teamAlive:[teamAlive('L'),teamAlive('R')],
      total:fighters.length, alive:fighters.filter(f=>f.alive()).length,
      cells:fighters.filter(f=>f.colony).length,
      aliveCells:fighters.filter(f=>f.colony&&f.alive()).length,
      hist:(()=>{const f=fighters.find(f=>f.c.id==='fangyuan');return f&&f.sk.hist?f.sk.hist.length:0})(),
      uses:(()=>{const f=fighters.find(f=>f.c.id==='fangyuan');return f?f.sk.uses:null})(),
      colony: (()=>{const c=fighters.find(f=>f.colony); return c? {dmg:c.colony.dmg,splits:c.colony.splitsUsed,step:c.colony.step}:null})(),
    }))`),
  };
  return out;
}

const reps=+process.argv[2]||2;
const MAP_IDS=['arena','pillars','corridor','lava','edge','round','diamond','cross'];
let totalAn=0;
for(const m of MAP_IDS) for(let r=0;r<reps;r++){
  const res=runOne('fangyuan','drcell',m,1,{seed:1000+r});
  totalAn+=res.anomalyCount;
  console.log(JSON.stringify(res));
}
console.error('TOTAL ANOMALIES', totalAn);
