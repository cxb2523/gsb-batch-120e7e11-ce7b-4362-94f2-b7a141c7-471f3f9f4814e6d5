const vm=require('vm');
const {install,loadFiles}=require('./shim.js');
const sb={}; install(sb); vm.createContext(sb);
loadFiles(sb, process.cwd());
console.log('ROSTER', vm.runInContext("ROSTER.length", sb));
console.log('first', vm.runInContext("ROSTER[0].id", sb));
