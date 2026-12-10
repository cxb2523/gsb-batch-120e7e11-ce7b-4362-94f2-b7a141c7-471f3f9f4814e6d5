// ============================================================
//  One true glaze — the parts the first shelf benches could not
//  reach: the profile texture uploads on retrieve, and a REAL
//  in-flight exact inflate from an earlier piece can never write the
//  shared field after the player switches.
//
//  Run:  node src/dev/shelfrace.mjs
// ============================================================

globalThis.requestAnimationFrame = globalThis.requestAnimationFrame
  ?? ((cb) => setTimeout(() => cb(performance.now()), 16));

import { game, step } from './realgame.mjs';
import { GLAZE_BY_ID, fire as fireGlaze, defaultSchedule } from '../sim/glaze.js';
import { Clay, NS } from '../sim/clay.js';
import { dressPot, serializeFireResult, hydrateFireResult } from '../game/piece.js';

let bad = 0;
const NL = String.fromCharCode(10);
const ok = (c, m) => { console.log(`   ${c ? 'ok  ' : 'FAIL'}  ${m}`); if (!c) bad++; };
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));

console.log(NL + '  SHELF RACE: PROFILE UPLOAD + ASYNC WRITE-BACK GUARD' + NL);

// ---- two distinct shapes ------------------------------------------------
game.startThrow(); step(120);
game.startTrim?.(); step(10);
game.startGlaze?.(); step(10);
const f = game.field;

const shapeA = (t) => 0.30 + 0.70 * Math.pow(t, 0.62);           // wide bowl
const shapeB = (t) => 0.46 + 0.54 * Math.exp(-(((t - 0.32) ** 2) / 0.10)) - 0.22 * Math.pow(t, 2.4); // tall vase

const clayA = new Clay({ mass: 900, seed: 1, wobble: 0.2 });
clayA.sculpt(shapeA, 11, 19, 0.4, 0.8);
const clayB = new Clay({ mass: 1800, seed: 2, wobble: 0.2 });
clayB.sculpt(shapeB, 34, 17, 0.42, 0.8);

function paint(channel, glazeId, recipe) {
  f.data.fill(0);
  game.slots = [null, null, null];
  game.slots[channel] = GLAZE_BY_ID[glazeId];
  f.slotIds = [null, null, null];
  f.slotIds[channel] = glazeId;
  recipe();
  f.wipeFoot(0.75);
  f.upload();
}

// Build a real kiln verdict from the painted field's own stats, so the
// stored archive has the full slot shape applyFireResult expects.
function verdictFor(channel, glazeId, schedule, coe) {
  const st = f.stats();
  const glaze = GLAZE_BY_ID[glazeId];
  const layers = [{
    glaze,
    coverage: st.coverage[channel] > 0.012 ? st.coverage[channel] : 0.8,
    meanThick: st.meanThick[channel] > 0.004 ? st.meanThick[channel] : 0.12,
  }];
  return serializeFireResult(fireGlaze(layers, { ...defaultSchedule(), ...schedule }, { meanWall: 0.4, coe }));
}

// Piece A: celadon in channel 0, bowl shape, stored verdict + exact field
paint(0, 'celadon', () => {
  f.dip(0.8, 0, 0.12);
  for (let k = 0; k < 18; k++) f.brush(0.4, 0.5, 0.08, 0, 0.014);
});
const exactA = await f.snapshotExact();
const verdictA = verdictFor(0, 'celadon', { peak: 1272 }, 6.4);
const entryA = {
  name: 'A', form: 'bowl', grade: 'B', gradeName: 'b', total: 72, title: 'Bowl A',
  day: 1, body: 'ashstone', slotIds: ['celadon', null, null], glazes: ['celadon'],
  clay: clayA.snapshot(), field: f.snapshot(), fieldExact: exactA, fireResult: verdictA,
  fire: { peak: 1272, reduction: 0, cooling: 'normal', soak: 0.6, holdHrs: 0, holdT: 1080 },
};

// Piece B: tenmoku in channel 2 (sparse, empty channels 0/1), vase shape
paint(2, 'tenmoku', () => {
  f.dip(0.7, 2, 0.15);
  for (let k = 0; k < 22; k++) f.brush(0.6, 0.45, 0.07, 2, 0.013);
});
const exactB = await f.snapshotExact();
const verdictB = verdictFor(2, 'tenmoku', { peak: 1266 }, 6.0);
const entryB = {
  name: 'B', form: 'vase', grade: 'A', gradeName: 'a', total: 88, title: 'Vase B',
  day: 2, body: 'blackhill', slotIds: [null, null, 'tenmoku'], glazes: ['tenmoku'],
  clay: clayB.snapshot(), field: f.snapshot(), fieldExact: exactB, fireResult: verdictB,
  fire: { peak: 1266, reduction: 0, cooling: 'normal', soak: 0.6, holdHrs: 0, holdT: 1080 },
};

/* ---- 1. dressPot uploads the NEW profile into the GPU texture ---- */
game._viewing = entryB;
const dB = dressPot(game, entryB);
let profileErr = 0;
for (let k = 3; k < 3 + NS; k++) profileErr = Math.max(profileErr, Math.abs(game.pb.data[k * 4] - game.pb.pr[k]));
ok(profileErr < 1e-6, `the profile texture carries the retrieved piece's meridian (max r error ${profileErr.toExponential(1)})`);
const kMid = 3 + Math.floor(NS / 2);
ok(Math.abs(game.pb.pr[kMid] - clayB.ro[Math.floor(NS / 2)]) < 1e-3,
  `the rebuilt meridian is the vase's, not the bowl's (r ${game.pb.pr[kMid].toFixed(2)} vs ${clayB.ro[Math.floor(NS / 2)].toFixed(2)})`);
await dB.ready;

/* ---- 2. real async race: A starts inflating, B takes over ------ */
game._viewing = entryA;
const dA = dressPot(game, entryA);                 // A's exact decode is now in flight
// Immediately click B, exactly as a fast double-click would
game._viewing = entryB;
const dB2 = dressPot(game, entryB);
await Promise.all([dA.ready, dB2.ready]);
await tick(80);                                     // let any late continuation settle

ok(game._viewing === entryB, 'the final view is the last piece clicked (B)');

// The shared field must be exactly B's decoded exact field — A's inflate
// decoded into a private buffer and was rejected by the token guard.
const expectB = await game.field.decodeExact(entryB.fieldExact);
let fieldMismatch = 0;
for (let i = 0; i < game.field.data.length; i++) {
  if (Math.abs(game.field.data[i] - expectB[i]) > 1e-7) fieldMismatch++;
}
ok(fieldMismatch === 0, `the shared field holds B's exact snapshot after the race (${fieldMismatch} mismatched floats)`);

// The material must carry B's stored verdict in B's channel (2), and
// never A's celadon verdict in channel 0.
const U = game.mat.userData.u;
ok(Math.abs(U.uSlotQ.value[2].y - verdictB.slots[0].craze) < 1e-12,
  `B's craze verdict is on slot channel 2 (${U.uSlotQ.value[2].y.toFixed(3)})`);
ok(U.uSlotP.value[2].w > 0.7, `B's melt is applied on channel 2 (${U.uSlotP.value[2].w.toFixed(2)})`);
ok(U.uSlotQ.value[0].y === 0 && U.uSlotP.value[0].w === 0, 'A\'s channel-0 verdict never leaked onto the current material');

/* ---- 3. reverse race and repeated alternating storm --------------- */
for (let round = 0; round < 12; round++) {
  const first = round % 2 ? entryA : entryB;
  const last = round % 2 ? entryB : entryA;
  game._viewing = first;
  const d1 = dressPot(game, first);
  game._viewing = last;
  const d2 = dressPot(game, last);
  await Promise.all([d1.ready, d2.ready]);
}
// One deterministic final pair ending on A
game._viewing = entryB; dressPot(game, entryB);
game._viewing = entryA;
const dFinal = dressPot(game, entryA);
await dFinal.ready;
await tick(50);
ok(game._viewing === entryA, 'after 12 alternating races the explicit final click (A) wins');
const expectA = await game.field.decodeExact(entryA.fieldExact);
let aMismatch = 0;
for (let i = 0; i < game.field.data.length; i++) {
  if (Math.abs(game.field.data[i] - expectA[i]) > 1e-7) aMismatch++;
}
ok(aMismatch === 0, `the field is A's after the final switch (${aMismatch} mismatched floats)`);
ok(Math.abs(U.uSlotQ.value[0].y - verdictA.slots[0].craze) < 1e-12,
  `A's craze verdict is back on channel 0 (${U.uSlotQ.value[0].y.toFixed(3)})`);

/* ---- 4. legacy coarse archive through the real save layer --------- */
{
  // Old save shape: save v3 wrapper, gallery entry with only the 64x48
  // thumbnail and the compacted display list, no verdict, no slot map.
  f.data.fill(0);
  game.slots = [GLAZE_BY_ID.ash, GLAZE_BY_ID.celadon, null];
  f.dip(0.82, 0, 0.12);
  for (let k = 0; k < 24; k++) f.brush(0.35, 0.5, 0.08, 1, 0.014);
  f.wipeFoot(0.75);
  const legacyField = f.snapshot(); // 64x48 {w,h,d}
  const legacy = {
    name: 'old', form: 'jar', grade: 'B', gradeName: 'b', total: 71, title: 'Old work',
    day: 2, body: 'ashstone', glazes: ['ash', 'celadon'], clay: clayA.snapshot(),
    field: legacyField, fire: { peak: 1284, reduction: 0, cooling: 'normal', soak: 0.6, holdHrs: 0, holdT: 1080 },
  };
  const SaveIO = await import('../game/save.js');
  const s = SaveIO.blankSave();
  s.gallery.push(legacy);
  SaveIO.save(s);
  const loaded = SaveIO.load();
  const loadedLegacy = loaded.gallery[0];
  ok(!loadedLegacy.fireResult && !loadedLegacy.slotIds && !!loadedLegacy.field.d,
    'the legacy archive round-trips with only coarse field data');

  game._viewing = loadedLegacy;
  const r = dressPot(game, loadedLegacy);
  await r.ready;
  const melts = [0, 1, 2].map((i) => U.uSlotP.value[i].w);
  ok(melts[0] > 0.3 && melts[1] > 0.3 && melts[2] === 0,
    `the compacted legacy list maps onto the painted channels and fires (melts ${melts.map((m) => m.toFixed(2)).join(',')})`);
  // Not the bare-clay default: slot colours must be the glaze recipes'
  // fired colours, not the neutral grey applyFireResult uses for empty slots.
  const c0 = U.uSlotColA.value[0];
  ok(c0.r > 0.2 || c0.g > 0.2 || c0.b > 0.2, 'legacy glaze colours are loaded, not the default grey');
  ok(r.fireResult && r.fireResult.slots.length === 2, 'the legacy piece gets a best-effort re-fired verdict');
}

console.log(NL + (bad ? `  ${bad} FAILED` : '  the race is closed and the profile follows the piece') + NL);
process.exit(bad ? 1 : 0);
