import * as THREE from "three";
import { imUmriss } from "./weltplatz.js";

const L = (de, en) => (window.WG ? WG.L(de, en) : de);

const PINSEL = [
  ["heben", "Heben", "Raise"],
  ["senken", "Senken", "Lower"],
  ["glatt", "Glätten", "Smooth"],
  ["eben", "Ebnen", "Flatten"],
  ["rau", "Aufrauen", "Roughen"],
  ["rampe", "Rampe", "Ramp"],
  ["urform", "Urform", "Restore"]
];

const weich = t => t * t * (3 - 2 * t);
const streu = (a, b) => { const w = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return w - Math.floor(w); };
function korn(x, z, weite) {
  const gx = x / weite, gz = z / weite, ix = Math.floor(gx), iz = Math.floor(gz), u = weich(gx - ix), v = weich(gz - iz);
  const oben = streu(ix, iz) * (1 - u) + streu(ix + 1, iz) * u, unten = streu(ix, iz + 1) * (1 - u) + streu(ix + 1, iz + 1) * u;
  return (oben * (1 - v) + unten * v) * 2 - 1;
}

export function erzeugeGelaendeWerkzeug({ el, regler, d, netz, hoehe, melde, geaendert }) {
  const wahl = { art: "heben", weite: 70, kraft: 0.5, kern: 0.3, ziel: null, fest: false };
  const zurueckStapel = [], vorStapel = [];
  let strich = null, anker = null, neuBauen = () => {};

  const ringe = new THREE.Group();
  const kreis = farbe => {
    const l = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(96 * 3), 3)), new THREE.LineBasicMaterial({ color: farbe, depthTest: false, transparent: true }));
    l.renderOrder = 12;
    l.frustumCulled = false;
    ringe.add(l);
    return l;
  };
  const aussen = kreis("#ffffff"), innen = kreis("#ffd24a");
  const faden = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: "#7dffa8", depthTest: false }));
  faden.renderOrder = 12;
  faden.frustumCulled = false;
  ringe.add(faden);

  function lege(linie, x, z, r) {
    const feld = linie.geometry.attributes.position;
    for (let i = 0; i < 96; i++) {
      const w = (i / 96) * Math.PI * 2, px = x + Math.cos(w) * r, pz = z + Math.sin(w) * r;
      feld.setXYZ(i, px, hoehe(px, pz) + 0.35, pz);
    }
    feld.needsUpdate = true;
  }

  function fenster(x0, x1, z0, z1) {
    const rand = v => Math.min(d.n - 1, Math.max(0, v));
    return [rand(Math.ceil((x0 - d.x0) / d.schritt)), rand(Math.floor((x1 - d.x0) / d.schritt)), rand(Math.ceil((z0 - d.z0) / d.schritt)), rand(Math.floor((z1 - d.z0) / d.schritt))];
  }

  function jedeZelle(f, tun) {
    for (let ix = f[0]; ix <= f[1]; ix++) for (let iz = f[2]; iz <= f[3]; iz++) tun(ix * d.n + iz, d.x0 + ix * d.schritt, d.z0 + iz * d.schritt, ix, iz);
  }

  function merke(k) {
    if (!strich.alt.has(k)) strich.alt.set(k, d.h[k]);
  }

  function erweitere(f) {
    const s = strich.feld;
    strich.feld = s ? [Math.min(s[0], f[0]), Math.max(s[1], f[1]), Math.min(s[2], f[2]), Math.max(s[3], f[3])] : f;
    netz.frisch(...f);
  }

  const abfall = anteil => (anteil <= wahl.kern ? 1 : weich(1 - (anteil - wahl.kern) / (1 - wahl.kern)));

  function tupfe(ort, dt) {
    const r = wahl.weite, f = fenster(ort.x - r, ort.x + r, ort.z - r, ort.z + r);
    const vorher = wahl.art === "glatt" ? Float32Array.from(d.h) : null;
    const schub = wahl.kraft * 22 * dt, zug = Math.min(1, wahl.kraft * 9 * dt);
    jedeZelle(f, (k, x, z, ix, iz) => {
      const weit = Math.hypot(x - ort.x, z - ort.z) / r;
      if (weit >= 1) return;
      const g = abfall(weit), h = d.h[k];
      let neu = h;
      if (wahl.art === "heben") neu = h + schub * g;
      else if (wahl.art === "senken") neu = h - schub * g;
      else if (wahl.art === "eben") neu = h + (strich.ziel - h) * zug * g;
      else if (wahl.art === "urform") neu = h + (d.basis[k] - h) * zug * g;
      else if (wahl.art === "rau") neu = h + (korn(x, z, 47) + 0.5 * korn(x, z, 21)) * schub * 0.7 * g;
      else {
        let summe = 0, zahl = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const jx = ix + a, jz = iz + b;
          if (jx < 0 || jz < 0 || jx >= d.n || jz >= d.n) continue;
          summe += vorher[jx * d.n + jz];
          zahl++;
        }
        neu = h + (summe / zahl - h) * zug * g;
      }
      neu = Math.min(1400, Math.max(-16, neu));
      if (neu === h) return;
      merke(k);
      d.h[k] = neu;
    });
    erweitere(f);
  }

  function rampe(a, b) {
    const r = wahl.weite, dx = b.x - a.x, dz = b.z - a.z, quad = dx * dx + dz * dz;
    if (quad < 100) return melde(L("Die beiden Punkte liegen zu nah beieinander.", "The two points are too close."), true);
    const ha = hoehe(a.x, a.z), hb = hoehe(b.x, b.z);
    const f = fenster(Math.min(a.x, b.x) - r, Math.max(a.x, b.x) + r, Math.min(a.z, b.z) - r, Math.max(a.z, b.z) + r);
    strich = { alt: new Map(), feld: null };
    jedeZelle(f, (k, x, z) => {
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / quad));
      const quer = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) / r;
      if (quer >= 1) return;
      merke(k);
      d.h[k] += (ha + (hb - ha) * t - d.h[k]) * abfall(quer);
    });
    erweitere(f);
    schliesseStrich();
  }

  function schliesseStrich() {
    if (!strich) return;
    if (strich.alt.size) {
      zurueckStapel.push({ feld: strich.feld, werte: [...strich.alt].map(([k, alt]) => [k, alt, d.h[k]]) });
      if (zurueckStapel.length > 60) zurueckStapel.shift();
      vorStapel.length = 0;
      netz.huelle();
      geaendert();
    }
    strich = null;
    neuBauen();
  }

  function spule(von, nach, spalte) {
    const schrittDaten = von.pop();
    if (!schrittDaten) return false;
    for (const w of schrittDaten.werte) d.h[w[0]] = w[spalte];
    netz.frisch(...schrittDaten.feld);
    netz.huelle();
    nach.push(schrittDaten);
    geaendert();
    neuBauen();
    return true;
  }

  return {
    ringe,
    malt: () => !!strich,
    druecke(ort) {
      if (!ort) return;
      if (wahl.art === "rampe") {
        if (!anker) { anker = ort; return melde(L("Anfang gesetzt. Jetzt das Ende anklicken.", "Start set. Now click the end.")); }
        rampe(anker, ort);
        anker = null;
        faden.geometry.setFromPoints([]);
        return;
      }
      if (wahl.fest && wahl.art === "eben") wahl.ziel ??= ort.y;
      strich = { alt: new Map(), feld: null, ziel: wahl.fest && wahl.ziel !== null ? wahl.ziel : ort.y };
    },
    halte(ort, dt) { if (strich && ort) tupfe(ort, Math.min(dt, 0.06)); },
    lasse: schliesseStrich,
    zeige(ort) {
      ringe.visible = !!ort;
      if (!ort) return;
      lege(aussen, ort.x, ort.z, wahl.weite);
      lege(innen, ort.x, ort.z, Math.max(1, wahl.weite * wahl.kern));
      if (anker) faden.geometry.setFromPoints([new THREE.Vector3(anker.x, hoehe(anker.x, anker.z) + 1, anker.z), new THREE.Vector3(ort.x, ort.y + 1, ort.z)]);
      melde(`${L("Höhe", "Height")} ${ort.y.toFixed(1)} m`);
    },
    zurueck: () => spule(zurueckStapel, vorStapel, 1),
    vor: () => spule(vorStapel, zurueckStapel, 2),
    hebeAus(see, tiefe) {
      const xs = see.p.map(q => q[0]), zs = see.p.map(q => q[1]);
      const rand = d.schritt * 1.5;
      const f = fenster(Math.min(...xs) - rand, Math.max(...xs) + rand, Math.min(...zs) - rand, Math.max(...zs) + rand);
      strich = { alt: new Map(), feld: null };
      jedeZelle(f, (k, x, z) => {
        if (!imUmriss(see.p, x, z)) return;
        const sohle = Math.max(-16, see.y - tiefe);
        if (d.h[k] <= sohle) return;
        merke(k);
        d.h[k] = sohle;
      });
      if (!strich.alt.size) melde(L("Hier ist nichts auszuheben (oder der Umriss ist kleiner als eine Zelle von 16 m).", "Nothing to dig here (or the outline is smaller than one 16 m cell)."), true);
      erweitere(f);
      schliesseStrich();
    },
    taste(k) {
      const nr = Number(k) - 1;
      if (PINSEL[nr]) { wahl.art = PINSEL[nr][0]; anker = null; }
      else if (k === "+" || k === "]") wahl.weite = Math.min(400, Math.round(wahl.weite * 1.2));
      else if (k === "-" || k === "[") wahl.weite = Math.max(18, Math.round(wahl.weite / 1.2));
      else return false;
      neuBauen();
      return true;
    },
    tafel(ziel, nachbauen) {
      neuBauen = nachbauen;
      ziel.append(
        el("h3", {}, L("Gelände", "Terrain")),
        el("div", { class: "dekoWahl" }, ...PINSEL.map(([id, de, en], i) => el("button", { type: "button", class: id === wahl.art ? "an" : "", onclick: () => { wahl.art = id; anker = null; faden.geometry.setFromPoints([]); neuBauen(); } }, `${i + 1} ${L(de, en)}`))),
        regler(L("Radius (m)", "Radius (m)"), wahl.weite, 18, 400, 1, v => { wahl.weite = v; }),
        regler(L("Stärke", "Strength"), wahl.kraft, 0.05, 2, 0.05, v => { wahl.kraft = v; }),
        regler(L("harter Kern", "Hard core"), wahl.kern, 0, 0.95, 0.05, v => { wahl.kern = v; }));
      if (wahl.art === "eben") {
        ziel.append(el("button", { type: "button", class: wahl.fest ? "an" : "", onclick: () => { wahl.fest = !wahl.fest; wahl.ziel = null; neuBauen(); } }, L("Zielhöhe festhalten", "Lock target height")));
        if (wahl.fest) ziel.append(regler(L("Zielhöhe (m)", "Target (m)"), Math.round(wahl.ziel ?? 0), -16, 600, 1, v => { wahl.ziel = v; }));
      }
      ziel.append(
        el("div", { class: "dekoWahl" },
          el("button", { type: "button", disabled: !zurueckStapel.length, onclick: () => this.zurueck() }, L("Rückgängig", "Undo")),
          el("button", { type: "button", disabled: !vorStapel.length, onclick: () => this.vor() }, L("Wiederholen", "Redo"))),
        el("div", { class: "hilfe" }, wahl.art === "rampe"
          ? L("Anfang und Ende anklicken. Die Breite ist der doppelte Radius.", "Click start and end. The width is twice the radius.")
          : L("Linke Maustaste halten zum Formen. 1 bis 7 wählt den Pinsel, + und - den Radius, Strg+Z / Strg+Y. Raster 16 m. Bäume, Straßen und Kollision folgen nach dem Speichern.", "Hold left mouse to shape. 1 to 7 picks the brush, + and - the radius, Ctrl+Z / Ctrl+Y. 16 m grid. Trees, roads and collision follow after saving.")));
    },
    verlasse() { anker = null; faden.geometry.setFromPoints([]); schliesseStrich(); }
  };
}
