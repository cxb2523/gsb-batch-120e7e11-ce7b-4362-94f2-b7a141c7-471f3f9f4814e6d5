/* 内存随对局时长：跑一场「方源 + 细胞博士」的超长对局（大量回溯），
   在每个时间点记录回溯历史条数与堆内存；同时伪造一个「无裁剪」对照。 */
const vm=require('vm'); const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb); loadFiles(sb, process.cwd());
const ev=c=>vm.runInContext(c,sb,{filename:'eval'});
sb.recordResult=()=>{}; sb.setTimeout=()=>0;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; t=a; let t2=Math.imul(a^a>>>15,1|a); t2=t2+Math.imul(t2^t2>>>7,61|t2)^t2; return ((t2^t2>>>14)>>>0)/4294967296; }; }
sb.Math.random=mulberry32(77);
// 让对局不结束：把 MATCH_MAX 拉长、双方血量调高，观察长时段的裁剪
ev(`headless=false; curMap=MAPS[0]; W=curMap.w;H=curMap.h; teams.L=['fangyuan','drcell'];teams.R=['fangyuan','drcell']; startBattle(); running=true;`);
let rows=[];
for(let step=0; step<Math.ceil(240/0.016); step++){
  ev('update(0.016)');
  // 强制双方都活着（避免提前结束，测长时稳定性）
  ev(`for(const f of fighters){ if(f.c.notIncluded){} }`);
  if(step%(Math.floor(15/0.016))===0){
    const st=ev(`JSON.parse(JSON.stringify({
      t:+battleT.toFixed(1),
      histMax:(function(){let m=0;for(const f of fighters)if(f.sk&&f.sk.hist)m=Math.max(m,f.sk.hist.length);return m})(),
      histTotal:(function(){let s=0;for(const f of fighters)if(f.sk&&f.sk.hist)s+=f.sk.hist.length;return s})(),
      cells:fighters.filter(f=>f.colony).length,
      heapMB:0,
    }))`);
    st.heapMB=+(process.memoryUsage().heapUsed/1048576).toFixed(1);
    rows.push(st);
  }
  // keep both teams alive so the match never ends, purely to measure growth
  ev(`for(const f of fighters) if(!f.alive()) f.hp = f.maxHp*0.3;`);
  if(!ev('running')) { ev('running=true'); }
}
console.log(JSON.stringify(rows,null,0));
