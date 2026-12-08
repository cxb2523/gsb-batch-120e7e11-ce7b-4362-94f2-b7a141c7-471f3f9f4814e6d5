/* 性能与内存稳定性：
   · 单局耗时在长时间多轮下是否收敛（不越跑越慢）
   · 回溯历史 / 分裂账本的内存是否随对局时长增长
   用法: node tools/headless/perf.js [reps] */
const vm=require('vm'); const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb); loadFiles(sb, process.cwd());
const ev=c=>vm.runInContext(c,sb,{filename:'eval'});
sb.recordResult=()=>{}; sb.setTimeout=()=>0;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; t=a; let t2=Math.imul(a^a>>>15,1|a); t2=t2+Math.imul(t2^t2>>>7,61|t2)^t2; return ((t2^t2>>>14)>>>0)/4294967296; }; }

const reps=+process.argv[2]||120;
const pairs=[['fangyuan','drcell'],['drcell','fangyuan'],['fangyuan','fangyuan','drcell','drcell'],['fangyuan','qinmu'],['liyue','drcell'],['drcell','wanglin'],['fangyuan','jishi'],['drcell','xiaoyan']];
const maps=ev('MAPS.map(m=>m.id)');
const batches=8, perBatch=Math.ceil(reps/batches);
const batchStats=[];
let maxHist=0, maxSnaps=0, maxMembers=0, maxCells=0;
for(let b=0;b<batches;b++){
  const t0=process.hrtime.bigint();
  const heap0=process.memoryUsage().heapUsed;
  for(let k=0;k<perBatch;k++){
    const pair=pairs[(b*perBatch+k)%pairs.length];
    const map=maps[(b*perBatch+k)%maps.length];
    sb.Math.random=mulberry32(1000+k);
    ev(`curMap=MAPS.find(m=>m.id===${JSON.stringify(map)}); W=curMap.w;H=curMap.h; cv.width=W;cv.height=H;`);
    ev(`runHeadlessMatch(${JSON.stringify(pair[0])},${JSON.stringify(pair[1])},${pair.length>2?2:1})`);
    const st=ev(`JSON.parse(JSON.stringify({
      hist: (function(){let m=0;for(const f of fighters) if(f.sk&&f.sk.hist) m=Math.max(m,f.sk.hist.length); return m})(),
      snaps:(function(){let m=0;for(const f of fighters) if(f.sk&&f.sk.snaps) m=Math.max(m,f.sk.snaps.length); return m})(),
      members:(function(){let m=0;for(const f of fighters) if(f.colony&&f.colony.members) m=Math.max(m,f.colony.members.length); return m})(),
      cells:(function(){let m=0; const cs=new Set(fighters.filter(f=>f.colony).map(f=>f.colony)); for(const c of cs) m=Math.max(m,fighters.filter(f=>f.colony===c&&f.alive()).length); return m})(),
    }))`);
    maxHist=Math.max(maxHist,st.hist); maxSnaps=Math.max(maxSnaps,st.snaps);
    maxMembers=Math.max(maxMembers,st.members); maxCells=Math.max(maxCells,st.cells);
  }
  const ms=Number(process.hrtime.bigint()-t0)/1e6;
  const heap1=process.memoryUsage().heapUsed;
  batchStats.push({batch:b,ms:+ms.toFixed(0),msPerMatch:+(ms/perBatch).toFixed(2),heapMB:+(heap1/1048576).toFixed(1)});
  if(b===0) global.gc && global.gc();
}
console.log('batch stats:', JSON.stringify(batchStats));
console.log(JSON.stringify({reps:batches*perBatch,maxHist,maxSnaps,maxMembers,maxCells}));
// 收敛检查：后半均速 vs 前半均速
const half=batchStats.length/2;
const a=batchStats.slice(0,half).reduce((s,x)=>s+x.msPerMatch,0)/half;
const z=batchStats.slice(half).reduce((s,x)=>s+x.msPerMatch,0)/half;
console.log('firstHalf ms/match', a.toFixed(2), 'secondHalf', z.toFixed(2), 'ratio', (z/a).toFixed(2));
