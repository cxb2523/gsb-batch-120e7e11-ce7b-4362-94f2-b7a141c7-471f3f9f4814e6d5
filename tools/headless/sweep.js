/* 全角色两两对局 × 8 地图的冒烟 + 不变量 + 超时统计
   用法: node tools/headless/sweep.js [matchesPerPair] */
const vm=require('vm'); const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb); loadFiles(sb, process.cwd());
const ev=c=>vm.runInContext(c,sb,{filename:'eval'});
sb.recordResult=()=>{}; sb.setTimeout=()=>0;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; t=a; let t2=Math.imul(a^a>>>15,1|a); t2=t2+Math.imul(t2^t2>>>7,61|t2)^t2; return ((t2^t2>>>14)>>>0)/4294967296; }; }
let rng=mulberry32(2024); sb.Math.random=()=>rng();
const ids=ev('ROSTER.map(c=>c.id)');
const maps=ev('MAPS.map(m=>m.id)');
const perPair=+process.argv[2]||1;
const t0=Date.now();
let total=0, errs=0, timeouts=0, maxT=0, maxHist=0, maxCells=0, viol=0;
const worst=[];
for(const map of maps){
  ev(`curMap=MAPS.find(m=>m.id===${JSON.stringify(map)}); W=curMap.w;H=curMap.h; cv.width=W;cv.height=H;`);
  for(let i=0;i<ids.length;i++) for(let j=i+1;j<ids.length;j++){
    for(let r=0; r<perPair; r++){
      rng=mulberry32(5000+i*37+j*101+r); sb.Math.random=()=>rng();
      const a=r%2?ids[j]:ids[i], b=r%2?ids[i]:ids[j];
      let res;
      try{ res=ev(`runHeadlessMatch(${JSON.stringify(a)},${JSON.stringify(b)},1)`); }
      catch(e){ errs++; console.log('ERR',map,a,b,e.message); continue; }
      total++;
      const info=ev(`JSON.parse(JSON.stringify({
        t:+battleT.toFixed(2), winner:${JSON.stringify('')},
        cells:fighters.filter(f=>f.colony).length,
        aliveCells:fighters.filter(f=>f.colony&&f.alive()).length,
        maxColHp:(function(){let m=0;const cols=new Set(fighters.filter(f=>f.colony).map(f=>f.colony));
          for(const c of cols){let s=0;for(const f of fighters) if(f.colony===c&&f.alive()) s+=f.hp; m=Math.max(m,s/c.baseHp)}return m})(),
        hist:(function(){let m=0;for(const f of fighters) if(f.sk&&f.sk.hist) m=Math.max(m,f.sk.hist.length);return m})(),
      }))`);
      maxT=Math.max(maxT,info.t); maxHist=Math.max(maxHist,info.hist); maxCells=Math.max(maxCells,info.cells);
      if(info.t>=59.9) timeouts++;
      if(info.maxColHp>1.02 || info.aliveCells>5) { viol++; console.log('VIOL',map,a,b,JSON.stringify(info)); }
      if(info.hist>400) console.log('HIST-BIG',map,a,b,info.hist);
    }
  }
}
console.log(JSON.stringify({total,errs,timeouts,timeoutPct:+(timeouts/total*100).toFixed(1),maxT,maxHist,maxCells,viol,ms:Date.now()-t0,avgMs:+(Date.now()-t0)/total}));
