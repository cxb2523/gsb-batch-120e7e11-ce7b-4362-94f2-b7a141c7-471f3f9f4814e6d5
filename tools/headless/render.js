/* 渲染路径冒烟：boot + draw 不抛错（含回溯涟漪、细胞膜、护盾/血条） */
const vm=require('vm'); const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb); loadFiles(sb, process.cwd());
const ev=c=>vm.runInContext(c,sb,{filename:'eval'});
sb.recordResult=()=>{}; sb.showResult=()=>{}; sb.setTimeout=()=>0;
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; t=a; let t2=Math.imul(a^a>>>15,1|a); t2=t2+Math.imul(t2^t2>>>7,61|t2)^t2; return ((t2^t2>>>14)>>>0)/4294967296; }; }
sb.Math.random=mulberry32(1);
ev('boot()');
ev("teams.L=['fangyuan','drcell'];teams.R=['drcell','liyue']; startBattle(); running=true;");
let frames=0;
for(let i=0;i<2500;i++){ ev('update(0.016); draw();'); frames++; if(!ev('running')) break; }
console.log(JSON.stringify({boot:true,frames,drew:true}));
