/* tools/headless/shim.js
   Minimal DOM/localStorage/canvas shim so the real engine.js + character/map/mechanic
   files can be loaded in Node with `vm` and driven without a browser.
   The goal is to run the *exact* game update code, not a reimplementation. */

const path = require('path');
const vm = require('vm');
const fs = require('fs');

function makeCtx(){ // 2d context stub: every draw call is a no-op
  const noop = ()=>{};
  const ctx = new Proxy({}, {
    get(t, k){
      if(k in t) return t[k];
      if(k === 'measureText') return ()=>({width: 10});
      if(k === 'canvas') return null;
      return noop;
    },
    set(t, k, v){ t[k]=v; return true; },
  });
  return ctx;
}

function makeCanvas(){
  const cv = {
    width: 400, height: 620,
    style: {},
    getContext: ()=> makeCtx(),
    toDataURL: ()=>'data:,',
  };
  return cv;
}

function makeElement(tag){
  const el = {
    tagName: (tag||'div').toUpperCase(),
    style: { display:'', cssText:'' },
    children: [],
    textContent: '',
    innerHTML: '',
    value: '',
    disabled: false,
    className: '',
    placeholder: '',
    checked: false,
    dataset: {},
    appendChild(c){ this.children.push(c); return c; },
    setAttribute(){}, getAttribute(){ return null; },
    addEventListener(){}, removeEventListener(){},
    focus(){}, select(){},
    querySelector(){ return null; },
    querySelectorAll(){ return []; },
    onclick: null,
    getContext(){ return makeCtx(); },
    toDataURL(){ return 'data:,'; },
  };
  return el;
}

function install(sandbox){
  // node globals the engine relies on
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.console = console;
  sandbox.performance = { now: ()=> Date.now() };
  sandbox.requestAnimationFrame = ()=>0;
  sandbox.cancelAnimationFrame = ()=>{};
  sandbox.setTimeout = setTimeout;
  sandbox.clearTimeout = clearTimeout;
  sandbox.Math = Math;
  sandbox.Date = Date;
  sandbox.JSON = JSON;
  sandbox.Object = Object;
  sandbox.Array = Array;
  sandbox.Set = Set;
  sandbox.Map = Map;
  sandbox.Number = Number;
  sandbox.String = String;
  sandbox.Boolean = Boolean;
  sandbox.Error = Error;
  const store = {};
  sandbox.localStorage = {
    getItem: k=> (k in store? store[k] : null),
    setItem: (k,v)=>{ store[k]=String(v); },
    removeItem: k=>{ delete store[k]; },
  };
  // $ selector: return a lazy stable element per selector
  const els = new Map();
  sandbox.document = {
    documentElement: makeElement('html'),
    querySelector(sel){
      if(!els.has(sel)) els.set(sel, sel==='#arena' ? makeCanvas() : makeElement('div'));
      return els.get(sel);
    },
    querySelectorAll(){ return []; },
    createElement(tag){ return makeElement(tag); },
    addEventListener(){},
    getElementById(id){ return this.querySelector('#'+id); },
  };
  sandbox.__els = els;
  sandbox.__ctx = makeCtx();
  // canvas element returned for #arena
  els.get = els.get;
}

function loadFiles(sandbox, rootDir){
  // Load in the same order index.html does: emblems -> engine -> manifest order.
  const read = f => fs.readFileSync(path.join(rootDir, f), 'utf8');
  const run = (rel) => {
    vm.runInContext(read(rel), sandbox, { filename: rel });
  };
  run('js/emblems.js');
  run('js/engine.js');
  const manifestSandbox = vm.runInContext(read('manifest.js'), sandbox); // sets window.GAME
  const G = sandbox.GAME;
  for(const n of (G.mechanics||[])) run('mechanics/'+n+'.js');
  for(const n of (G.maps||[])) run('maps/'+n+'.js');
  for(const n of (G.characters||[])) run('characters/'+n+'.js');
}

module.exports = { install, loadFiles, makeCanvas };
