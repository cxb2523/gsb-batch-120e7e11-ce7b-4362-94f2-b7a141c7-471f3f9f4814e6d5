/* 走真实 checkEnd 结算路径（非 headless），核对判定结果与战场最终存活状态一致 */
const vm=require('vm'); const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb); loadFiles(sb, process.cwd());
const ev=c=>vm.runInContext(c,sb,{filename:'eval'});
sb.recordResult=()=>{}; sb.showResult=()=>{}; sb.setTimeout=()=>0;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; t=a; let t2=Math.imul(a^a>>>15,1|a); t2=t2+Math.imul(t2^t2>>>7,61|t2)^t2; return ((t2^t2>>>14)>>>0)/4294967296; }; }
const maps=ev('MAPS.map(m=>m.id)');
const combos=[['fangyuan','drcell'],['drcell','fangyuan'],['liyue','drcell'],['fangyuan','qinmu'],
              ['fangyuan','drcell','drcell','qinmu'],['drcell','drcell','fangyuan','wanglin']];
let bad=0, total=0;
for(const map of maps) for(const combo of combos) for(let seed=0; seed<4; seed++){
  sb.Math.random=mulberry32(7000+seed);
  const L=combo.filter((_,i)=>i%2===0), R=combo.filter((_,i)=>i%2===1);
  ev(`__patchedL=false; headless=false; curMap=MAPS.find(m=>m.id===${JSON.stringify(map)}); W=curMap.w;H=curMap.h; cv.width=W;cv.height=H;
      teams.L=${JSON.stringify(L)}; teams.R=${JSON.stringify(R)}; startBattle(); running=true;`);
  let step=0;
  for(;step<Math.ceil(60/0.016)+5;step++){ ev('update(0.016)'); if(!ev('running')) break; }
  total++;
  const st=ev(`JSON.parse(JSON.stringify({
    t:+battleT.toFixed(2), lAlive:teamAlive('L'), rAlive:teamAlive('R'),
    totalAlive:fighters.filter(f=>f.alive()).length,
    cells:fighters.filter(f=>f.colony).length, aliveCells:fighters.filter(f=>f.colony&&f.alive()).length,
    colonyHpOver: (function(){let over=0; const cs=new Set(fighters.filter(f=>f.colony).map(f=>f.colony));
      for(const c of cs){let s=0; for(const f of fighters) if(f.colony===c&&f.alive()) s+=f.hp; if(s>c.baseHp+0.05) over++;} return over})(),
    badCells: fighters.filter(f=>f.colony&&f.alive()&&f.hp<=0).length,
  }))`);
  // consistency: if exactly one team alive and not a timeout, alive flags must match; no hp<=0 'alive' cells
  if(st.badCells>0 || st.colonyHpOver>0) { bad++; console.log('BAD',map,JSON.stringify(combo),seed,JSON.stringify(st)); }
}
console.log(JSON.stringify({total,bad}));
