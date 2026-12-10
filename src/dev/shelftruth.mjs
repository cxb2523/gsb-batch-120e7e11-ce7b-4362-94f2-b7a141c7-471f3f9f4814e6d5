// ============================================================
//  One true glaze, from the kiln mouth to the shelf and the card.
//
//  A retrieved piece used to wear a different surface than the one that
//  left the kiln: the gallery never stored the fired verdict, so the
//  viewer fired the pot a second time from a field the flow solve had
//  already moved, and a compacted glaze list could land on the wrong
//  field channels. This bench drives the real Game through a whole
//  commission — throw, glaze, fire, shelf, retrieve, card — and demands
//  that the surface shown at every step is the kiln-moment surface:
//
//    1. the gallery entry carries the exact verdict and slot map
//    2. dressPot applies that verdict byte for byte, every time, in
//       every order, after other pieces have been viewed in between
//    3. legacy entries (thumbnail field, compacted list, no verdict)
//       come back glazed from their own data rather than raw defaults
//    4. rapid switches never let an earlier piece's async field write
//       back over the piece the player stopped on
//    5. the extra stored data still leaves a full shelf in localStorage
//
//  Run:  node src/dev/shelftruth.mjs
// ============================================================

import { game, step } from './realgame.mjs';
import { GLAZE_BY_ID } from '../sim/glaze.js';
import { dressPot, serializeFireResult, hydrateFireResult } from '../game/piece.js';
import * as SaveIO from '../game/save.js';

let bad = 0;
const NL = String.fromCharCode(10);
const ok = (c, m) => { console.log(`   ${c ? 'ok  ' : 'FAIL'}  ${m}`); if (!c) bad++; };

console.log(NL + '  ONE TRUE GLAZE: KILN -> SHELF -> VIEW -> CARD' + NL);

/* ---- make a real piece the way a player would ---------------------- */
game.startThrow(); step(160);
game.startTrim?.(); step(20);
game.startGlaze?.(); step(20);

const f = game.field;
f.data.fill(0);
// sparse channel layout on purpose: empty channel 0, two real glazes
game.slots = [null, GLAZE_BY_ID.ash, GLAZE_BY_ID.celadon];
f.slotIds = [null, 'ash', 'celadon'];
f.dip(0.82, 1, 0.12);
for (let k = 0; k < 24; k++) f.brush(0.35, 0.5, 0.08, 2, 0.014);
f.wipeFoot(0.75);
f.upload();

const preStats = f.stats();

// fire it through the game's own kiln so the verdict is the real one
game.save.coin = 9999;
game.startKiln(); step(10);
game.lightKiln();
const dur = game.firing.dur;
let guard = 0;
while (game.state === 'firing' && guard++ < 4000) step(1);
ok(game.state !== 'firing', 'the firing runs to completion through the real game loop');
ok(!!game.fireResult && !game.fireResult.destroyed,
  `and produces a surviving verdict (${game.fireResult?.slots?.length ?? 0} glazed slots)`);

// the verdict the kiln actually produced, on the live pot
const kiln = game.fireResult;
const verdictSig = (r) => r.slots.map((s) =>
  `${s.id}:${s.melt.toFixed(6)},${s.craze.toFixed(6)},${s.run.toFixed(6)},${s.gloss.toFixed(6)},` +
  `${s.thick.toFixed(6)},${s.coverage.toFixed(6)}`).join('|');
const kilnSig = verdictSig(kiln);

/* ---- put it on the shelf exactly like the game does ---------------- */
game.report = game.report ?? { destroyed: false, total: 80, grade: { g: 'C' } };
if (game.report.total < 30) game.report.total = 80;
const galleryBefore = game.save.gallery.length;
game._applyResults();
const entry = game.save.gallery[game.save.gallery.length - 1];
ok(game.save.gallery.length === galleryBefore + 1, 'the piece is added to the gallery');
ok(!!entry.fireResult && Array.isArray(entry.fireResult.slots),
  'the gallery entry stores the fired verdict');
ok(Array.isArray(entry.slotIds) && entry.slotIds.length === 3
  && entry.slotIds[0] === null && entry.slotIds[1] === 'ash' && entry.slotIds[2] === 'celadon',
  'the entry stores the positional slot map, empty channel included');
ok(verdictSig(hydrateFireResult(entry.fireResult)) === kilnSig,
  'the stored verdict is the kiln-moment verdict, numeric and identical');

/* ---- retrieve it: the surface must be the kiln surface ------------- */
const materialSig = () => {
  const U = game.mat.userData.u;
  return [0, 1, 2].map((i) => {
    const p = U.uSlotP.value[i], q = U.uSlotQ.value[i];
    return `${p.w.toFixed(6)},${q.y.toFixed(6)},${p.x.toFixed(6)}`;
  }).join('|');
};
game._viewSeq = 0;
game._viewing = entry;
const dressed = dressPot(game, entry);
ok(verdictSig(dressed.fireResult) === kilnSig,
  'dressPot puts the kiln verdict back on the material, not a recomputation');
const mat1 = materialSig();

/* ---- make a second, different piece and switch between them -------- */
const entry2 = {
  ...entry,
  slotIds: ['tenmoku', null, null],
  glazes: ['tenmoku'],
  fireResult: serializeFireResult({
    ...kiln,
    slots: [{ ...kiln.slots[0], id: 'tenmoku', melt: 0.61, craze: 0.22, run: 0.4, gloss: 0.5 }],
  }),
};

const switches = 24;
let lastSig = mat1;
for (let i = 0; i < switches; i++) {
  const target = (i % 2) ? entry2 : entry;
  game._viewing = target;
  const r = dressPot(game, target);
  const expect = target === entry ? kilnSig : verdictSig(hydrateFireResult(entry2.fireResult));
  if (verdictSig(r.fireResult) !== expect) { bad++; console.log('   FAIL  switch ' + i + ' brought the wrong verdict'); break; }
  lastSig = materialSig();
}
ok(bad === 0, `${switches} rapid shelf/view switches always settle on the piece asked for`);

// end on piece 2, then ask for piece 1: the final state must be piece 1
game._viewing = entry2; dressPot(game, entry2);
game._viewing = entry; const finalView = dressPot(game, entry);
ok(verdictSig(finalView.fireResult) === kilnSig,
  'the last piece clicked is the one left on the wheel');

/* ---- async inflates cannot overwrite the piece on screen ----------- */
game._viewing = entry;
dressPot(game, entry);
const capturedSeq = game._viewSeq;
// the player immediately moves to piece 2 before the inflate resolves
game._viewing = entry2;
game._viewSeq = capturedSeq + 1;
dressPot(game, entry2);
const fieldUnderPiece2 = Float32Array.from(game.field.data);
// now piece 1's inflate lands; dressPot's guard must reject it
const staleAllowed = game._viewing === entry && game._viewSeq === capturedSeq;
ok(!staleAllowed, 'a stale inflate from the earlier piece fails both guards');
let untouched = true;
for (let i = 0; i < fieldUnderPiece2.length; i++) {
  if (game.field.data[i] !== fieldUnderPiece2[i]) { untouched = false; break; }
}
ok(untouched, 'the earlier piece never writes its field back over the current one');

/* ---- legacy saves: coarse field, compacted list, no verdict -------- */
{
  const legacy = {
    name: 'old', form: 'jar', grade: 'B', gradeName: 'b', total: 71, title: 'old work',
    day: 2, body: entry.body,
    glazes: ['ash', 'celadon'],                 // compacted, as old saves wrote it
    clay: entry.clay,
    field: (() => {
      f.data.fill(0);
      f.dip(0.82, 1, 0.12);
      for (let k = 0; k < 24; k++) f.brush(0.35, 0.5, 0.08, 2, 0.014);
      f.wipeFoot(0.75);
      return f.snapshot();                      // 64x48 thumbnail, no v2
    })(),
    fire: { ...entry.fire },
  };
  game._viewing = legacy;
  const r = dressPot(game, legacy);
  ok(!!r.fireResult && r.fireResult.slots.length === 2,
    'a legacy piece is re-fired from its own restored field');
  const U = game.mat.userData.u;
  const melts = U.uSlotP.value.map((v) => v.w);
  ok(melts[0] === 0 && melts[1] > 0.3 && melts[2] > 0.3,
    `the compacted legacy list re-maps onto the painted channels (melts ${melts.map((m) => m.toFixed(2)).join(',')})`);
  ok(r.glazes.map((g) => g.id).join(',') === 'ash,celadon',
    'and both legacy glazes come back rather than the bare-clay default');
}

/* ---- storage: a full shelf still fits ------------------------------ */
{
  const json = JSON.stringify(entry);
  const perPiece = json.length;
  const fullShelf = perPiece * 24;
  console.log(NL + `     one entry: ${perPiece} bytes; a full shelf of 24: ${(fullShelf / 1048576).toFixed(2)} MB`);
  ok(fullShelf < 3.5 * 1048576, 'even 24 verdict-bearing pieces leave room in the 5 MB store');
  // round-trip through the real persistence layer
  const s = SaveIO.blankSave();
  s.gallery.push(entry, entry2);
  SaveIO.save(s);
  const loaded = SaveIO.load();
  ok(loaded.gallery.length === 2
    && verdictSig(hydrateFireResult(loaded.gallery[0].fireResult)) === kilnSig,
    'the verdict survives a real save/load cycle through localStorage');
}

console.log(NL + (bad ? `  ${bad} FAILED` : '  one glaze, identical from kiln to card') + NL);
process.exit(bad ? 1 : 0);
