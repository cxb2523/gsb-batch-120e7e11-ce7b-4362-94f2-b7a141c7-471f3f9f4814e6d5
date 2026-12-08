import { packe } from "./packen.js";
import { PLANETEN, planet, landePlatz } from "./planeten.js";
import { dockListe, bestesPaar, lageZum, setzeStarr } from "./docks.js";
import { lage, reise, welt, hoehe, basisHoehe, bodenUnter, globalOrt, darfReisen, starteReise, reiseRest, reiseTempo, reisePhase, LICHTJAHR, ABFLUG_DAUER, ankunft } from "./weltraum.js";
import * as THREE from "three";
import { sitzKoerper, quatRot } from "./physik.js";
import { erzeugeAutopilot, hatAutopilot, autopilotTeile, bereinigeProgramm, kursAus, SCHRITT_AKTIONEN, SCHRITT_BIS, MAX_SCHRITTE } from "./autopilot.js";
import { erzeugeKarte, MAX_PUNKTE } from "./karte.js";
import { erzeugeStationen } from "./stationen.js";
import { oeffneShop } from "./shop.js";
import { pultBauen, belegung } from "./pult.js";
import { filtereEingabe } from "./eingabe.js";

const L = (de, en) => (window.WG ? WG.L(de, en) : de);
const SPEICHER = "jw-nav";
const AKTION_NAMEN = { steigen: ["Steigen", "Climb"], kurs: ["Kurs fliegen", "Fly heading"], ziel: ["Zum Ziel", "To target"], bremsen: ["Bremsen", "Brake"], warten: ["Warten", "Wait"], taste: ["Taste drücken", "Press key"] };
const BIS_NAMEN = { hoehe: ["Höhe über (m)", "Altitude above (m)"], abstand: ["Abstand unter (m)", "Distance below (m)"], tempo: ["Tempo unter (m/s)", "Speed below (m/s)"], zeit: ["Zeit (s)", "Time (s)"] };
const WERT_NAMEN = { steigen: ["Steigtempo m/s", "Climb rate m/s"], kurs: ["Kurs °", "Heading °"] };

function knoten(tag, eig = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eig)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e[k] = v;
    else e[k] = v;
  }
  e.append(...kinder);
  return e;
}
const weite = m => {
  const en = L("de", "en") === "en", zahl = (v, stellen) => v.toLocaleString(en ? "en-GB" : "de-CH", { maximumFractionDigits: stellen });
  if (m < 1000) return `${Math.round(m)} m`;
  if (m < 1e9) return `${zahl(m / 1000, m < 20000 ? 1 : 0)} km`;
  if (m < 9.4607e14) return `${zahl(m / 1e9, 1)} ${en ? "million km" : "Mio. km"}`;
  return `${zahl(m / 9.4607e15, 2)} ${en ? "light years" : "Lichtjahre"}`;
};

function vereine(a, b) {
  const rad = a.rad && b.rad ? Object.fromEntries(["nick", "gier", "roll"].map(n => [n, Math.max(-1, Math.min(1, a.rad[n] + b.rad[n]))])) : a.rad || b.rad;
  return { ...a, gas: a.gas || b.gas, lenk: a.lenk || b.lenk, bremse: a.bremse || b.bremse, tasten: new Set([...a.tasten, ...b.tasten]), rad };
}

const PHASEN = { abflug: ["Abflug", "Departure"], sprung: ["Sprung", "Jump"], anflug: ["Anflug", "Arrival"] };
const HOCH = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

export function lichtZahl(v) {
  const en = L("de", "en") === "en", schreibe = (z, n) => z.toLocaleString(en ? "en-GB" : "de-CH", { minimumFractionDigits: n, maximumFractionDigits: n });
  if (!(v > 0)) return "0";
  if (v >= 0.001) return schreibe(v, v >= 1 ? 2 : 4);
  const stufe = Math.floor(Math.log10(v));
  return `${schreibe(v / 10 ** stufe, 2)} · 10${[...String(stufe)].map(z => HOCH[z]).join("")}`;
}

export function startNavigation({ spawne, versetze, bodenHoehe, wurzel, hud, scene, world, RAPIER, camera, konto, karten, grafik, entsorge, fahrzeug, plan, figur, modus, andere, meldung, neuStarten }) {
  let ap = erzeugeAutopilot();
  const einheiten = new Map();
  const alleAp = () => (einheiten.size ? [...einheiten.values()] : [ap]);
  const stoppeAlle = () => { for (const a of alleAp()) a.stoppe(); };
  const stationen = erzeugeStationen({ scene, world, RAPIER, konto, grafik, entsorge });
  let daten = { punkte: [], programm: [], t: 0 };
  let dock = null, letztes = null, ausgabe = null, zielWahl = "", sichern = null, geholtFuer = null, anzeige = 0;

  const benannt = (...wahl) => wahl.map(n => (n || "").trim()).find(n => n.length >= 3) || L("Mein Objekt", "My object");
  const kmAus = (text, ab, sonst) => {
    const km = Number(text) || sonst;
    return Number.isFinite(km * 1000) ? Math.max(ab, km) : sonst;
  };

  function uebernimm(roh) {
    const punkte = (Array.isArray(roh?.punkte) ? roh.punkte : []).slice(0, MAX_PUNKTE)
      .filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.z))
      .map(p => ({ x: p.x, z: p.z, h: Number(p.h) || 0, name: String(p.name || "").slice(0, 24) }));
    daten = { punkte, programm: bereinigeProgramm(roh?.programm), t: Number(roh?.t) || 0 };
    ap.route = daten.punkte;
  }
  try { uebernimm(JSON.parse(localStorage.getItem(SPEICHER) || "{}")); } catch {}

  function speichere() {
    daten.t = Date.now();
    const text = JSON.stringify(daten);
    try { localStorage.setItem(SPEICHER, text); } catch {}
    clearTimeout(sichern);
    if (konto.angemeldet()) sichern = setTimeout(() => konto.anfrage("PUT", "/nav", { data: text }).catch(() => {}), 2500);
  }
  async function hole() {
    const wer = konto.angemeldet() ? konto.benutzer() : null;
    if (wer === geholtFuer) return;
    geholtFuer = wer;
    stationen.lade();
    if (!wer) return;
    try {
      const r = await konto.anfrage("GET", "/nav");
      if (r.data && r.t > daten.t) { uebernimm(JSON.parse(r.data)); karte.listeNeu(); }
    } catch {}
  }

  const ort = () => {
    const v = fahrzeug();
    const rb = modus() === "fahr" ? (figur()?.sitzt === false ? figur().rb : v && sitzKoerper(v)?.rb) : null;
    return rb ? rb.translation() : modus() === "fahr" ? null : figur()?.haus || null;
  };

  const karte = erzeugeKarte({
    wurzel,
    quelle: karten,
    punkte: () => daten.punkte,
    aendern: tun => { tun(daten.punkte); speichere(); karte.listeNeu(); },
    ich: () => {
      const o = ort();
      if (!o) return null;
      const v = fahrzeug();
      const rb = v && modus() === "fahr" ? sitzKoerper(v)?.rb : null;
      const r = rb && figur()?.sitzt !== false ? quatRot(rb.rotation(), v.vorwaerts) : (() => { const d = new THREE.Vector3(); camera.getWorldDirection(d); return [d.x, d.y, d.z]; })();
      return { x: o.x, y: o.y, z: o.z, rx: r[0], rz: r[2] };
    },
    andere,
    stationen: stationen.liste
  });

  const ziele = () => [
    ...stationen.liste().map(s => ({ id: "s:" + s.id, text: s.name, hol: () => stationen.zielFuer(s) })),
    ...daten.punkte.map((p, i) => ({ id: "p:" + i, text: p.name || `${L("Wegpunkt", "Waypoint")} ${i + 1}`, hol: () => ({ x: p.x, z: p.z, h: p.h, name: p.name || `${L("Punkt", "Point")} ${i + 1}` }) })),
    ...andere().map(a => ({ id: "a:" + a.id, text: a.name, hol: () => {
      const wo = () => { const n = andere().find(x => x.id === a.id); return n ? { x: n.x, z: n.z, h: n.y + 6 } : null; };
      return { x: a.x, z: a.z, h: a.y + 6, name: a.name, ...wo(), live: wo };
    } })),
    ...[{ id: "erde", name: "Erde", en: "Earth" }, ...PLANETEN].map(p => ({ id: "w:" + p.id, text: p.id === lage.welt ? L(`${p.name} (hier)`, `${p.en} (here)`) : L(p.name, p.en), hol: () => {
      const t = ort() || { x: 0, y: basisHoehe(), z: 0 };
      const hier = p.id === lage.welt, gasig = hier && welt()?.art === "gas";
      const grund = !hier ? 0 : p.id === "erde" ? bodenHoehe(t.x, t.z) : bodenUnter(t);
      return { x: t.x, z: t.z, h: grund + (gasig ? 2000 : 0.9), name: L(p.name, p.en), radius: 40, welt: p.id, landen: hier && !gasig };
    } }))
  ];

  const panel = knoten("section", { class: "apPanel", hidden: true });
  const kopf = knoten("button", { class: "apKopf", type: "button", textContent: "Autopilot" });
  const rumpf = knoten("div", { class: "apRumpf" });
  const status = knoten("p", { class: "apStatus" });
  panel.append(kopf, rumpf, status);
  wurzel.append(panel);
  kopf.onclick = () => panel.classList.toggle("zu");
  if (matchMedia("(max-width: 760px)").matches) panel.classList.add("zu");

  const einheitWahl = knoten("select", { title: L("Welcher Autopilot", "Which autopilot"), hidden: true });
  rumpf.append(einheitWahl);
  const anzeigen = {};
  einheitWahl.onchange = () => { ap = einheiten.get(Number(einheitWahl.value)) || ap; spiegle(); };
  function spiegle() {
    for (const [name, a] of Object.entries(anzeigen)) {
      a.haken.checked = ap.halte[name];
      a.zahl.value = Math.round(ap.soll[name] / a.faktor);
    }
    lageWahl.value = ap.lage;
  }
  function richteEin(veh) {
    stoppeAlle();
    einheiten.clear();
    const teile = veh ? autopilotTeile(veh) : [];
    for (const i of teile) einheiten.set(i, erzeugeAutopilot(i));
    ap = einheiten.get(teile[0]) || erzeugeAutopilot();
    ap.route = daten.punkte;
    einheitWahl.replaceChildren(...teile.map((i, n) => new Option(veh.plan.parts[i].k?.name || `Autopilot ${n + 1}`, i)));
    einheitWahl.hidden = teile.length < 2;
    spiegle();
  }
  const felder = {};
  for (const [name, text, einheit, faktor] of [["kurs", L("Kurs", "Heading"), "°", 1], ["tempo", L("Tempo", "Speed"), "km/h", 1 / 3.6], ["hoehe", L("Höhe", "Altitude"), "m", 1]]) {
    const haken = knoten("input", { type: "checkbox", checked: ap.halte[name], title: name === "tempo" ? L("aus: der Autopilot regelt den Schub selbst", "off: the autopilot controls the throttle itself") : "" });
    const zahl = knoten("input", { type: "number", value: Math.round(ap.soll[name] / faktor) });
    const setze = () => { ap.halte[name] = haken.checked; ap.soll[name] = Number(zahl.value) * faktor || 0; };
    anzeigen[name] = { haken, zahl, faktor };
    haken.onchange = () => {
      const v = fahrzeug(), rb = v && sitzKoerper(v)?.rb;
      if (haken.checked && rb) {
        const l = rb.linvel();
        zahl.value = Math.round(name === "kurs" ? kursAus(quatRot(rb.rotation(), v.vorwaerts)) : name === "tempo" ? Math.max(30, Math.hypot(l.x, l.z) * 3.6) : Math.max(0, hoehe(rb.translation().y)));
      }
      setze();
    };
    zahl.onchange = setze;
    felder[name] = setze;
    rumpf.append(knoten("label", { class: "apFeld" }, haken, knoten("span", { textContent: text }), zahl, knoten("i", { textContent: einheit })));
  }
  const knopfReihe = (...k) => { const d = knoten("div", { class: "apReihe" }, ...k); rumpf.append(d); return d; };
  const artKnopf = (art, text, vorher) => {
    const b = knoten("button", { type: "button", textContent: text });
    b.dataset.art = art;
    b.onclick = () => {
      if (ap.an && ap.art === art && !(art === "ziel" && zielWahl !== ap.zielId)) return ap.stoppe();
      for (const s of Object.values(felder)) s();
      ap.route = daten.punkte;
      if (vorher && vorher() === false) return;
      if (dock) loese();
      ap.starte(art);
    };
    return b;
  };
  const lageWahl = knoten("select", { title: L("Ausrichtung", "Orientation") }, new Option(L("aufrecht", "upright"), "oben"), new Option(L("auf Kurs", "on heading"), "kurs"));
  lageWahl.onchange = () => { ap.lage = lageWahl.value; };
  knopfReihe(artKnopf("halten", L("Halten", "Hold")), artKnopf("anhalten", L("Anhalten", "Stop")));
  knopfReihe(artKnopf("ausrichten", L("Ausrichten", "Align")), lageWahl);
  const zielListe = knoten("select", { title: L("Ziel", "Target") });
  zielListe.onfocus = () => fuelleZiele();
  zielListe.onchange = () => { zielWahl = zielListe.value; zeigeLage(); };
  const artWahl = knoten("select", { title: L("Wohin auf dieser Welt", "Where at this world") }, new Option(L("landen", "land"), "boden"), new Option(L("Position in Höhe", "hold at altitude"), "hoehe"));
  const kmFeld = knoten("input", { type: "number", min: 1, step: 100, value: 2500, title: L("Höhe über der Oberfläche in km", "Altitude above the surface in km") });
  const lageZeile = knoten("div", { class: "apReihe apLage", hidden: true }, artWahl, kmFeld, knoten("span", { textContent: "km" }));
  const zeigeLage = () => {
    lageZeile.hidden = !zielWahl?.startsWith("w:");
    kmFeld.hidden = lageZeile.lastChild.hidden = artWahl.value !== "hoehe";
  };
  artWahl.onchange = zeigeLage;
  function fuelleZiele() {
    const alle = ziele();
    zielListe.replaceChildren(...alle.map(z => new Option(z.text, z.id)));
    if (alle.some(z => z.id === zielWahl)) zielListe.value = zielWahl;
    else zielWahl = zielListe.value;
    zeigeLage();
  }
  knopfReihe(zielListe, artKnopf("ziel", L("Anfliegen", "Fly there"), () => {
    fuelleZiele();
    const z = ziele().find(x => x.id === zielWahl);
    if (!z) return false;
    ap.ziel = z.hol();
    ap.zielId = z.id;
    if (z.id.startsWith("w:") && artWahl.value === "hoehe") {
      const km = kmAus(kmFeld.value, 1, 2500);
      const t = ort() || { x: 0, z: 0 };
      ap.ziel = { welt: z.id.slice(2), orbit: km * 1000, x: t.x, z: t.z, h: 0, name: `${ap.ziel.name} · ${km} km` };
    }
    if (!ap.halte.tempo) ap.soll.tempo = 0;
  }));
  rumpf.append(lageZeile);
  knopfReihe(artKnopf("folgen", L("Spieler folgen (Räder)", "Follow player (wheels)"), () => {
    fuelleZiele();
    const z = zielWahl?.startsWith("a:") && ziele().find(x => x.id === zielWahl);
    if (!z) { meldung(L("Wähle zuerst einen Mitspieler als Ziel", "Pick another player as target first")); return false; }
    ap.ziel = z.hol();
    if (!ap.halte.tempo) ap.soll.tempo = 0;
  }));
  const programmBtn = knoten("button", { type: "button", textContent: L("Programm …", "Program …") });
  programmBtn.onclick = () => programmFenster();
  knopfReihe(artKnopf("route", L("Route fliegen", "Fly route"), () => {
    if (!daten.punkte.length) { meldung(L("Setze zuerst Wegpunkte auf der Karte", "Place waypoints on the map first")); return false; }
    ap.route = daten.punkte;
    if (!ap.halte.tempo) ap.soll.tempo = 0;
  }), programmBtn);

  function fenster(titel, ...inhalt) {
    const d = knoten("dialog", { class: "meldeDialog naviDialog" });
    const zu = knoten("button", { type: "button", class: "naviZu", textContent: "✕", ariaLabel: L("Schliessen", "Close"), onclick: () => d.close() });
    d.append(knoten("div", { class: "kontoInhalt" }, knoten("h2", { textContent: titel }), zu, ...inhalt));
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
    return d;
  }

  function programmFenster() {
    const schritte = structuredClone(daten.programm);
    const box = knoten("div", { class: "programmListe" });
    const wahl = (namen, wert, tun) => {
      const s = knoten("select", {}, ...Object.entries(namen).map(([k, v]) => new Option(L(...v), k)));
      s.value = wert;
      s.onchange = () => tun(s.value);
      return s;
    };
    const zahl = (wert, titel, tun) => knoten("input", { type: "number", value: wert, title: titel, placeholder: titel, onchange: e => tun(Number(e.target.value) || 0) });
    function male() {
      box.replaceChildren();
      schritte.forEach((s, i) => {
        const z = knoten("div", { class: "programmZeile" }, knoten("b", { textContent: String(i + 1) }));
        z.append(wahl(Object.fromEntries(SCHRITT_AKTIONEN.map(a => [a, AKTION_NAMEN[a]])), s.aktion, v => { s.aktion = v; male(); }));
        if (WERT_NAMEN[s.aktion]) z.append(zahl(s.wert, L(...WERT_NAMEN[s.aktion]), v => { s.wert = v; }));
        if (s.aktion === "taste") z.append(knoten("input", { type: "text", value: s.taste || "", maxLength: 12, placeholder: L("Taste", "Key"), onchange: e => { s.taste = e.target.value.trim().toLowerCase(); } }));
        if (s.aktion !== "taste") {
          z.append(knoten("span", { textContent: L("bis", "until") }));
          z.append(wahl(Object.fromEntries(SCHRITT_BIS.map(a => [a, BIS_NAMEN[a]])), s.bis, v => { s.bis = v; male(); }));
          z.append(zahl(s.grenze, L(...BIS_NAMEN[s.bis]), v => { s.grenze = v; }));
        }
        if (s.aktion === "ziel" || s.bis === "abstand") {
          const alle = ziele();
          const l = knoten("select", {}, new Option(s.ziel?.name || L("Ziel wählen", "Pick target"), ""), ...alle.map(a => new Option(a.text, a.id)));
          l.onchange = () => { const a = alle.find(x => x.id === l.value); if (a) s.ziel = a.hol(); male(); };
          z.append(l);
        }
        z.append(knoten("button", { type: "button", textContent: "✕", onclick: () => { schritte.splice(i, 1); male(); } }));
        box.append(z);
      });
      if (!schritte.length) box.append(knoten("p", { class: "kontoInfo", textContent: L("Noch keine Schritte. Beispiel: Steigen bis Höhe 110000, dann Zum Ziel bis Abstand 20.", "No steps yet. Example: climb until altitude 110000, then to target until distance 20.") }));
    }
    const neu = knoten("button", { type: "button", textContent: L("+ Schritt", "+ Step"), onclick: () => { if (schritte.length < MAX_SCHRITTE) { schritte.push({ aktion: "steigen", wert: 100, bis: "hoehe", grenze: 500 }); male(); } } });
    let d;
    const sichereP = () => { daten.programm = bereinigeProgramm(schritte); speichere(); };
    d = fenster(L("Autopilot-Programm", "Autopilot program"), box,
      knoten("div", { class: "kontoLinks" }, neu,
        knoten("button", { type: "button", textContent: L("Speichern", "Save"), onclick: () => { sichereP(); d.close(); } }),
        knoten("button", { type: "button", class: "primaer", textContent: L("Speichern und starten", "Save and start"), onclick: () => {
          sichereP();
          d.close();
          if (!daten.programm.length) return;
          for (const s of Object.values(felder)) s();
          if (dock) loese();
          ap.programm = daten.programm;
          ap.starte("programm");
        } })));
    male();
  }

  const stationBtn = knoten("button", { type: "button", id: "stationBtn", textContent: L("Stationen", "Stations"), onclick: () => stationFenster() });
  hud?.insertBefore(stationBtn, document.getElementById("langBtn") || null);

  async function stationFenster() {
    await stationen.lade();
    const hier = ort();
    const box = knoten("div", { class: "stationListe" });
    const hinweis = knoten("p", { class: "kontoMeldung fehler", hidden: true });
    let d;
    const fehler = e => { hinweis.hidden = false; hinweis.textContent = konto.fehlerText(e.message, e.data); };
    const neu = async () => { d.close(); await konto.anmeldeTag?.(); stationFenster(); };
    const preis = stationen.preis();
    const tageFeld = wert => knoten("input", { type: "number", min: 1, max: stationen.maxTage(), value: wert, title: L("Tage", "Days") });
    for (const s of stationen.liste()) {
      const z = knoten("div", { class: "stationZeile" });
      const rest = s.bis ? Math.ceil((s.bis - Date.now()) / 86400000) : 0;
      const o = stationen.lokal(s), wo = s.welt && s.welt !== "erde" ? L(planet(s.welt)?.name || s.welt, planet(s.welt)?.en || s.welt) : L("Erde", "Earth");
      z.append(knoten("div", {}, knoten("b", { textContent: s.name }),
        knoten("small", { textContent: `${s.von} · ${wo}${hier && o ? ` · ${weite(Math.hypot(o.x - hier.x, o.y - hier.y, o.z - hier.z))}` : ""} · ${weite(s.y)} ${L("hoch", "up")}${s.meine ? ` · ${rest > 0 ? L(`noch ${rest} Tage`, `${rest} days left`) : L("abgelaufen", "expired")}` : ""}` })));
      z.append(knoten("button", { type: "button", textContent: L("Als Ziel", "Target"), onclick: () => { zielWahl = "s:" + s.id; fuelleZiele(); panel.classList.remove("zu"); d.close(); meldung(L(`Ziel gewählt: ${s.name}`, `Target set: ${s.name}`)); } }));
      if (s.meine || s.fest) z.append(knoten("button", { type: "button", textContent: L("Dort spawnen", "Spawn there"), onclick: () => { d.close(); spawne(s); } }));
      if (stationen.darfBedienen(s.id)) z.append(knoten("button", { type: "button", textContent: L("Bedienen", "Operate"), onclick: () => { d.close(); pult.oeffne(s); } }));
      if (s.meine) {
        const tage = tageFeld(7);
        const sicht = knoten("select", {}, new Option(L("alle", "everyone"), "alle"), new Option(L("Freunde", "friends"), "freunde"), new Option(L("nur ich", "only me"), "privat"));
        sicht.value = s.sicht;
        sicht.onchange = () => konto.anfrage("PUT", "/stations/" + s.id, { sicht: sicht.value }).catch(fehler);
        z.append(sicht, tage, knoten("button", { type: "button", textContent: L("Verlängern", "Extend"), onclick: async () => {
          if (!confirm(L(`${tage.value} Tage für ${tage.value * preis} Coins verlängern?`, `Extend by ${tage.value} days for ${tage.value * preis} coins?`))) return;
          try { await konto.anfrage("POST", `/stations/${s.id}/pay`, { tage: Number(tage.value) }); await neu(); } catch (e) { fehler(e); }
        } }));
      }
      if ((s.meine || konto.istAdmin()) && !s.fest) {
        z.append(knoten("button", { type: "button", textContent: L("Entfernen", "Remove"), onclick: async () => {
          if (!confirm(L(`„${s.name}“ entfernen? Der Bauplan landet in der Garage, bezahlte Tage verfallen.`, `Remove "${s.name}"? The build goes to the garage, paid days are lost.`))) return;
          try { await konto.anfrage("DELETE", "/stations/" + s.id); await neu(); } catch (e) { fehler(e); }
        } }));
      }
      box.append(z);
    }
    const zurMiete = knoten("button", { type: "button", class: "zurMiete", textContent: L(`Miete im Shop (${preis} Coins je Tag)`, `Rental in the shop (${preis} coins per day)`), onclick: () => { d.close(); oeffneShop("miete"); } });
    const teile = [zurMiete, box, hinweis];
    const v = fahrzeug();
    const rb = v && modus() === "fahr" ? sitzKoerper(v)?.rb : null;
    const eigene = stationen.liste().filter(s => s.meine).length, hoechstens = stationen.maxJe();
    if (eigene >= hoechstens) teile.push(knoten("p", { class: "kontoInfo", textContent: L(`Du hast ${eigene} von ${hoechstens} Dauerobjekten. Für ein neues zuerst eines entfernen.`, `You have ${eigene} of ${hoechstens} persistent objects. Remove one to add another.`) }));
    else {
      const hoch = hoehe(rb?.translation().y ?? 0);
      const bereit = konto.angemeldet() && rb && Number.isFinite(hoch) && !reise.an;
      const name = knoten("input", { type: "text", maxLength: 24, placeholder: L("Name der Station", "Station name") });
      const tage = tageFeld(3);
      const sicht = knoten("select", {}, new Option(L("alle sehen sie", "everyone sees it"), "alle"), new Option(L("nur Freunde", "friends only"), "freunde"), new Option(L("nur ich", "only me"), "privat"));
      const preisText = knoten("small", {});
      const rechne = () => { preisText.textContent = L(`${preis} Coins je Tag, zusammen ${preis * (Number(tage.value) || 0)}. Du hast ${konto.stand.coins ?? 0}.`, `${preis} coins per day, ${preis * (Number(tage.value) || 0)} in total. You have ${konto.stand.coins ?? 0}.`); };
      tage.oninput = rechne;
      rechne();
      const setzen = knoten("button", { type: "button", class: "primaer", disabled: !bereit, textContent: L("Hier verankern", "Anchor here"), onclick: async () => {
        const t = rb.translation(), u = v.bodies.find(b => b.rb === rb)?.ursprung || [0, 0, 0];
        try {
          await konto.anfrage("POST", "/stations", { name: benannt(name.value), tage: Number(tage.value), sicht: sicht.value, welt: lage.welt, x: t.x - u[0] + lage.ax, y: t.y - u[1] - basisHoehe(), z: t.z - u[2] + lage.az, data: await packe(JSON.stringify(plan())) });
          d.close();
          meldung(L("Station verankert", "Station anchored"));
          neuStarten();
          await stationen.lade();
          await konto.anmeldeTag?.();
        } catch (e) { fehler(e); }
      } });
      const quelle = knoten("select", { title: L("Welches Fahrzeug", "Which vehicle") }, new Option(L("mein jetziges Bauwerk", "my current build"), ""));
      if (konto.angemeldet()) konto.anfrage("GET", "/me").then(me => { for (const g of me.garage || []) if (g.slot !== "auto") quelle.append(new Option(g.name, g.slot)); }).catch(() => {});
      const welten = knoten("select", { title: L("Um welche Welt", "Around which world") }, new Option(L("Erde", "Earth"), "erde"), ...PLANETEN.map(p => new Option(L(p.name, p.en), p.id)));
      const bahn = knoten("input", { type: "number", min: 100, step: "any", value: 400, title: L("Höhe in km", "Altitude in km") });
      const hinein = knoten("button", { type: "button", class: "primaer", disabled: !konto.angemeldet(), textContent: L("Direkt in den Orbit setzen", "Put straight into orbit"), onclick: async () => {
        const km = kmAus(bahn.value, 100, 400);
        const p = planet(welten.value), [X, Z] = p ? landePlatz(p) : [0, 0];
        const streue = () => Math.round((Math.random() - 0.5) * 3000);
        try {
          const data = quelle.value ? (await konto.anfrage("GET", "/garage/" + quelle.value)).data : JSON.stringify(plan());
          const wunschName = benannt(name.value, quelle.value && quelle.selectedOptions[0].textContent);
          await konto.anfrage("POST", "/stations", { name: wunschName, tage: Number(tage.value), sicht: sicht.value, welt: welten.value, x: X + streue(), y: km * 1000, z: Z + streue(), data: await packe(data) });
          d.close();
          meldung(L(`Im Orbit in ${km} km Höhe`, `In orbit at ${km} km`), 5000);
          await stationen.lade();
          await konto.anmeldeTag?.();
          stationFenster();
        } catch (e) { fehler(e); }
      } });
      teile.push(knoten("h3", { textContent: L(`Neues Dauerobjekt (${eigene} von ${hoechstens} belegt)`, `New persistent object (${eigene} of ${hoechstens} used)`) }),
        knoten("p", { class: "kontoInfo", textContent: bereit ? L("Dein jetziges Fahrzeug bleibt als festes Objekt genau hier stehen, am Boden, auf dem Wasser oder im All. Nicht direkt bei den Parkplätzen.", "Your current vehicle stays right here as a fixed object, on the ground, on water or in space. Not right at the parking lots.") : L("Zum Verankern angemeldet in einem Fahrzeug sitzen (egal in welcher Höhe).", "To anchor, sign in and sit in a vehicle (at any altitude).") }),
        knoten("div", { class: "kontoForm" }, name, knoten("div", { class: "apReihe" }, tage, sicht), preisText, setzen),
        knoten("p", { class: "kontoInfo", textContent: L("Oder ein gespeichertes Fahrzeug sofort in den Orbit stellen, ohne selbst hinzufliegen:", "Or put a saved vehicle into orbit right away, without flying there:") }),
        knoten("div", { class: "kontoForm" }, quelle, knoten("div", { class: "apReihe" }, welten, bahn, knoten("span", { textContent: "km" })), hinein));
    }
    d = fenster(L("Stationen", "Stations"), ...teile);
  }

  const tafelTempo = knoten("b"), tafelNeben = knoten("small"), tafelZeile = knoten("span"), tafelBalken = knoten("u");
  const reiseTafel = knoten("div", { class: "reiseTafel", hidden: true }, tafelTempo, tafelNeben, tafelZeile, knoten("i", {}, tafelBalken));
  const blitz = knoten("div", { class: "sprungBlitz" });
  wurzel.append(blitz, reiseTafel);
  let halteLage = null;
  function reisePflege() {
    const v = fahrzeug();
    if (!reise.an) {
      const wunsch = alleAp().find(a => a.reiseWunsch);
      if (!wunsch || !v || modus() !== "fahr") return;
      const t = sitzKoerper(v)?.rb.translation();
      if (!t || !wunsch.an) { wunsch.reiseWunsch = null; return; }
      const { welt: dort, hoehe: oben, ort: seit } = wunsch.reiseWunsch;
      if (!darfReisen(t) || !starteReise(dort, t, camera.getWorldDirection(new THREE.Vector3()).toArray(), oben, seit)) return;
      wunsch.reiseWunsch = null;
      const danach = oben === undefined || wunsch.art !== "ziel" ? null : { ap: wunsch, id: wunsch.zielId, ziel: { ...wunsch.ziel } };
      if (wunsch.art === "ziel") wunsch.stoppe();
      dock = null;
      halteLage = { veh: v, start: performance.now(), danach, lage: v.bodies.map(b => ({ t: { ...b.rb.translation() }, r: { ...b.rb.rotation() } })) };
      return;
    }
    if (!v || v !== halteLage?.veh || modus() !== "fahr") { reise.an = false; halteLage = null; return; }
    reise.t = (performance.now() - halteLage.start) / 1000;
    const p = planet(reise.ziel);
    const phase = reisePhase(), v1 = reiseTempo();
    const [gross, klein] = phase.name === "sprung"
      ? [`${lichtZahl(v1 / LICHTJAHR)} ${L("Lj/s", "ly/s")}`, `${weite(v1)}/s`]
      : [`${weite(v1)}/s`, `${lichtZahl(v1 / LICHTJAHR)} ${L("Lj/s", "ly/s")}`];
    tafelTempo.textContent = gross;
    tafelNeben.textContent = klein;
    tafelZeile.textContent = `${L(...PHASEN[phase.name])} · ${L(p?.name || "Erde", p?.en || "Earth")} · ${weite(reiseRest())} · ${Math.max(0, Math.ceil(reise.dauer - reise.t))} s`;
    tafelBalken.style.width = `${Math.min(100, (reise.t / reise.dauer) * 100)}%`;
    reiseTafel.classList.toggle("sprung", phase.name === "sprung");
    const kante = Math.min(Math.abs(reise.t - ABFLUG_DAUER), Math.abs(reise.t - ABFLUG_DAUER - reise.sprung));
    blitz.style.opacity = Math.max(0, 0.85 - kante * 2.6).toFixed(2);
    if (reise.t < reise.dauer) return;
    const wo = sitzKoerper(v).rb.translation();
    const neu = ankunft(wo);
    versetze([neu.x - wo.x, neu.y - wo.y, neu.z - wo.z]);
    const { danach } = halteLage;
    halteLage = null;
    if (danach) {
      const jetzt = sitzKoerper(v).rb.worldCom();
      const frisch = danach.id?.startsWith("s:") ? ziele().find(a => a.id === danach.id)?.hol() : null;
      danach.ap.ziel = frisch || { ...danach.ziel, x: jetzt.x, z: jetzt.z };
      danach.ap.starte("ziel");
    }
    meldung(L(`Angekommen: ${p?.name || "Erde"}`, `Arrived: ${p?.en || "Earth"}`), 5000);
  }

  const pult = pultBauen({ wurzel, knoten, stationen, L });
  const dockBtn = knoten("button", { type: "button", class: "dockKnopf", hidden: true });
  wurzel.append(dockBtn);
  function loese() {
    if (dock?.n && dock.veh === fahrzeug()) for (const b of dock.veh.bodies) b.rb.setLinvel({ x: dock.n[0] * 0.8, y: dock.n[1] * 0.8, z: dock.n[2] * 0.8 }, true);
    dock = null;
  }
  function mache(v, n = null) {
    stoppeAlle();
    dock = { veh: v, n, lage: v.bodies.map(b => ({ t: { ...b.rb.translation() }, r: { ...b.rb.rotation() } })) };
    meldung(L("Angedockt. X zum Aussteigen, an der Station gilt Schwerkraft.", "Docked. X to get out, the station has gravity."), 5000);
  }
  const anliegend = v => {
    const paar = bestesPaar(v, stationen.docks(), 1.2);
    if (!paar) return null;
    const s = lageZum(v, paar.eigen, paar.ziel);
    return Math.abs(s.tiefe) < 0.3 && s.seit < 0.3 && s.fehlWinkel < 0.2 ? paar : null;
  };
  dockBtn.onclick = () => {
    const v = fahrzeug();
    if (dock) return loese();
    if (v) mache(v, anliegend(v)?.ziel.n);
  };

  const andockBtn = knoten("button", { type: "button", textContent: L("Andocken", "Dock"), hidden: true });
  andockBtn.dataset.art = "docken";
  andockBtn.onclick = () => {
    if (ap.an && ap.art === "docken") return ap.stoppe();
    const v = fahrzeug(), paar = v && bestesPaar(v, stationen.docks());
    if (!paar) return meldung(L("Kein fremdes Dock innerhalb von 200 m", "No other dock within 200 m"));
    const { station, i } = paar.ziel;
    if (dock) loese();
    ap.ziel = { eigen: paar.eigen.i, name: station.name, dock: () => stationen.docks().find(d => d.station.id === station.id && d.i === i) };
    ap.starte("docken");
  };
  rumpf.append(andockBtn);

  let ankommen = null;
  function pflegeAnkommen(dt) {
    if (!ankommen) return;
    ankommen.rest -= dt;
    const v = fahrzeug(), g = stationen.gebaut(ankommen.s.id);
    if (!v || ankommen.rest < 0) { ankommen = null; return; }
    if (!g) return;
    const ziele2 = stationen.docks().filter(d => d.station.id === ankommen.s.id);
    ankommen = null;
    const paar = bestesPaar(v, ziele2, 1e9);
    if (paar) {
      const s = lageZum(v, paar.eigen, paar.ziel);
      setzeStarr(v, s.dreh, s.schwerpunkt(paar.ziel.ort.map((w, a) => w + paar.ziel.n[a] * 0.5)));
      mache(v, paar.ziel.n);
    } else {
      const k = g.kasten, rb = sitzKoerper(v).rb;
      setzeStarr(v, rb.rotation(), [(k[0][0] + k[1][0]) / 2, k[1][1] + 1.5, (k[0][2] + k[1][2]) / 2]);
      meldung(L("Du bist an der Station. Ohne passende Docks schwebst du lose darüber.", "You are at the station. Without matching docks you float loosely above it."), 6000);
    }
  }

  const marken = new Map(), tmp = new THREE.Vector3();
  const punktBild = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d"), v = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    v.addColorStop(0, "#ffffff"); v.addColorStop(0.25, "#cfe6ff"); v.addColorStop(1, "#4aa8ff00");
    g.fillStyle = v;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  const leuchten = new Map();
  function zeigePunkte(hier) {
    const soll = new Map();
    if (hier) for (const s of stationen.hier()) {
      const v = [s.x - hier.x, s.y - hier.y, s.z - hier.z], d = Math.hypot(...v);
      if (d > 15000) soll.set(s.id, { v, d });
    }
    for (const [id, p] of leuchten) if (!soll.has(id)) { scene.remove(p); leuchten.delete(id); }
    for (const [id, { v, d }] of soll) {
      let p = leuchten.get(id);
      if (!p) {
        p = new THREE.Sprite(new THREE.SpriteMaterial({ map: punktBild, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
        scene.add(p);
        leuchten.set(id, p);
      }
      const weit = camera.far * 0.6;
      p.position.set(camera.position.x + (v[0] / d) * weit, camera.position.y + (v[1] / d) * weit, camera.position.z + (v[2] / d) * weit);
      p.scale.setScalar(weit * (0.011 + 0.004 * Math.sin(performance.now() / 260)));
    }
  }
  const markenBox = knoten("div", { class: "naviMarken" });
  wurzel.append(markenBox);
  function zeigeMarken(aktiv, hier) {
    const soll = new Map();
    if (aktiv && hier) {
      for (const s of stationen.hier()) {
        const d = Math.hypot(s.x - hier.x, s.y - hier.y, s.z - hier.z);
        if (d > 60 && (d < 30000 || zielWahl === "s:" + s.id || hier.y > 40000)) soll.set("s:" + s.id, { x: s.x, y: s.y, z: s.z, text: `${s.name} · ${weite(d)}` });
      }
      if (hoehe(hier.y) > 40000 || lage.welt !== "erde") for (const w of [{ id: "erde", name: "Erde", en: "Earth", ort: [0, 0, 0], r: 6371000 }, ...PLANETEN]) {
        if (w.id === lage.welt) continue;
        const hin = globalOrt(hier).map((v, a) => w.ort[a] - v), d = Math.hypot(...hin);
        soll.set("s:w" + w.id, { x: hier.x + (hin[0] / d) * 5000, y: hier.y + (hin[1] / d) * 5000, z: hier.z + (hin[2] / d) * 5000, text: `${L(w.name, w.en)} · ${weite(d - w.r)}` });
      }
      if (lage.welt === "erde") daten.punkte.forEach((p, i) => soll.set("p:" + i, { x: p.x, y: p.h, z: p.z, text: `${i + 1} ${p.name} · ${weite(Math.hypot(p.x - hier.x, p.h - hier.y, p.z - hier.z))}` }));
    }
    for (const [k, e] of marken) if (!soll.has(k)) { e.remove(); marken.delete(k); }
    for (const [k, m] of soll) {
      let e = marken.get(k);
      if (!e) { e = knoten("span", { class: k[0] === "s" ? "station" : "punkt" }); markenBox.append(e); marken.set(k, e); }
      tmp.set(m.x, m.y, m.z).applyMatrix4(camera.matrixWorldInverse);
      const vorn = tmp.z < 0;
      tmp.applyMatrix4(camera.projectionMatrix);
      let x = tmp.x, y = tmp.y;
      if (!vorn) { x = -x || 1; y = -y; const f = 1 / Math.max(Math.abs(x), Math.abs(y), 1e-3); x *= f; y *= f; }
      e.classList.toggle("rand", !vorn || Math.abs(x) > 0.92 || Math.abs(y) > 0.88);
      e.style.left = `${(Math.max(-0.92, Math.min(0.92, x)) * 0.5 + 0.5) * 100}%`;
      e.style.top = `${(-Math.max(-0.88, Math.min(0.88, y)) * 0.5 + 0.5) * 100}%`;
      e.textContent = m.text;
    }
  }

  window.addEventListener("krox-stand", hole);
  window.addEventListener("krox-dauerobjekte", () => stationFenster());
  hole();

  function sitzHinweis(id, sitz) {
    const g = stationen.gebaut(id);
    if (!stationen.darfBedienen(id)) return g?.funk ? L("Du sitzt am Dauerobjekt. Bedienen kann nur, wem es gehört. X: aussteigen", "You sit on the persistent object. Only its owner can operate it. X: get up") : L("Du sitzt am Dauerobjekt. X: aussteigen", "You sit on the persistent object. X: get up");
    const darf = t => filtereEingabe({ tasten: new Set([t]) }, g.plan, sitz).tasten.has(t);
    const text = belegung(g.funk.liste, darf, L);
    return `${text || L("Für diesen Sitz ist nichts freigegeben", "Nothing is enabled for this seat")} · X: ${L("aussteigen", "get up")}`;
  }

  return {
    sitzHinweis,
    get autopilot() { return ap; },
    stationen,
    karte,
    get ausgabe() { return alleAp().some(a => a.an) ? ausgabe : null; },
    steuere(veh, ein, dt) {
      if (!ein) return ein;
      if (dock && (ein.gas || ein.tasten?.has("space"))) loese();
      let zusammen = ein;
      for (const a of alleAp()) {
        const aus = a.steuere(veh, ein, dt);
        if (aus === ein) continue;
        zusammen = zusammen === ein ? aus : vereine(zusammen, aus);
      }
      ausgabe = zusammen;
      return ausgabe;
    },
    fuehre(veh, dt) {
      if (reise.an || dock) return;
      for (const a of alleAp()) a.fuehre(veh, dt);
    },
    verschiebe(d) { for (const a of alleAp()) a.verschiebe(d); },
    nachSchritt(veh) {
      const fest = reise.an ? halteLage : dock;
      if (!fest || fest.veh !== veh) return;
      veh.bodies.forEach((b, i) => {
        const l = fest.lage[i];
        if (!l) return;
        b.rb.setTranslation(l.t, true); b.rb.setRotation(l.r, true);
        b.rb.setLinvel({ x: 0, y: 0, z: 0 }, true); b.rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
      });
    },
    station: t => stationen.zone(t),
    erwarte(s) { dock = null; letztes = fahrzeug(); richteEin(letztes); ankommen = { s, rest: 15 }; },
    takt(dt, frei) {
      reisePflege();
      reiseTafel.hidden = !reise.an;
      if (!reise.an) blitz.style.opacity = "0";
      const veh = fahrzeug(), faehrt = modus() === "fahr" && frei;
      if (veh !== letztes) { letztes = veh; dock = null; richteEin(veh); }
      pflegeAnkommen(dt);
      const fertigAp = alleAp().find(a => a.angedockt);
      if (fertigAp && veh) {
        fertigAp.angedockt = false;
        const ziel = fertigAp.ziel?.dock?.();
        mache(veh, ziel?.n);
      }
      zeigePunkte(faehrt ? ort() : null);
      const hier = ort();
      stationen.takt(dt, hier);
      karte.takt(dt, frei && lage.welt === "erde" && !reise.an);
      zeigeMarken(faehrt, hier);
      pult.takt(faehrt, hier);
      anzeige += dt;
      if (anzeige < 0.2) return;
      anzeige = 0;
      const sichtbar = faehrt && !!veh && hatAutopilot(veh);
      panel.hidden = !sichtbar;
      if (sichtbar) {
        if (!zielListe.options.length) fuelleZiele();
        for (const b of rumpf.querySelectorAll("button[data-art]")) {
          b.classList.toggle("an", ap.an && ap.art === b.dataset.art);
        }
        andockBtn.hidden = !dockListe(veh).length;
        andockBtn.classList.toggle("an", ap.an && ap.art === "docken");
        andockBtn.classList.toggle("gesperrt", !bestesPaar(veh, stationen.docks()));
        status.textContent = ap.an ? ap.meldung || L("aktiv", "active") : ap.meldung;
      }
      const rb = veh && faehrt ? sitzKoerper(veh)?.rb : null;
      const nah = rb && stationen.naechste(rb.translation());
      const v = rb?.linvel();
      const langsam = !!v && Math.hypot(v.x, v.y, v.z) < 6;
      const passend = rb ? anliegend(veh) : null;
      const drueber = (nah && nah.abstand < 3.5) || !!passend;
      dockBtn.hidden = !(dock || (drueber && langsam));
      if (!dockBtn.hidden) dockBtn.textContent = dock ? L("Ablegen", "Undock") : L(`Andocken: ${(passend?.ziel.station || nah.station).name}`, `Dock: ${(passend?.ziel.station || nah.station).name}`);
    }
  };
}
