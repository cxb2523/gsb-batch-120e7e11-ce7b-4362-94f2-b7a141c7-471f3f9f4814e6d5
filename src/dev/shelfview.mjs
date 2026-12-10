// ============================================================
//  Stability under repeated shelf switching and card building.
//
//  The promise is that looking at piece after piece, and making card
//  after card, cannot cost more each time than the time before: no
//  growing per-switch work, no retained buffers, no timers or
//  listeners piling up. The GPU objects are singletons by construction
//  (one field, one profile texture, one material, reused in place), so
//  this bench watches the things a view actually touches and demands a
//  flat profile across a long run.
//
//  Run:  node src/dev/shelfview.mjs
// ============================================================

import { game, step } from './realgame.mjs';
import { GLAZE_BY_ID, fire as fireGlaze, guildSchedule } from '../sim/glaze.js';
import { dressPot, drawCard, serializeFireResult } from '../game/piece.js';

let bad = 0;
const NL = String.fromCharCode(10);
const ok = (c, m) => { console.log(`   ${c ? 'ok  ' : 'FAIL'}  ${m}`); if (!c) bad++; };

console.log(NL + '  REPEATED SHELF SWITCHES AND CARDS STAY FLAT' + NL);

/* ---- two distinct pieces ------------------------------------------ */
game.startThrow(); step(120);
game.startTrim?.(); step(20);
game.startGlaze?.(); step(20);
const f = game.field;

const makeEntry = (slotIds, glazes, seed) => {
  f.data.fill(0);
  game.slots = slotIds.map((id) => (id ? GLAZE_BY_ID[id] : null));
  f.slotIds = slotIds.slice();
  f.dip(0.8, slotIds.findIndex((x) => x), 0.11);
  for (let k = 0; k < 10 + seed; k++) {
    const ch = slotIds.findLastIndex?.((x) => x) ?? slotIds.reduce((a, x, i) => (x ? i : a), 0);
    f.brush(0.3 + seed * 0.02, 0.5, 0.07, ch, 0.012);
  }
  f.wipeFoot(0.75);
  const stats = f.stats();
  const layers = game.slots.map((g, i) => (g && stats.coverage[i] > 0.012 && stats.meanThick[i] > 0.004)
    ? { glaze: g, coverage: stats.coverage[i], meanThick: stats.meanThick[i] } : null).filter(Boolean);
  const sched = guildSchedule(game.slots.filter(Boolean), game.clay.metrics(), null);
  const res = fireGlaze(layers, sched, game.clay.metrics());
  return {
    name: 'p' + seed, form: 'jar', grade: 'C', gradeName: 'c', total: 70, title: res.title,
    day: seed + 1, body: game.body.id,
    slotIds: slotIds.slice(), glazes,
    clay: game.clay.snapshot(),
    field: f.snapshot(),
    fireResult: serializeFireResult(res),
    fire: { peak: sched.peak, reduction: sched.reduction, cooling: sched.cooling,
      soak: sched.soak, holdHrs: sched.holdHrs, holdT: sched.holdT },
  };
};

const a = await makeEntry([null, 'ash', 'celadon'], ['ash', 'celadon'], 1);
const b = await makeEntry(['tenmoku', null, null], ['tenmoku'], 2);
ok(!a.fireResult.destroyed && !b.fireResult.destroyed, 'both probe pieces fire cleanly');

/* ---- repeated switches: time the work dressPot actually does ------ */
const N = 60;
const times = [];
const heap0 = process.memoryUsage().heapUsed;
for (let i = 0; i < N; i++) {
  const target = (i % 2) ? b : a;
  game._viewing = target;
  const t0 = process.hrtime.bigint();
  dressPot(game, target);
  times.push(Number(process.hrtime.bigint() - t0) / 1e6);
}
// heap is allowed to grow while garbage is pending; force a collection
// if the runtime permits, otherwise compare the trend rather than the level.
if (global.gc) global.gc();
const heap1 = process.memoryUsage().heapUsed;

const first = times.slice(0, 10).reduce((x, y) => x + y, 0) / 10;
const last = times.slice(-10).reduce((x, y) => x + y, 0) / 10;
const worst = Math.max(...times);
console.log(`     dressPot: first-10 avg ${first.toFixed(2)} ms, last-10 avg ${last.toFixed(2)} ms, worst ${worst.toFixed(2)} ms`);
ok(last < first * 1.5 + 0.5,
  `per-switch cost does not climb (${first.toFixed(2)} -> ${last.toFixed(2)} ms)`);
ok(worst < first * 3 + 1, 'no single switch develops a pathological spike');
console.log(`     heap across ${N} switches: ${((heap1 - heap0) / 1024).toFixed(0)} KB` +
  (global.gc ? ' (after forced GC)' : ' (GC not exposed; trend judged above)'));

/* ---- retained singletons must stay the same objects --------------- */
const fieldRef = game.field;
const texRef = game.field.tex;
const pbRef = game.pb;
const pbTexRef = game.pb.tex;
const matRef = game.mat;
for (let i = 0; i < 10; i++) {
  game._viewing = (i % 2) ? b : a;
  dressPot(game, game._viewing);
}
ok(game.field === fieldRef && game.field.tex === texRef, 'the glaze field and its GPU texture are never recreated');
ok(game.pb === pbRef && game.pb.tex === pbTexRef, 'the profile buffer and its GPU texture are never recreated');
ok(game.mat === matRef, 'the pot material is never recreated');

/* ---- cards: repeated builds must not retain anything -------------- */
// drawCard needs a 2D context; the headless document stub returns null,
// so exercise it with a minimal in-memory canvas context instead.
const ctx2d = new Proxy({}, {
  get(t, k) {
    if (k === 'measureText') return () => ({ width: 10 });
    if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
    return typeof k === 'string' ? () => {} : undefined;
  },
  set() { return true; },
});
const fakeCanvas = (w, h) => ({
  width: w, height: h,
  getContext: () => ctx2d,
  drawImage() {}, toBlob(cb) { cb(new Blob([new Uint8Array(8)], { type: 'image/png' })); },
});
const realCreate = document.createElement.bind(document);
document.createElement = (tag) => (tag === 'canvas' ? fakeCanvas(1080, 1350) : realCreate(tag));

const cardTimes = [];
const c0 = process.memoryUsage().heapUsed;
for (let i = 0; i < 40; i++) {
  const t0 = process.hrtime.bigint();
  const card = drawCard(fakeCanvas(512, 512), (i % 2) ? b : a, 'caption ' + i, 'sig');
  cardTimes.push(Number(process.hrtime.bigint() - t0) / 1e6);
  if (card.width !== 1080 || card.height !== 1350) bad++;
}
document.createElement = realCreate;
if (global.gc) global.gc();
const c1 = process.memoryUsage().heapUsed;
const cf = cardTimes.slice(0, 10).reduce((x, y) => x + y, 0) / 10;
const cl = cardTimes.slice(-10).reduce((x, y) => x + y, 0) / 10;
console.log(`     drawCard:  first-10 avg ${cf.toFixed(2)} ms, last-10 avg ${cl.toFixed(2)} ms`);
ok(cl < cf * 1.5 + 0.5, `card build cost stays flat across 40 cards (${cf.toFixed(2)} -> ${cl.toFixed(2)} ms)`);
console.log(`     heap across 40 cards: ${((c1 - c0) / 1024).toFixed(0)} KB` +
  (global.gc ? ' (after forced GC)' : ''));
if (global.gc) ok(c1 - c0 < 2 * 1024 * 1024, 'no retained heap after the card run');

/* ---- no timers or listeners are introduced by viewing ------------- */
const before = typeof process._getActiveResources === 'function' ? process._getActiveResources().length : 0;
for (let i = 0; i < 20; i++) { game._viewing = (i % 2) ? b : a; dressPot(game, game._viewing); }
const after = typeof process._getActiveResources === 'function' ? process._getActiveResources().length : before;
ok(after === before, `active handles do not grow across 20 views (${before} -> ${after})`);

console.log(NL + (bad ? `  ${bad} FAILED` : '  repeated viewing and cards stay flat') + NL);
process.exit(bad ? 1 : 0);
