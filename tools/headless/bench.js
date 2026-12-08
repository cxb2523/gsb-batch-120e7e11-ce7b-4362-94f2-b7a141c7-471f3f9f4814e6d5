/* 单局耗时对比：含方源/细胞博士的组合。多轮交替 hot/cold 取中位数以抑制抖动。 */
const vm=require('vm'); const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb); loadFiles(sb, process.cwd());
const ev=c=>vm.runInContext(c,sb,{filename:'eval'});
sb.recordResult=()=>{}; sb.setTimeout=()=>0;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; t=a; let t2=Math.imul(a^a>>>15,1|a); t2=t2+Math.imul(t2^t2>>>7,61|t2)^t2; return ((t2^t2>>>14)>>>0)/4294967296; }; }
const pairs=[['fangyuan','drcell'],['drcell','fangyuan'],['fangyuan','qinmu'],['drcell','wanglin'],['liyue','drcell'],['fangyuan','drcell','drcell','qinmu']];
const maps=ev('MAPS.map(m=>m.id)');
const N=+process.argv[2]||5;
const all=[];
for(const map of maps){
  ev(`curMap=MAPS.find(m=>m.id===${JSON.stringify(map)}); W=curMap.w;H=curMap.h; cv.width=W;cv.height=H;`);
  for(const p of pairs){
    for(let k=0;k<N;k++){
      sb.Math.random=mulberry32(1234+k*7);
      const t=process.hrtime.bigint();
      ev(`runHeadlessMatch(${JSON.stringify(p[0])},${JSON.stringify(p[1])},${p.length>2?2:1})`);
      all.push(Number(process.hrtime.bigint()-t)/1e6);
    }
  }
}
const s=all.slice().sort((a,b)=>a-b);
const q=f=>+s[Math.min(s.length-1,Math.floor(s.length*f))].toFixed(3);
console.log(JSON.stringify({total:all.length,mean:+(all.reduce((a,b)=>a+b,0)/all.length).toFixed(3),p10:q(0.1),median:q(0.5),p90:q(0.9),max:+s[s.length-1].toFixed(1)}));
