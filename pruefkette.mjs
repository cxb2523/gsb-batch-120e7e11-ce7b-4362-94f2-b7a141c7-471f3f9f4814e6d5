// Mehr-Runden-Pruefkette: bauen -> fahren -> sprengen/loesen -> wasser -> neu laden
// Misst pro Runde: teile, koerper, kollider, auftriebs-stuetzpunkte, schritt-dauer, speicher.
// Aufruf: node --expose-gc pruefkette.mjs
import RAPIER from "./lib/rapier.mjs";
import * as BAU from "./bau.js";
import * as PH from "./physik.js";

await RAPIER.init();

const DT = PH.PHYSIK_TAKT;
const WASSER_Y = -0.5;
const RUNDEN = 10;
const fehler = [];
let okZaehler = 0;

function ok(bedingung, name, detail = "") {
  if (bedingung) { okZaehler++; console.log(`  OK   ${name}${detail ? " — " + detail : ""}`); }
  else { fehler.push(name); console.log(`  FEHLT ${name}${detail ? " — " + detail : ""}`); }
}

// ---------- bauplan: mehrkoerper-fahrzeug mit raedern, tank, munition, schwimmkoerpern ----------
function stammPlan() {
  const parts = [];
  const add = (t, x, y, z, o = 0, k = {}) =>
    parts.push({ t, x, y, z, o, c: "#e5484d", k: { ...BAU.standardEinstellungen(t, { parts }), ...k } });
  const links = BAU.orientFromUp([-1, 0, 0]), rechts = BAU.orientFromUp([1, 0, 0]);
  const hinten = BAU.orientFromUp([0, 0, 1]);

  for (let z = -3; z <= 2; z++) for (let x = -1; x <= 0; x++) add("block", x, 0, z);
  for (let z = -2; z <= 1; z++) { add("block", -2, 0, z); add("block", 1, 0, z); } // schwimmkoerper
  add("sitz", -1, 1, 0);
  add("motor", 0, 1, 0);
  add("tank", -1, 1, -1, 0, { kapazitaet: 60 });
  add("munition", 0, 1, -1, 0, { kaliber: 75, geschoss: "he" });
  add("block", -1, 1, 1); add("block", 0, 1, 1);
  add("block", -1, 1, 2); add("block", 0, 1, 2);
  add("block", -1, 1, -2); add("block", 0, 1, -2);
  add("rad_lenk", -3, 0, -2, links, { winkel: 30 });
  add("rad_lenk", 2, 0, -2, rechts, { winkel: 30 });
  add("rad_fest", -3, 0, 1, links);
  add("rad_fest", 2, 0, 1, rechts);
  // anhaenger ueber sollbruchstelle -> zweiter starrer koerper
  add("bruch", 0, 0, 3, hinten, { taste: "1" });
  for (let z = 4; z <= 6; z++) add("block", 0, 0, z);
  add("rad_fest", -1, 0, 5, links, { antrieb: false });
  add("rad_fest", 1, 0, 5, rechts, { antrieb: false });
  return BAU.bereinige({ v: 1, parts });
}

// einfacher rumpf nur mit tank (fuer fuellstand-sprengstufen)
function tankPlan() {
  const parts = [];
  const add = (t, x, y, z, o = 0, k = {}) =>
    parts.push({ t, x, y, z, o, c: "#e5484d", k: { ...BAU.standardEinstellungen(t, { parts }), ...k } });
  for (let z = -2; z <= 2; z++) for (let x = -1; x <= 0; x++) add("block", x, 0, z);
  add("sitz", -1, 1, 0);
  add("tank", 0, 1, 0, 0, { kapazitaet: 60 });
  add("block", -1, 1, -1); add("block", 0, 1, -1);
  add("block", -1, 1, 1); add("block", 0, 1, 1);
  return BAU.bereinige({ v: 1, parts });
}

const SPEICHER = JSON.stringify(stammPlan());       // "bau-save": wird jede runde neu geladen
const ladePlan = () => BAU.bereinige(JSON.parse(SPEICHER));

// ---------- welt ----------
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0).setFriction(1));
const BASIS_KOLLIDER = world.colliders.len();

function teilPos(veh, n) {
  const b = veh.bodies[veh.ana.bodyOf[n]];
  const t = b.rb.translation(), r = b.rb.rotation();
  const l = BAU.zellMitte(veh.plan.parts[n]);
  const w = PH.quatRot(r, [l[0] - b.ursprung[0], l[1] - b.ursprung[1], l[2] - b.ursprung[2]]);
  return [t.x + w[0], t.y + w[1], t.z + w[2]];
}

function stuetzStatistik(veh) {
  let teile = 0, luft = 0, ohne = 0;
  for (const b of veh.bodies) {
    if (!b.teile) { ohne++; continue; }
    teile += b.teile.length;
    luft += b.luft.length;
  }
  return { teile, luft, ohne };
}

function schrittfolge(veh, n, eingabe, wasser = false) {
  let zeit = 0;
  const t0 = performance.now();
  for (let s = 0; s < n; s++) {
    zeit += DT;
    PH.schritt(world, veh, eingabe, DT);
    PH.heliumKraefte(veh, DT);
    if (wasser) PH.wasserKraefte(veh, WASSER_Y, DT, zeit);
    PH.bewegeGeschosse(world, DT, [veh]);
    world.step();
    PH.einschlaege.splice(0);
    PH.muendungen.splice(0);
  }
  return (performance.now() - t0) / n;
}

const GAS = { tasten: new Set(), gas: 1, lenk: 0.25 };
const LEER = { tasten: new Set(), gas: 0, lenk: 0 };

function spawn() {
  const plan = ladePlan();
  const lift = BAU.bodenAbstand(plan, BAU.RAD_TIEFE) + 0.03;
  return PH.erzeugeFahrzeug(RAPIER, world, plan, { basis: [0, lift, 0], kampf: true, spielerId: 7 });
}

function sitzPose(veh) {
  const rb = PH.sitzKoerper(veh).rb;
  const t = rb.translation(), r = rb.rotation();
  return [t.x, t.y, t.z, r.x, r.y, r.z, r.w];
}

// ---------- referenz-fahrt (sauber, ohne kampf) ----------
console.log("== referenz: saubere fahrt auf frischer welt ==");
let refPose;
{
  const veh = spawn();
  schrittfolge(veh, 400, GAS);
  refPose = sitzPose(veh);
  PH.entferneFahrzeug(world, veh);
  global.gc();
}

// ---------- haupt-runden ----------
console.log("== kette: fahren -> sprengen -> loesen -> wasser -> entfernen ==");
const zeilen = [];
let ersteHeap = 0, letzteHeap = 0;

for (let runde = 1; runde <= RUNDEN; runde++) {
  const plan = ladePlan();
  const teileGesamt = plan.parts.length;
  const veh = spawn();
  const sitzBody = veh.ana.sitzBody;
  const masseVorher = veh.bodies[sitzBody].rb.mass();

  const msFahrt = schrittfolge(veh, 240, GAS);

  // kampf: tank (und per kette munition) sprengen, sollbruchstelle trennen
  const tankIdx = plan.parts.findIndex(p => p.t === "tank");
  PH.schadenAn(veh, teilPos(veh, tankIdx), 2, tankIdx, 150);
  const bruchG = veh.gelenke.find(g => g.art === "bruch" && g.aktiv);
  if (bruchG) PH.trenne(world, veh, bruchG);
  const msKampf = schrittfolge(veh, 120, LEER);

  // konsistenz nach dem loesen
  const st = stuetzStatistik(veh);
  let teileOk = st.ohne === 0;
  for (const b of veh.bodies) if (b.teile && b.teile.length !== Math.ceil(b.parts.length / b.teileGewicht)) teileOk = false;
  if (runde === 1) {
    ok(teileOk, "stuetzpunkte je koerper == aktuelle teilezahl");
    ok(world.colliders.len() === 1 + teileGesamt, "kollider == boden + teilezahl",
      `${world.colliders.len()} vs ${1 + teileGesamt}`);
    // massenabnahme am sitz-koerper entspricht den abgeloesten teilen
    let erwartet = 0;
    for (const g of veh.neuGetrennt) if (g.von === sitzBody) erwartet += BAU.teilMasse(plan.parts[g.teil]);
    const abnahme = masseVorher - veh.bodies[sitzBody].rb.mass();
    ok(Math.abs(abnahme - erwartet) < 0.5, "abgeloeste teile tragen nicht mehr zur masse bei",
      `abnahme ${abnahme.toFixed(1)} kg, erwartet ${erwartet.toFixed(1)} kg`);
    // tank leer und keine doppelte zuendung
    const reihe = veh.sprengReihe.length;
    PH.schadenAn(veh, teilPos(veh, tankIdx), 12, tankIdx, 150);
    ok(veh.sprengReihe.length === reihe, "zerstoerter tank explodiert kein zweites mal");
    ok((veh.tank.menge.get(tankIdx) ?? 0) === 0, "tank restlos verbraucht nach explosion");
  }

  // wasser: fahrzeug versetzen (ueber den rand der landplattform) und eintauchen
  for (const b of veh.bodies) {
    const t = b.rb.translation();
    b.rb.setTranslation({ x: t.x + 500, y: t.y + 4, z: t.z }, true);
    b.rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
  const msWasser = schrittfolge(veh, 400, LEER, true);

  const pose = sitzPose(veh);
  const endSt = stuetzStatistik(veh);
  const kollider = world.colliders.len();
  const ms = (msFahrt * 240 + msKampf * 120 + msWasser * 400) / 760;

  if (runde === 1) {
    ok(pose.every(Number.isFinite), "keine NaN-position nach wasser");
    ok(Math.abs(pose[1] - WASSER_Y) < 4, "fahrzeug treibt stabil (kein wegfliegen/versinken)",
      `y=${pose[1].toFixed(2)} bei wasser ${WASSER_Y}`);
  }

  PH.entferneFahrzeug(world, veh);
  PH.einschlaege.splice(0);
  PH.muendungen.splice(0);
  global.gc();
  const heap = process.memoryUsage().heapUsed / 1048576;
  const rss = process.memoryUsage().rss / 1048576;
  if (runde === 1) ersteHeap = heap;
  letzteHeap = heap;

  const restKollider = world.colliders.len();
  const restKoerper = world.bodies.len();
  if (runde === 1) {
    ok(restKollider === BASIS_KOLLIDER, "nach entfernen: kollider wieder auf basis", `${restKollider}/${BASIS_KOLLIDER}`);
    ok(restKoerper === 0, "nach entfernen: keine koerper uebrig");
    ok(PH.druckwellen.length === 0, "nach entfernen: keine druckwellen uebrig");
    ok(PH.geschosse.length === 0, "nach entfernen: keine geschosse uebrig");
  }
  zeilen.push({
    runde, teile: teileGesamt, abgeloest: veh.abgeloest.size, koerper: veh.ana.bodies.length,
    kollider, punkte: endSt.teile + endSt.luft, ms, heap, rss,
    rest: restKollider === BASIS_KOLLIDER && restKoerper === 0
  });
}

console.log("\nrunde | teile | abgeloest | koerper | kollider | punkte | ms/schritt | heap MB | rss MB | rest ok");
for (const z of zeilen) {
  console.log(
    `${String(z.runde).padStart(5)} | ${String(z.teile).padStart(5)} | ${String(z.abgeloest).padStart(9)} | ` +
    `${String(z.koerper).padStart(7)} | ${String(z.kollider).padStart(8)} | ${String(z.punkte).padStart(6)} | ` +
    `${z.ms.toFixed(3).padStart(10)} | ${z.heap.toFixed(1).padStart(7)} | ${z.rss.toFixed(1).padStart(6)} | ${z.rest ? "ja" : "NEIN"}`
  );
}

// konvergenz: keine monotone häufung ueber die runden
const med = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const msErste = med(zeilen.slice(0, 3).map(z => z.ms)), msLetzte = med(zeilen.slice(-3).map(z => z.ms));
ok(zeilen.every(z => z.rest), "jede runde hinterlaesst eine saubere welt");
ok(zeilen.every(z => z.kollider === zeilen[0].kollider), "kolliderzahl konvergiert (kein wachstum ueber runden)");
ok(zeilen.every(z => z.punkte === zeilen[0].punkte), "stuetzpunkte konvergieren (kein wachstum ueber runden)");
ok(msLetzte <= msErste * 2 + 0.5, "schritt-dauer steigt nicht dauerhaft", `${msErste.toFixed(3)} -> ${msLetzte.toFixed(3)} ms`);
ok(letzteHeap <= ersteHeap + 8, "heap waechst nicht ueber die runden", `${ersteHeap.toFixed(1)} -> ${letzteHeap.toFixed(1)} MB`);

// ---------- neu-laden: gleiche datei, gleiches verhalten ----------
console.log("== neu-laden-pruefung ==");
{
  const veh = spawn();
  schrittfolge(veh, 400, GAS);
  const pose = sitzPose(veh);
  PH.entferneFahrzeug(world, veh);
  const abweichung = Math.hypot(pose[0] - refPose[0], pose[1] - refPose[1], pose[2] - refPose[2]);
  ok(abweichung < 0.5, "gleiche bau-datei -> gleiches fahrverhalten nach kampf-runden",
    `abweichung ${abweichung.toFixed(4)} m`);
  global.gc();
}

// ---------- fuellstand bestimmt sprengstaerke ----------
console.log("== fuellstand -> sprengstaerke ==");
{
  const stossVon = rest => {
    const p = tankPlan();
    const lift = BAU.bodenAbstand(p, 0) + 0.03;
    const v = PH.erzeugeFahrzeug(RAPIER, world, p, { basis: [0, lift, 0], kampf: true, spielerId: 7 });
    const idx = p.parts.findIndex(q => q.t === "tank");
    const kap = p.parts[idx].k.kapazitaet;
    if (rest < 1) PH.entnimm(v, v.ana.sitzBody, kap * (1 - rest) + 0.0001);
    PH.schadenAn(v, teilPos(v, idx), 0.5, idx, 150);
    let summe = 0;
    for (let k = 0; k + 1 < v.sprengReihe.length; k += 2 + v.sprengReihe[k + 1]) summe += v.sprengReihe[k + 1];
    const lv = PH.sitzKoerper(v).rb.linvel();
    const stoss = Math.hypot(lv.x, lv.y, lv.z);
    PH.entferneFahrzeug(world, v);
    return { summe, stoss };
  };
  const voll = stossVon(1), halb = stossVon(0.5), leer = stossVon(0);
  console.log(`  explosion: voll=${voll.summe} teile/${voll.stoss.toFixed(1)} m/s, halb=${halb.summe}/${halb.stoss.toFixed(1)}, leer=${leer.summe}/${leer.stoss.toFixed(1)}`);
  ok(voll.stoss > halb.stoss && halb.stoss > 0, "sprengstaerke folgt dem rest-fuellstand",
    `voll ${voll.stoss.toFixed(1)} > halb ${halb.stoss.toFixed(1)} > 0`);
  ok(leer.summe === 0 && leer.stoss === 0, "leerer tank explodiert nicht");
}

console.log(`\n${fehler.length ? "FEHLGESCHLAGEN: " + fehler.join("; ") : "ALLE PRUEFUNGEN BESTANDEN"} (${okZaehler} ok)`);
process.exit(fehler.length ? 1 : 0);
