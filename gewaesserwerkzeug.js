import * as THREE from "three";
import { GRENZEN, imUmriss } from "./weltplatz.js";
import { baueGewaesser } from "./gewaesserbild.js";

const L = (de, en) => (window.WG ? WG.L(de, en) : de);
const zweistellig = v => Math.round(v).toString(16).padStart(2, "0");

export function erzeugeGewaesserWerkzeug({ el, regler, scene, welt, hoehe, melde, geaendert, ausheben }) {
  const neu = { farbe: "#1f7f9c", deckung: 0.78, tiefe: 6 };
  let entwurf = [], nr = -1, griff = -1, bild = null, neuBauen = () => {};
  const marken = new THREE.Group();
  const punktStoff = new THREE.MeshBasicMaterial({ color: "#ffffff", depthTest: false });
  const griffStoff = new THREE.MeshBasicMaterial({ color: "#7dffa8", depthTest: false });
  const strichStoff = new THREE.LineBasicMaterial({ color: "#7dd8ff", depthTest: false });
  const kugel = new THREE.OctahedronGeometry(1.4);

  const seen = () => (welt().gewaesser ||= []);
  const gewaehlt = () => seen()[nr] || null;

  function male() {
    bild?.weg();
    bild = baueGewaesser(scene, seen());
    for (const m of [...marken.children]) { marken.remove(m); if (m.isLine) m.geometry.dispose(); }
    const see = gewaehlt();
    const ecken = see ? see.p : entwurf;
    const oben = ([x, z]) => new THREE.Vector3(x, Math.max(hoehe(x, z), see ? see.y : -1e9) + 0.6, z);
    ecken.forEach((q, i) => {
      const m = new THREE.Mesh(kugel, i === griff ? griffStoff : punktStoff);
      m.position.copy(oben(q));
      m.renderOrder = 13;
      marken.add(m);
    });
    if (ecken.length < 2) return;
    const zug = (see ? [...ecken, ecken[0]] : ecken).map(oben);
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(zug), strichStoff);
    l.renderOrder = 13;
    marken.add(l);
  }

  const frisch = () => { male(); neuBauen(); };
  const rund = v => Math.round(v * 10) / 10;

  function fertig() {
    if (entwurf.length < 3) return melde(L("Mindestens drei Punkte setzen.", "Set at least three points."), true);
    if (seen().length >= GRENZEN.seen) return melde(L("Zu viele Gewässer.", "Too many waters."), true);
    const hoehen = entwurf.map(([x, z]) => hoehe(x, z));
    seen().push({ y: rund(Math.min(...hoehen) + 0.4), farbe: neu.farbe, deckung: neu.deckung, p: entwurf });
    entwurf = [];
    nr = seen().length - 1;
    geaendert();
    frisch();
    melde(L("Gewässer angelegt. Jetzt Spiegel und Farbe anpassen.", "Water created. Now adjust level and colour."));
  }

  function entferne() {
    if (!gewaehlt()) return false;
    const see = gewaehlt();
    if (griff >= 0 && see.p.length > 3) see.p.splice(griff, 1);
    else { seen().splice(nr, 1); nr = -1; }
    griff = -1;
    geaendert();
    frisch();
    return true;
  }

  function farbwahl(ding) {
    const kanaele = [1, 3, 5].map(a => parseInt(ding.farbe.slice(a, a + 2), 16));
    const probe = el("input", { type: "color", value: ding.farbe, style: "width:100%;height:30px;border:0;padding:0;background:none" });
    const setze = hex => {
      ding.farbe = hex;
      probe.value = hex;
      if (ding !== neu) { geaendert(); male(); }
    };
    probe.addEventListener("input", () => setze(probe.value));
    probe.addEventListener("change", () => neuBauen());
    return el("div", {}, probe, ...["R", "G", "B"].map((name, i) => regler(name, kanaele[i], 0, 255, 1, v => { kanaele[i] = v; setze("#" + kanaele.map(zweistellig).join("")); })));
  }

  return {
    marken,
    klick(ort) {
      if (!ort) return;
      const q = [rund(ort.x), rund(ort.z)];
      const see = gewaehlt();
      if (see) {
        if (griff >= 0) { see.p[griff] = q; griff = -1; geaendert(); return frisch(); }
        const nah = see.p.findIndex(([x, z]) => Math.hypot(x - q[0], z - q[1]) < 6);
        if (nah >= 0) { griff = nah; frisch(); return melde(L("Punkt gewählt. Neue Stelle anklicken, Entf löscht ihn.", "Point picked. Click its new spot, Del removes it.")); }
      }
      if (!entwurf.length) {
        const treffer = seen().findIndex(s => imUmriss(s.p, ...q));
        if (treffer >= 0 || see) { nr = treffer; griff = -1; return frisch(); }
      }
      if (entwurf.length >= 3 && Math.hypot(entwurf[0][0] - q[0], entwurf[0][1] - q[1]) < 6) return fertig();
      if (entwurf.length >= GRENZEN.ecken) return melde(L("Zu viele Punkte.", "Too many points."), true);
      entwurf.push(q);
      frisch();
    },
    taste(k) {
      if (k === "enter") { fertig(); return true; }
      if (k === "delete" || k === "backspace") { if (entwurf.length) { entwurf.pop(); frisch(); } else entferne(); return true; }
      if (k === "escape" && (entwurf.length || gewaehlt())) { entwurf = []; nr = griff = -1; frisch(); return true; }
      return false;
    },
    tafel(ziel, nachbauen) {
      neuBauen = nachbauen;
      const see = gewaehlt();
      ziel.append(el("h3", {}, see ? `${L("Gewässer", "Water")} ${nr + 1}` : L("Neues Gewässer", "New water")));
      if (see) {
        const zahlFeld = el("input", { type: "number", step: 0.1, value: see.y });
        const hebe = v => { if (!Number.isFinite(v)) return; see.y = Math.min(1500, Math.max(-15, rund(v))); geaendert(); frisch(); };
        zahlFeld.addEventListener("change", () => hebe(Number(zahlFeld.value)));
        ziel.append(
          el("label", {}, el("b", {}, L("Spiegel (m)", "Level (m)")), zahlFeld),
          el("div", { class: "dekoWahl" }, ...[-1, -0.2, 0.2, 1].map(s => el("button", { type: "button", onclick: () => hebe(see.y + s) }, `${s > 0 ? "+" : ""}${s} m`))),
          farbwahl(see),
          regler(L("Deckkraft", "Opacity"), see.deckung, 0.2, 1, 0.01, v => { see.deckung = v; geaendert(); male(); }),
          regler(L("Beckentiefe (m)", "Basin depth (m)"), neu.tiefe, 1, 14, 0.5, v => { neu.tiefe = v; }),
          el("button", { type: "button", onclick: () => { ausheben(see, neu.tiefe); male(); } }, L("Becken darunter ausheben", "Dig basin underneath")),
          el("button", { type: "button", onclick: () => entferne() }, L("Löschen (Entf)", "Delete (Del)")),
          el("button", { type: "button", onclick: () => { nr = griff = -1; frisch(); } }, L("Auswahl aufheben", "Deselect")));
      } else {
        ziel.append(
          farbwahl(neu),
          regler(L("Deckkraft", "Opacity"), neu.deckung, 0.2, 1, 0.01, v => { neu.deckung = v; }),
          el("button", { type: "button", class: "primaer", disabled: entwurf.length < 3, onclick: fertig }, L(`Fläche schließen (${entwurf.length} Punkte)`, `Close area (${entwurf.length} points)`)),
          el("div", { class: "hilfe" }, L("Punkte auf den Boden klicken, dann Enter oder den ersten Punkt erneut. Klick in ein vorhandenes Gewässer wählt es.", "Click points on the ground, then press Enter or click the first point again. Click inside an existing water to select it.")));
      }
    },
    betrete() { entwurf = []; nr = griff = -1; scene.add(marken); male(); },
    verlasse() { entwurf = []; nr = griff = -1; scene.remove(marken); male(); },
    schliesse() { scene.remove(marken); bild?.weg(); bild = null; }
  };
}
