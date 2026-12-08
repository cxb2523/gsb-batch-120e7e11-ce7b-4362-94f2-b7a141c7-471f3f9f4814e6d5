import { bereinigeWelt, leereWelt, DINGNAME, GRENZEN } from "./weltplatz.js";
import { GEGENSTAENDE, GEGENSTAND_IDS, bildAdresse, eingebaut } from "./inventar.js";

const L = (de, en) => (window.WG ? WG.L(de, en) : de);
const GRUNDTOENE = ["#14181d", "#f4f1ea", "#9aa3ad", "#555d68", "#e5484d", "#9c2a33", "#f2934a", "#f2d230", "#b98a2e", "#7a4b27", "#d9a982", "#3fae6a", "#1f6b45", "#a4d65e", "#4a90e2", "#24518f", "#6fd6e0", "#8a5cd6", "#e77fb3", "#2f2a45"];
const WERKZEUGE = [["stift", "b", "Stift", "Pen"], ["weg", "e", "Radierer", "Eraser"], ["eimer", "f", "Füllen", "Fill"], ["linie", "l", "Linie", "Line"], ["kasten", "r", "Rechteck", "Box"], ["pipette", "i", "Pipette", "Picker"]];

const el = (marke, eig = {}, ...kinder) => {
  const k = document.createElement(marke);
  for (const [name, wert] of Object.entries(eig)) {
    if (name.startsWith("on")) k.addEventListener(name.slice(2), wert);
    else if (name === "style") k.style.cssText = wert;
    else k[name] = wert;
  }
  k.append(...kinder);
  return k;
};

const entfalte = bild => [...bild.punkte].map(z => (z === "." ? null : bild.toene[parseInt(z, 36)]));

function falte(felder) {
  const toene = [...new Set(felder.filter(Boolean))];
  if (toene.length > GRENZEN.toene) return null;
  return { toene, punkte: felder.map(f => (f ? toene.indexOf(f).toString(36) : ".")).join("") };
}

export function erzeugeDingEditor({ welt, sichern, nimm, zu }) {
  let eigene = [], blatt = null, kante = 16, felder = [], zurueck = [], vor = [];
  let werkzeug = "stift", ton = GRUNDTOENE[4], spiegeln = false, zug = null, schmutzig = false;
  const seite = el("section", { id: "dingEditor" });
  seite.setAttribute("role", "dialog");
  const flaeche = el("canvas", { width: 512, height: 512 });
  const stift = flaeche.getContext("2d");
  const meldung = el("span");
  const liste = el("div", { className: "dingListe" }), kasten = el("div", { className: "dingKasten" });
  const probe = el("div", { className: "dingProbe" });
  const sag = (text, schlimm = false) => { meldung.textContent = text; meldung.className = schlimm ? "schlimm" : ""; };

  seite.append(
    el("header", {}, el("button", { type: "button", onclick: () => schliesse() }, "← " + L("Hauptmenü", "Main menu")), el("h2", {}, L("Item-Editor", "Item editor")), meldung),
    el("div", { className: "dingRaum" }, liste, el("div", { className: "dingMitte" }, flaeche), kasten));

  function male(vorschauFelder = felder) {
    const z = flaeche.width / kante;
    for (let y = 0; y < kante; y++) {
      for (let x = 0; x < kante; x++) {
        stift.fillStyle = vorschauFelder[y * kante + x] || ((x + y) % 2 ? "#262d36" : "#2d3540");
        stift.fillRect(x * z, y * z, z, z);
      }
    }
    if (!spiegeln) return;
    stift.fillStyle = "#ffd24acc";
    stift.fillRect(flaeche.width / 2 - 1, 0, 2, flaeche.height);
  }

  function zeigeProbe() {
    const falz = falte(felder);
    if (!falz) return probe.replaceChildren(L("Mehr als 36 Farben.", "More than 36 colours."));
    const src = bildAdresse({ kante, ...falz });
    probe.replaceChildren(...[kante, 48, 96].map(g => el("img", { src, width: g, height: g, alt: "" })));
  }

  function merke() {
    zurueck.push({ kante, felder: [...felder] });
    if (zurueck.length > 80) zurueck.shift();
    vor = [];
  }

  function spule(von, nach) {
    const stand = von.pop();
    if (!stand) return;
    nach.push({ kante, felder: [...felder] });
    ({ kante, felder } = stand);
    geaendert();
  }

  function geaendert() {
    schmutzig = true;
    male();
    zeigeProbe();
    rechts();
  }

  function setze(ziel, x, y, farbe) {
    if (x < 0 || y < 0 || x >= kante || y >= kante) return;
    ziel[y * kante + x] = farbe;
    if (spiegeln) ziel[y * kante + (kante - 1 - x)] = farbe;
  }

  function strecke(ziel, [ax, ay], [bx, by], farbe) {
    const schritte = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
    for (let i = 0; i <= schritte; i++) setze(ziel, Math.round(ax + ((bx - ax) * i) / schritte), Math.round(ay + ((by - ay) * i) / schritte), farbe);
  }

  function rechteck(ziel, [ax, ay], [bx, by], farbe) {
    for (const ecke of [[[ax, ay], [bx, ay]], [[bx, ay], [bx, by]], [[bx, by], [ax, by]], [[ax, by], [ax, ay]]]) strecke(ziel, ...ecke, farbe);
  }

  function flute(x, y, farbe) {
    const alt = felder[y * kante + x];
    if (alt === farbe) return;
    const offen = [[x, y]];
    while (offen.length) {
      const [px, py] = offen.pop();
      if (px < 0 || py < 0 || px >= kante || py >= kante || felder[py * kante + px] !== alt) continue;
      felder[py * kante + px] = farbe;
      offen.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
    }
  }

  function ortAus(ev) {
    const r = flaeche.getBoundingClientRect();
    return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height].map(v => Math.min(kante - 1, Math.max(0, Math.floor(v * kante))));
  }

  flaeche.addEventListener("contextmenu", ev => ev.preventDefault());
  flaeche.addEventListener("pointerdown", ev => {
    const ort = ortAus(ev);
    const art = ev.button === 2 ? "weg" : werkzeug;
    if (art === "pipette") {
      const treffer = felder[ort[1] * kante + ort[0]];
      if (treffer) { ton = treffer; werkzeug = "stift"; rechts(); }
      return;
    }
    merke();
    if (art === "eimer") { flute(...ort, ton); return geaendert(); }
    flaeche.setPointerCapture(ev.pointerId);
    zug = { art, ab: ort, zuletzt: ort, entwurf: null };
    ziehe(ort);
  });
  function ziehe(ort) {
    if (zug.art === "stift" || zug.art === "weg") {
      strecke(felder, zug.zuletzt, ort, zug.art === "weg" ? null : ton);
      zug.zuletzt = ort;
      return male();
    }
    zug.entwurf = [...felder];
    (zug.art === "linie" ? strecke : rechteck)(zug.entwurf, zug.ab, ort, ton);
    male(zug.entwurf);
  }
  flaeche.addEventListener("pointermove", ev => { if (zug) ziehe(ortAus(ev)); });
  const lasse = () => {
    if (!zug) return;
    if (zug.entwurf) felder = zug.entwurf;
    zug = null;
    geaendert();
  };
  flaeche.addEventListener("pointerup", lasse);
  flaeche.addEventListener("pointercancel", lasse);

  function schiebe(dx, dy) {
    merke();
    felder = felder.map((_, i) => felder[((Math.floor(i / kante) - dy + kante) % kante) * kante + (((i % kante) - dx + kante) % kante)]);
    geaendert();
  }

  function umrande() {
    merke();
    const an = (x, y) => x >= 0 && y >= 0 && x < kante && y < kante && felder[y * kante + x];
    felder = felder.map((f, i) => {
      const x = i % kante, y = Math.floor(i / kante);
      return f || ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => an(x + a, y + b)) ? GRUNDTOENE[0] : null);
    });
    geaendert();
  }

  function wechsleKante(neu) {
    if (neu === kante) return;
    merke();
    const alt = felder, vorher = kante;
    felder = Array.from({ length: neu * neu }, (_, i) => alt[Math.floor((Math.floor(i / neu) * vorher) / neu) * vorher + Math.floor(((i % neu) * vorher) / neu)]);
    kante = neu;
    geaendert();
  }

  async function lies(dateiWahl) {
    const quelle = dateiWahl.files[0];
    if (!quelle) return;
    try {
      const bild = await createImageBitmap(quelle);
      const klein = Object.assign(document.createElement("canvas"), { width: kante, height: kante }).getContext("2d", { willReadFrequently: true });
      const mass = Math.min(kante / bild.width, kante / bild.height);
      klein.imageSmoothingEnabled = mass < 0.5;
      klein.drawImage(bild, (kante - bild.width * mass) / 2, (kante - bild.height * mass) / 2, bild.width * mass, bild.height * mass);
      const roh = klein.getImageData(0, 0, kante, kante).data;
      let neu = null;
      for (let stufe = 1; !neu || new Set(neu.filter(Boolean)).size > GRENZEN.toene; stufe *= 2) {
        neu = Array.from({ length: kante * kante }, (_, i) => (roh[i * 4 + 3] < 128 ? null : "#" + [0, 1, 2].map(k => Math.min(255, Math.round(roh[i * 4 + k] / stufe) * stufe).toString(16).padStart(2, "0")).join("")));
      }
      merke();
      felder = neu;
      geaendert();
    } catch { sag(L("Das Bild ließ sich nicht lesen.", "The image could not be read."), true); }
  }

  function waehle(ding) {
    if (schmutzig && !confirm(L("Ungespeicherte Änderungen verwerfen?", "Discard unsaved changes?"))) return;
    blatt = { ...ding };
    kante = ding.kante || 16;
    felder = ding.punkte ? entfalte(ding) : Array(kante * kante).fill(null);
    zurueck = [];
    vor = [];
    schmutzig = false;
    sag("");
    links();
    male();
    zeigeProbe();
    rechts();
  }

  function vorlage(id) {
    const art = GEGENSTAENDE[id];
    return eigene.find(g => g.id === id) || { id, de: art.de(), en: art.en(), stapel: art.stack };
  }

  const frisches = () => {
    let nr = 1;
    while (eigene.some(g => g.id === "ding_" + nr) || Object.hasOwn(GEGENSTAENDE, "ding_" + nr)) nr++;
    return { id: "ding_" + nr, de: L("Neues Item", "New item"), en: "", stapel: 1, neu: true };
  };

  function links() {
    const ids = [...new Set([...GEGENSTAND_IDS.filter(id => !GEGENSTAENDE[id].schluessel), ...eigene.map(g => g.id)])];
    liste.replaceChildren(
      el("button", { type: "button", onclick: () => waehle(frisches()) }, "+ " + L("Neues Item", "New item")),
      ...ids.map(id => {
        const g = vorlage(id);
        return el("button", { type: "button", className: blatt?.id === id ? "an" : "", onclick: () => waehle(g) }, g.punkte ? el("img", { src: bildAdresse(g), alt: "" }) : el("i"), g.de);
      }));
  }

  function feld(text, name, art = "text") {
    const fest = (name === "id" && !blatt.neu) || (name !== "id" && eingebaut(blatt.id));
    const f = el("input", { type: art, value: blatt[name] ?? "", maxLength: name === "id" ? 24 : 28, min: 1, max: 99, disabled: fest });
    f.addEventListener("input", () => { blatt[name] = f.value; schmutzig = true; });
    return el("label", {}, text, f);
  }

  function rechts() {
    if (!blatt) return;
    const benutzt = [...new Set(felder.filter(Boolean))];
    const toene = [...new Set([...GRUNDTOENE, ...benutzt, ton])];
    const frei = el("input", { type: "color", value: ton });
    frei.addEventListener("change", () => { ton = frei.value; rechts(); });
    const kanal = [1, 3, 5].map((a, i) => {
      const f = el("input", { type: "number", min: 0, max: 255, value: parseInt(ton.slice(a, a + 2), 16), style: "width:100%" });
      f.addEventListener("change", () => {
        const wert = Math.min(255, Math.max(0, Math.round(Number(f.value) || 0))).toString(16).padStart(2, "0");
        ton = ton.slice(0, 1 + i * 2) + wert + ton.slice(3 + i * 2);
        rechts();
      });
      return el("label", { style: "flex:1 1 0" }, "RGB"[i], f);
    });
    const dateiWahl = el("input", { type: "file", accept: "image/png,image/webp,image/gif", hidden: true });
    dateiWahl.addEventListener("change", () => lies(dateiWahl));
    const kn = (text, tun, mehr = {}) => el("button", { type: "button", onclick: tun, ...mehr }, text);
    kasten.replaceChildren(
      el("div", { className: "dingZeile" }, ...WERKZEUGE.map(([id, taste, de, en]) => kn(L(de, en), () => { werkzeug = id; rechts(); }, { className: id === werkzeug ? "an" : "", title: taste.toUpperCase() }))),
      el("div", { className: "dingZeile" },
        kn(L("Spiegeln", "Mirror"), () => { spiegeln = !spiegeln; male(); rechts(); }, { className: spiegeln ? "an" : "", title: "M" }),
        kn(L("Umriss", "Outline"), umrande),
        ...[["←", -1, 0], ["→", 1, 0], ["↑", 0, -1], ["↓", 0, 1]].map(([z, x, y]) => kn(z, () => schiebe(x, y)))),
      el("div", { className: "dingZeile" },
        kn(L("Zurück", "Undo"), () => spule(zurueck, vor), { disabled: !zurueck.length }),
        kn(L("Vor", "Redo"), () => spule(vor, zurueck), { disabled: !vor.length }),
        kn(L("Leeren", "Clear"), () => { merke(); felder = felder.map(() => null); geaendert(); }),
        ...[16, 32].map(g => kn(`${g}px`, () => wechsleKante(g), { className: g === kante ? "an" : "" })),
        kn(L("Bild laden", "Load image"), () => dateiWahl.click()), dateiWahl),
      el("div", { className: "dingTöne" }, ...toene.map(t => kn("", () => { ton = t; if (werkzeug === "weg" || werkzeug === "pipette") werkzeug = "stift"; rechts(); }, { className: t === ton ? "an" : "", style: `background:${t}`, title: t }))),
      frei,
      el("div", { className: "dingZeile" }, ...kanal),
      probe,
      feld("ID", "id"), feld(L("Name (deutsch)", "Name (German)"), "de"), feld(L("Name (englisch)", "Name (English)"), "en"), feld(L("Stapelgröße", "Stack size"), "stapel", "number"),
      el("div", { className: "dingZeile" },
        kn(L("Speichern (Server)", "Save (server)"), () => speichere()),
        kn(L("Ins Inventar", "To inventory"), () => insInventar()),
        kn(L("Löschen", "Delete"), () => loesche(), { disabled: !eigene.some(g => g.id === blatt.id) })));
  }

  function fertigesDing() {
    const falz = falte(felder);
    if (!falz) return sag(L("Höchstens 36 Farben je Item.", "At most 36 colours per item."), true);
    if (!falz.toene.length) return sag(L("Das Bild ist noch leer.", "The image is still empty."), true);
    if (!DINGNAME.test(blatt.id)) return sag(L("ID: 2 bis 24 Zeichen, a-z, 0-9, _ und vorne ein Buchstabe.", "ID: 2 to 24 characters, a-z, 0-9, _, starting with a letter."), true);
    if (blatt.neu && (Object.hasOwn(GEGENSTAENDE, blatt.id) || eigene.some(g => g.id === blatt.id))) return sag(L("Diese ID gibt es schon.", "This ID already exists."), true);
    const { neu, ...rest } = blatt;
    return { ...rest, stapel: Number(blatt.stapel) || 1, kante, ...falz };
  }

  async function veroeffentliche(naechste, danach) {
    const sauber = bereinigeWelt({ ...(welt() || leereWelt()), gegenstaende: naechste });
    if (!sauber) return sag(L("Die Karte ist ungültig.", "The map is invalid."), true);
    sag(L("Speichere …", "Saving …"));
    try {
      await sichern(sauber);
      eigene = sauber.gegenstaende || [];
      schmutzig = false;
      danach();
    } catch (e) { sag(e?.message || String(e), true); }
  }

  function speichere() {
    const ding = fertigesDing();
    if (!ding) return;
    const stelle = eigene.findIndex(g => g.id === ding.id);
    if (stelle < 0 && eigene.length >= GRENZEN.dinge) return sag(L("Grenze von 60 Items erreicht.", "Limit of 60 items reached."), true);
    const naechste = stelle < 0 ? [...eigene, ding] : eigene.map((g, i) => (i === stelle ? ding : g));
    veroeffentliche(naechste, () => { waehle(ding); sag(L("Gespeichert. Andere sehen es nach dem Neuladen.", "Saved. Others see it after reloading.")); });
  }

  function insInventar() {
    const ding = eigene.find(g => g.id === blatt.id) || (eingebaut(blatt.id) ? blatt : null);
    if (!ding || schmutzig) return sag(L("Erst speichern.", "Save first."), true);
    sag(nimm(ding) ? L("Ins Inventar gelegt.", "Added to inventory.") : L("Das Inventar ist voll.", "The inventory is full."));
  }

  function loesche() {
    if (!confirm(L(`„${blatt.de}“ für alle löschen?`, `Delete "${blatt.de}" for everyone?`))) return;
    veroeffentliche(eigene.filter(g => g.id !== blatt.id), () => { blatt = null; waehle(frisches()); sag(L("Gelöscht (wirkt nach dem Neuladen).", "Deleted (applies after reloading).")); });
  }

  function taste(ev) {
    if (!seite.isConnected) return;
    ev.stopImmediatePropagation();
    if (ev.type !== "keydown" || ev.target.closest?.("input")) return;
    const k = ev.key.toLowerCase();
    if (ev.ctrlKey || ev.metaKey) {
      if (k === "z" || k === "y") { ev.preventDefault(); k === "y" || ev.shiftKey ? spule(vor, zurueck) : spule(zurueck, vor); }
      return;
    }
    if (k === "escape") return schliesse();
    if (k === "m") spiegeln = !spiegeln;
    else werkzeug = WERKZEUGE.find(w => w[1] === k)?.[0] || werkzeug;
    male();
    rechts();
  }
  addEventListener("keydown", taste, true);
  addEventListener("keyup", taste, true);

  function oeffne() {
    eigene = [...(welt()?.gegenstaende || [])];
    blatt = null;
    schmutzig = false;
    document.body.append(seite);
    waehle(eigene[0] || frisches());
  }

  function schliesse() {
    if (schmutzig && !confirm(L("Ungespeicherte Änderungen verwerfen?", "Discard unsaved changes?"))) return;
    seite.remove();
    zu();
  }

  return { oeffne, offen: () => seite.isConnected };
}
