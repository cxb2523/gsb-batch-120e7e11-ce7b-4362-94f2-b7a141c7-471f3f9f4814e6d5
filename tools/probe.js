'use strict';
/*
 * Headless probe for Borders & Crowns (src/game.js).
 *
 * Loads the real game logic into a vm sandbox with a stubbed DOM, then runs
 * scenarios against the requirements:
 *
 *   roundtrip    save -> load -> save must be byte-identical, every turn
 *   determinism  a run that reloads after every turn must end in exactly the
 *                same state as a run that never reloads
 *   march        a marching army's position/strength stay consistent; the
 *                march never gains troops, never stands on foreign land, and
 *                survives a save/load mid-march
 *   doubleturn   rapid / re-entrant endTurn must not settle anything twice;
 *                the player's army must never grow without recruitment
 *   fog          army numbers of nations outside the fog of war must not
 *                appear in the panel, diplomacy list or rankings
 *   perf         per-turn settlement + save-serialization time and heap use
 *                over many turns (best with: node --expose-gc tools/probe.js)
 *
 * Usage: node tools/probe.js [scenario] [perfTurns]   (default: all)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');

// ---------------------------------------------------------------- DOM stubs
function makeCtx2D() {
  const target = {};
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'isPointInPath') return () => false;
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
class El {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.style = { setProperty() {} };
    this.classList = { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } };
    this.children = [];
    this.dataset = {};
    this._html = '';
    this.textContent = '';
    this.value = '';
    this.disabled = false;
    this.width = 0; this.height = 0;
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this.children = []; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener() {} removeEventListener() {}
  setAttribute() {} getAttribute() { return null; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
  get offsetHeight() { return 48; }
  get offsetWidth() { return 100; }
  focus() {} blur() {}
  getContext() { return this._ctx || (this._ctx = makeCtx2D()); }
  setPointerCapture() {} releasePointerCapture() {}
  get clientWidth() { return 1280; }
  get clientHeight() { return 800; }
}
function makeSandbox() {
  const els = {};
  const store = new Map();
  const document = {
    getElementById: id => els[id] || (els[id] = new El('div')),
    createElement: t => new El(t),
    addEventListener() {},
    querySelectorAll: () => [],
    documentElement: new El('html'),
    body: new El('body'),
    fonts: { ready: Promise.resolve() },
  };
  const sandbox = {
    console, performance, Promise, Math, JSON, Object, Array, Map, Set, Uint8Array, Int8Array, Int16Array, Int32Array,
    Float32Array, Float64Array, Uint8ClampedArray, Infinity, NaN, isNaN, isFinite, parseInt, parseFloat, String, Number, Boolean, Error,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); },
    },
    navigator: {},
    addEventListener() {}, removeEventListener() {},
    innerWidth: 1280, innerHeight: 800,
    devicePixelRatio: 1,
    requestAnimationFrame: () => 0,
    matchMedia: () => ({ matches: false }),
    Path2D: class { moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} },
    __els: els,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return sandbox;
}

const EPILOGUE = `
;window.__test = {
  newGame, endTurn, serialize, restore, save, saveTo, readSlot, clearSlot,
  armyTxt, armySeen, armyKnown, armyOf, fleetOf, incomeOf, countOf, availAt, fmt,
  startMarch, pathTo, ownPath, planMarches, updateMarches, resolveMoves, gatherAll,
  declareWar, makePeace, formAlliance, setRel, relOf, atWar, allied, enemiesOf, alliesOf, ownedBy,
  renderPanel, openDiplomacy, openRankings, refresh, nextEvent,
  P, CN, byId, NP, NC, UI,
  getG: () => G, getSeed: () => seed, setSeed: s => { seed = s >>> 0; },
  getPending: () => pendingEvents,
  el: id => $(id),
};`;

function loadGame() {
  const data = fs.readFileSync(path.join(ROOT, 'src', 'data.json'), 'utf8');
  const game = fs.readFileSync(path.join(ROOT, 'src', 'game.js'), 'utf8');
  const sandbox = makeSandbox();
  vm.createContext(sandbox);
  vm.runInContext('const D = ' + data + ';\n' + game + '\n' + EPILOGUE, sandbox, { filename: 'game.js' });
  const T = sandbox.window.__test;
  T.__sandbox = sandbox;
  return T;
}

// ---------------------------------------------------------------- helpers
let failures = 0;
function check(ok, label, detail) {
  if (ok) { console.log('  PASS  ' + label); }
  else { failures++; console.log('  FAIL  ' + label + (detail ? '  ->  ' + detail : '')); }
}
function diffJson(a, b) {
  const A = JSON.parse(a), B = JSON.parse(b);
  const keys = new Set([...Object.keys(A), ...Object.keys(B)]);
  const out = [];
  for (const k of keys) {
    const sa = JSON.stringify(A[k]), sb = JSON.stringify(B[k]);
    if (sa !== sb) {
      let note = '';
      if (Array.isArray(A[k]) && Array.isArray(B[k])) {
        const n = Math.max(A[k].length, B[k].length);
        for (let i = 0; i < n; i++) {
          if (JSON.stringify(A[k][i]) !== JSON.stringify(B[k][i])) {
            note = ` first diff at [${i}]: ${JSON.stringify(A[k][i])} vs ${JSON.stringify(B[k][i])}`;
            break;
          }
        }
        note = ` len ${A[k].length} vs ${B[k].length};` + note;
      } else {
        note = ` ${sa && sa.slice(0, 80)} vs ${sb && sb.slice(0, 80)}`;
      }
      out.push(k + ':' + note);
    }
  }
  return out;
}
// deterministic per-turn actions, identical for any run given identical state
function driveActions(T, turn) {
  const G = T.getG(), pl = G.player;
  if (!G.alive[pl]) return;
  if (turn === 3) {   // start a war so two-phase turns and battles happen
    const nb = new Set();
    for (const i of T.ownedBy(pl)) for (const j of T.P[i].nb) if (G.owner[j] !== pl) nb.add(G.owner[j]);
    const foe = [...nb].sort((a, b) => T.armyOf(a) - T.armyOf(b))[0];
    if (foe != null && !T.atWar(pl, foe)) T.declareWar(pl, foe);
  }
  if (turn % 2 === 0) {   // a long march from the strongest province
    const own = T.ownedBy(pl);
    let src = -1, best = 0;
    for (const i of own) { const a = T.availAt(i); if (a > best) { best = a; src = i; } }
    if (src >= 0 && best >= 400) {
      let dest = -1, bd = 0;
      for (const j of own) {
        if (j === src) continue;
        const d = Math.abs(T.P[j].x - T.P[src].x) + Math.abs(T.P[j].y - T.P[src].y);
        if (d > bd && G.owner[j] === pl) { bd = d; dest = j; }
      }
      if (dest >= 0) {
        const p = T.pathTo(src, dest, pl);
        if (p && p.length > 2) T.startMarch(src, dest, Math.floor(best / 2), p);
      }
    }
  }
  if (turn % 3 === 0) {   // a plain one-step move order
    const own = T.ownedBy(pl);
    for (const i of own) {
      const a = T.availAt(i);
      if (a < 200) continue;
      const j = T.P[i].nb.find(k => G.owner[k] === pl);
      if (j != null) { G.orders.push({ c: pl, from: i, to: j, n: Math.floor(a / 2) }); break; }
    }
  }
}
function startGame(T, seed, nation) {
  T.setSeed(seed);
  T.newGame(T.byId[nation] != null ? T.byId[nation] : 0);
  T.UI.picking = false;
}

// ---------------------------------------------------------------- scenarios
function scRoundtrip() {
  console.log('\n== roundtrip: save -> load -> save identical, every turn ==');
  const T = loadGame();
  startGame(T, 0xC0FFEE, 'USA');
  let bad = 0, liveBad = 0;
  for (let turn = 1; turn <= 25; turn++) {
    driveActions(T, turn);
    T.endTurn();
    // live state before save vs state after load must be identical
    const G = T.getG();
    const liveArmy = Array.from(G.army), livePop = Array.from(G.pop), liveGold = Array.from(G.gold);
    const liveMarches = JSON.stringify(G.marches), liveOrders = JSON.stringify(G.orders);
    const s1 = JSON.stringify(T.serialize());
    T.restore(JSON.parse(s1));
    const R = T.getG();
    const diffs = [];
    for (let i = 0; i < T.NP; i++) {
      if (R.army[i] !== liveArmy[i]) { diffs.push(`army[${i}] ${liveArmy[i]} -> ${R.army[i]}`); break; }
    }
    for (let i = 0; i < T.NP; i++) {
      if (R.pop[i] !== livePop[i]) { diffs.push(`pop[${i}] ${livePop[i]} -> ${R.pop[i]}`); break; }
    }
    for (let c = 0; c < T.NC; c++) {
      if (R.gold[c] !== liveGold[c]) { diffs.push(`gold[${c}] ${liveGold[c]} -> ${R.gold[c]}`); break; }
    }
    if (JSON.stringify(R.marches) !== liveMarches) diffs.push('marches differ');
    if (JSON.stringify(R.orders) !== liveOrders) diffs.push('orders differ');
    if (diffs.length) { liveBad++; if (liveBad <= 3) console.log(`  turn ${R.turn}: Live State changed by Reload: ` + diffs.join('; ')); }
    const s2 = JSON.stringify(T.serialize());
    if (s1 !== s2) {
      bad++;
      if (bad <= 3) console.log(`  turn ${T.getG().turn}: save/load mismatch:\n    ` + diffJson(s1, s2).join('\n    '));
    }
  }
  check(bad === 0, 'serialize/restore round-trip identical for 25 turns', bad + ' mismatched turns');
  check(liveBad === 0, 'live State identical after every Reload', liveBad + ' turns drifted');
}

function scDeterminism() {
  console.log('\n== determinism: reload after every turn == never reloading ==');
  const run = reload => {
    const T = loadGame();
    startGame(T, 777, 'USA');
    for (let turn = 1; turn <= 20; turn++) {
      driveActions(T, turn);
      T.endTurn();
      if (reload) T.restore(JSON.parse(JSON.stringify(T.serialize())));
    }
    return JSON.stringify(T.serialize());
  };
  const a = run(false), b = run(true);
  check(a === b, 'final state identical with/without mid-game reloads', diffJson(a, b).slice(0, 6).join(' | '));
}

function scMarch() {
  console.log('\n== march: position/strength consistency across turns and reloads ==');
  const T = loadGame();
  startGame(T, 424242, 'USA');
  const pl = T.getG().player;
  const own = T.ownedBy(pl);
  let src = -1, best = 0;
  for (const i of own) { const a = T.availAt(i); if (a > best) { best = a; src = i; } }
  // farthest *reachable* province, so the march runs for several turns
  const cands = own.filter(j => j !== src)
    .map(j => ({ j, d: Math.abs(T.P[j].x - T.P[src].x) + Math.abs(T.P[j].y - T.P[src].y) }))
    .sort((a, b) => b.d - a.d);
  let dest = -1, p = null;
  for (const c of cands) { const q = T.pathTo(src, c.j, pl); if (q && q.length > 3) { dest = c.j; p = q; break; } }
  if (dest < 0) { console.log('  (no long march possible, scenario skipped)'); return; }
  T.startMarch(src, dest, Math.floor(best / 2), p);
  const id = T.getG().marches[0] && T.getG().marches[0].id;
  console.log(`  march #${id}: ${T.P[src].name} -> ${T.P[dest].name}, ${p.length - 1} steps, ${Math.floor(best / 2)} soldiers`);
  let prevN = Infinity, grew = 0, foreign = 0, lost = 0, reloadBad = 0, gone = 0;
  for (let turn = 1; turn <= 14; turn++) {
    T.endTurn();
    const G = T.getG();
    const m = G.marches.find(x => x.id === id);
    if (!m) { if (turn <= 2) { gone++; console.log(`  turn ${G.turn}: march vanished right after being ordered`); } continue; }
    if (m.n > prevN) { grew++; console.log(`  turn ${G.turn}: march grew ${prevN} -> ${m.n}`); }
    if (G.owner[m.at] !== pl) { foreign++; console.log(`  turn ${G.turn}: march stands on foreign land ${T.P[m.at].name}`); }
    if (G.army[m.at] < m.n) { lost++; console.log(`  turn ${G.turn}: march claims ${m.n} but province holds ${G.army[m.at]}`); }
    prevN = m.n;
    const before = JSON.stringify(G.marches);
    T.restore(JSON.parse(JSON.stringify(T.serialize())));
    const after = JSON.stringify(T.getG().marches);
    if (before !== after) { reloadBad++; console.log(`  turn ${G.turn}: march changed across reload:\n    ${before}\n    ${after}`); }
  }
  check(gone === 0, 'march does not vanish after being ordered');
  check(grew === 0, 'march never gains soldiers out of nowhere');
  check(foreign === 0, 'march never stops on foreign land');
  check(lost === 0, 'march troops always match the province garrison');
  check(reloadBad === 0, 'march identical across save/load mid-march');

  // two marches arriving at the same province must share its garrison, not each claim all of it
  const T2 = loadGame();
  startGame(T2, 11, 'USA');
  const G2 = T2.getG(), pl2 = G2.player;
  const hub = T2.ownedBy(pl2).find(i => T2.P[i].adj.filter(j => G2.owner[j] === pl2).length >= 2);
  if (hub != null) {
    const nbs = T2.P[hub].adj.filter(j => G2.owner[j] === pl2).slice(0, 2);
    G2.army[hub] = 500;
    G2.marches.push(
      { id: 9001, at: nbs[0], next: hub, dest: nbs[0], n: 1000, path: [nbs[0], hub], sent: true },
      { id: 9002, at: nbs[1], next: hub, dest: nbs[1], n: 1000, path: [nbs[1], hub], sent: true });
    T2.updateMarches();
    const total = G2.marches.filter(m => m.at === hub).reduce((a, m) => a + m.n, 0);
    check(total <= 500, `two marches sharing one garrison claim ${total} of its 500 soldiers, not more`);
  }
}

function scDoubleTurn() {
  console.log('\n== doubleturn: rapid and re-entrant end turn ==');
  // 1) hammering end turn: the player's army must never grow without recruitment
  const T = loadGame();
  startGame(T, 9090, 'USA');
  let grew = 0, prev = T.armyOf(T.getG().player);
  for (let i = 0; i < 24; i++) {
    T.endTurn(); T.endTurn();
    const a = T.armyOf(T.getG().player);
    if (a > prev) { grew++; if (grew <= 3) console.log(`  player army grew ${prev} -> ${a} with no recruitment`); }
    prev = a;
  }
  check(grew === 0, 'player army never grows without recruitment under rapid end-turns');

  // 2) a second endTurn landing in the middle of settlement must be dropped
  const run = hook => {
    const X = loadGame();
    startGame(X, 31337, 'USA');
    const G = X.getG(), pl = G.player;
    const nb = new Set();
    for (const i of X.ownedBy(pl)) for (const j of X.P[i].nb) if (G.owner[j] !== pl) nb.add(G.owner[j]);
    X.declareWar(pl, [...nb][0]);   // two-phase turns: the first save happens mid-turn
    if (hook) {
      let fired = false;
      const ls = X.__sandbox.localStorage, orig = ls.setItem;
      ls.setItem = (k, v) => {
        if (!fired) { fired = true; X.endTurn(); }   // simulated second click landing mid-save
        return orig.call(ls, k, v);
      };
    }
    for (let i = 0; i < 8; i++) X.endTurn();
    return JSON.stringify(X.serialize());
  };
  const a = run(false), b = run(true);
  check(a === b, 're-entrant endTurn during settlement is dropped (no double settlement)',
    diffJson(a, b).slice(0, 4).join(' | '));
}

function scFog() {
  console.log('\n== fog: no army numbers outside the fog of war ==');
  const T = loadGame();
  startGame(T, 2026, 'USA');
  T.endTurn(); T.endTurn();
  const G = T.getG();
  const hidden = [];
  for (let c = 0; c < T.NC; c++) if (G.alive[c] && !T.armyKnown(c)) hidden.push(c);
  console.log(`  ${hidden.length} nations are outside the fog of war`);
  check(hidden.length > 50, 'probe has enough hidden nations to test');
  let txtBad = 0;
  for (const c of hidden) if (T.armyTxt(c) !== '?') txtBad++;
  check(txtBad === 0, 'armyTxt hides every hidden nation');
  // province panel
  let panelBad = 0;
  for (const c of hidden.slice(0, 12)) {
    const prov = T.ownedBy(c)[0];
    if (prov == null) continue;
    T.UI.sel = prov;
    T.renderPanel();
    const html = T.el('panel').innerHTML;
    const m = /<small>Army<\/small><b>([^<]*)/.exec(html);
    if (m && m[1] !== '?') { panelBad++; console.log(`  panel shows army "${m[1]}" for hidden ${T.CN[c].name}`); }
    const mf = /<small>Fleet<\/small><b>([^<]*)/.exec(html);
    if (mf && mf[1] !== '?') { panelBad++; console.log(`  panel shows fleet "${mf[1]}" for hidden ${T.CN[c].name}`); }
  }
  T.UI.sel = -1;
  check(panelBad === 0, 'province panel hides army/fleet of hidden nations');
  // diplomacy list
  T.openDiplomacy();
  const dip = T.el('m-body').innerHTML;
  let dipBad = 0;
  const order = [];
  for (const c of hidden) {
    const row = new RegExp(`<tr class="click" data-c="${c}">(.*?)</tr>`).exec(dip);
    if (!row) continue;
    const tds = [...row[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(x => x[1]);
    if (tds.length >= 4 && tds[3] !== '?') { dipBad++; console.log(`  diplomacy shows army "${tds[3]}" for hidden ${T.CN[c].name}`); }
    order.push(c);
  }
  check(dipBad === 0, 'diplomacy list hides army numbers of hidden nations');
  // within one rank group the list order must not follow hidden army sizes
  const pl = G.player, nbSet = new Set();
  for (let i = 0; i < T.NP; i++) if (G.owner[i] === pl) for (const j of T.P[i].nb) if (G.owner[j] !== pl) nbSet.add(G.owner[j]);
  const rest = order.filter(c => !T.atWar(c, pl) && !T.allied(c, pl) && !nbSet.has(c));
  let sortedByArmy = rest.length > 10;
  for (let k = 1; k < rest.length; k++) {
    if (T.armyOf(rest[k - 1]) < T.armyOf(rest[k])) { sortedByArmy = false; break; }
  }
  check(!sortedByArmy, 'diplomacy list order does not leak hidden army sizes');
  // rankings
  T.openRankings();
  const rank = T.el('m-body').innerHTML;
  let rankBad = 0;
  for (const c of hidden) {
    const nm = T.CN[c].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`<td>${nm}</td><td class="r num">(\\d+)</td><td class="r num">([^<]+)</td>`).exec(rank);
    if (m && m[2] !== '?') { rankBad++; console.log(`  rankings show army "${m[2]}" for hidden ${T.CN[c].name}`); }
  }
  check(rankBad === 0, 'rankings hide army numbers of hidden nations');
}

function scPerf(turns) {
  console.log(`\n== perf: ${turns} turns, full map ==`);
  const T = loadGame();
  startGame(T, 60606, 'USA');
  const gc = global.gc || (() => {});
  const rows = [];
  let tEnd = 0, tSer = 0;
  for (let turn = 1; turn <= turns; turn++) {
    driveActions(T, turn);
    gc();
    const t0 = performance.now();
    T.endTurn();
    const t1 = performance.now();
    for (let k = 0; k < 3; k++) JSON.stringify(T.serialize());
    const t2 = performance.now();
    gc();
    const heap = process.memoryUsage().heapUsed / 1048576;
    const saveKb = JSON.stringify(T.serialize()).length / 1024;
    tEnd += t1 - t0; tSer += (t2 - t1) / 3;
    rows.push({ turn: T.getG().turn, ms: t1 - t0, ser: (t2 - t1) / 3, heap, saveKb });
  }
  console.log('  turn | endTurn ms | serialize ms | heap MB | save KB');
  for (const r of rows.filter((_, i) => i % Math.ceil(turns / 12) === 0 || i === rows.length - 1)) {
    console.log(`  ${String(r.turn).padStart(4)} | ${r.ms.toFixed(1).padStart(10)} | ${r.ser.toFixed(1).padStart(12)} | ${r.heap.toFixed(1).padStart(7)} | ${r.saveKb.toFixed(0).padStart(7)}`);
  }
  const n = rows.length, sx = rows.reduce((a, r) => a + r.turn, 0);
  const sxx = rows.reduce((a, r) => a + r.turn * r.turn, 0);
  const slopeOf = key => {
    const sy = rows.reduce((a, r) => a + r[key], 0), sxy = rows.reduce((a, r) => a + r.turn * r[key], 0);
    return (n * sxy - sx * sy) / (n * sxx - sx * sx);
  };
  const slope = slopeOf('heap'), saveSlope = slopeOf('saveKb');
  console.log(`  avg endTurn ${(tEnd / turns).toFixed(1)} ms, avg serialize ${(tSer / turns).toFixed(1)} ms`);
  console.log(`  heap slope ${(slope * 1024).toFixed(1)} KB/turn, save-size slope ${saveSlope.toFixed(2)} KB/turn`);
  check(slope < 0.15, 'no heap growth with turns (< 150 KB/turn)', `slope ${(slope * 1024).toFixed(1)} KB/turn`);
  check(saveSlope < 1, 'save size does not grow with turns', `slope ${saveSlope.toFixed(2)} KB/turn`);
  check(tEnd / turns < 500, 'single turn settles in well under 500 ms');
}

// ---------------------------------------------------------------- main
const which = process.argv[2] || 'all';
const perfTurns = +process.argv[3] || 30;
if (which === 'all' || which === 'roundtrip') scRoundtrip();
if (which === 'all' || which === 'determinism') scDeterminism();
if (which === 'all' || which === 'march') scMarch();
if (which === 'all' || which === 'doubleturn') scDoubleTurn();
if (which === 'all' || which === 'fog') scFog();
if (which === 'all' || which === 'perf') scPerf(perfTurns);
console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
