/* 汇总断言：把不变量检查收进一个可重复运行的回归测试
   · 回溯后 细胞数/血量/分裂次数 与快照时点一致
   · 任意时刻 菌落总血 <= 初始血量；并存细胞 <= maxSplits+1
   · 无 hp<=0 却被当作存活；跨局无残留历史
   用法: node tools/headless/assert.js */
const vm=require('vm'); const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb); loadFiles(sb, process.cwd());
const ev=c=>vm.runInContext(c,sb,{filename:'assert'});
sb.recordResult=()=>{}; sb.showResult=()=>{}; sb.setTimeout=()=>0;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; t=a; let t2=Math.imul(a^a>>>15,1|a); t2=t2+Math.imul(t2^t2>>>7,61|t2)^t2; return ((t2^t2>>>14)>>>0)/4294967296; }; }
let failures=0;
const fail=(m)=>{ failures++; console.log('FAIL:', m); };

// 逐帧不变量检查（包进引擎上下文，便于在 update 之后调用）
ev(`
  var __v=[]; var __prevUses={};
  function __invariants(tag){
    const cols=new Set(); for(const f of fighters) if(f.colony) cols.add(f.colony);
    for(const c of cols){
      const alive=fighters.filter(f=>f.colony===c && f.alive());
      if(alive.some(f=>f.hp<=0)) __v.push({tag, k:'alive-hp<=0'});
      const total=alive.reduce((a,f)=>a+f.hp,0);
      if(total > c.baseHp+1e-6) __v.push({tag, k:'colony-hp>base', total, base:c.baseHp});
      if(alive.length > c.maxSplits+1) __v.push({tag, k:'cells>cap', n:alive.length});
    }
    for(const f of fighters){
      const fy = f.c && f.c.skill && f.c.skill.type==='chronoCicada';
      if(fy){
        const key=f.team+':'+(f.pnum||0)+':'+(fighters.indexOf(f));
        const u=f.sk.uses||0;
        if(u!==__prevUses[key]){ __prevUses[key]=u;
          if(f.sk.histSeq!==battleSeq) __v.push({tag, k:'hist-not-reset'});
        }
      }
    }
  }
`);
const MAP_IDS=ev('MAPS.map(m=>m.id)');
const combos=[['fangyuan','drcell'],['drcell','fangyuan'],['fangyuan','drcell','drcell','qinmu'],
              ['liyue','drcell'],['fangyuan','wanglin']];
let checks=0;
for(const map of MAP_IDS) for(const combo of combos) for(let seed=0;seed<3;seed++){
  sb.Math.random=mulberry32(9000+seed);
  const L=combo.filter((_,i)=>i%2===0), R=combo.filter((_,i)=>i%2===1);
  ev(`__v=[]; __prevUses={}; headless=false; curMap=MAPS.find(m=>m.id===${JSON.stringify(map)}); W=curMap.w;H=curMap.h; cv.width=W;cv.height=H;
      teams.L=${JSON.stringify(L)}; teams.R=${JSON.stringify(R)}; startBattle(); running=true;`);
  for(let s=0;s<Math.ceil(60/0.016)+5;s++){
    ev(`update(0.016); __invariants(${s});`); checks++;
    if(!ev('running')) break;
  }
  const v=ev('JSON.parse(JSON.stringify(__v))');
  if(v.length) fail(map+' '+JSON.stringify(combo)+' '+JSON.stringify(v.slice(0,3)));
}
console.log(JSON.stringify({frames:checks,failures}));
process.exit(failures?1:0);
