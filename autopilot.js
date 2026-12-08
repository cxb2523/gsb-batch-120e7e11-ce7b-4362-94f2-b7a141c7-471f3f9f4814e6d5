import { teilAchse } from "./bau.js";
import { dockSchritt } from "./docks.js";
import { hoehe, basisHoehe, bodenUnter, lage, ABFLUG, SPRUNG_LOHNT } from "./weltraum.js";
import { quatRot, sitzKoerper, fahrzeugMasse, schwereAn } from "./physik.js";

export const FREIE_ARTEN = ["halten", "anhalten", "ausrichten", "docken"];
export const PACK_ARTEN = ["ziel", "folgen", "route", "programm"];
export const FOLGE_ABSTAND = 14;
export const SCHRITT_AKTIONEN = ["steigen", "kurs", "ziel", "bremsen", "warten", "taste"];
export const SCHRITT_BIS = ["hoehe", "abstand", "tempo", "zeit"];
export const MAX_SCHRITTE = 20;

const klemm = (x, a = -1, b = 1) => (x < a ? a : x > b ? b : x);
const plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mal = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const punkt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const betrag = a => Math.hypot(a[0], a[1], a[2]);
const einheit = a => { const l = betrag(a); return l > 1e-6 ? mal(a, 1 / l) : [0, 0, 0]; };

export const GENAU = 1.2;
export const kursAus = r => ((Math.atan2(r[0], -r[2]) * 180) / Math.PI + 360) % 360;
export const richtungAus = grad => [Math.sin((grad * Math.PI) / 180), 0, -Math.cos((grad * Math.PI) / 180)];

const heil = (veh, i) => !veh.zerstoert.has(i) && (!veh.angetrieben.size || veh.angetrieben.has(veh.ana.bodyOf[i]));

export const autopilotTeile = veh => veh.plan.parts.map((p, i) => i).filter(i => veh.plan.parts[i].t === "autopilot" && heil(veh, i));
export const hatAutopilot = veh => autopilotTeile(veh).length > 0;

export const REGLER_STANDARD = { fm: "auto", fl: [], rad: true, tw: true, fw: true, regler: 1, daempf: 1, neig: 25, quer: 35 };

export function einstellung(veh, index) {
  const i = index ?? autopilotTeile(veh)[0];
  return { ...REGLER_STANDARD, ...(veh.plan.parts[i]?.k || {}) };
}

export const flaechenSchluessel = p => `${p.k?.plus || ""},${p.k?.minus || ""}`;

export function steuerKanaele(veh, cfg) {
  const aus = { nick: [new Set(), new Set()], roll: [new Set(), new Set()], gier: [new Set(), new Set()] };
  const setze = (kanal, seite, taste) => { if (taste) aus[kanal]?.[seite].add(taste); };
  veh.plan.parts.forEach((p, i) => {
    if (p.t !== "steuerflaeche" || !heil(veh, i) || cfg.fm === "keine") return;
    if (cfg.fm === "wahl" && !cfg.fl.includes(flaechenSchluessel(p))) return;
    setze(p.k.kanal, 0, p.k.plus);
    setze(p.k.kanal, 1, p.k.minus);
  });
  for (const [kanal, a, b] of [["nick", "np", "nm"], ["roll", "rp", "rm"], ["gier", "gp", "gm"]]) {
    setze(kanal, 0, cfg[a]);
    setze(kanal, 1, cfg[b]);
  }
  const da = k => aus[k][0].size + aus[k][1].size > 0;
  return { ...aus, hatNick: da("nick"), hatRoll: da("roll"), hatGier: da("gier") };
}

export function triebwerke(veh) {
  let summe = [0, 0, 0];
  const tasten = [], hebel = [];
  veh.plan.parts.forEach((p, i) => {
    if (!["duese", "rakete", "propeller"].includes(p.t) || veh.zerstoert.has(i)) return;
    if (veh.angetrieben.size && !veh.angetrieben.has(veh.ana.bodyOf[i])) return;
    const kn = p.k?.schub ?? (p.t === "rakete" ? 14 : 4);
    summe = plus(summe, mal(teilAchse(p), -kn * 1000));
    if (p.t === "propeller") hebel.push({ i, auf: p.k.plus, ab: p.k.minus });
    else tasten.push(p.k.taste);
  });
  return { achse: einheit(summe), kraft: betrag(summe), tasten, hebel };
}

export function lies(veh) {
  const rb = sitzKoerper(veh).rb;
  const t = rb.translation(), q = rb.rotation(), l = rb.linvel();
  const v = [l.x, l.y, l.z];
  return { ort: [t.x, t.y, t.z], v, q, tempo: betrag(v) };
}

export function drehZu(soll, q, wendig) {
  let d = malQ([soll.x, soll.y, soll.z, soll.w], [-q.x, -q.y, -q.z, q.w]);
  if (d[3] < 0) d = d.map(v => -v);
  const sinus = Math.hypot(d[0], d[1], d[2]);
  if (sinus < 1e-6) return [0, 0, 0];
  return mal([d[0], d[1], d[2]], Math.min(1.5 * wendig, 4.8 * Math.atan2(sinus, d[3]) * wendig) / sinus);
}

function drehungAus(f, u) {
  const r = einheit(kreuz(f, u)), o = kreuz(r, f);
  const m = [r[0], o[0], -f[0], r[1], o[1], -f[1], r[2], o[2], -f[2]];
  const spur = m[0] + m[4] + m[8];
  if (spur > 0) { const s = Math.sqrt(spur + 1) * 2; return [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; }
  if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; return [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; return [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
  const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
  return [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s];
}

const malQ = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
];

export function drehTempo(veh, q, f, u, wendig) {
  const eigen = veh.vorwaerts, grund = drehungAus(eigen, [0, 1, 0]);
  const soll = malQ(drehungAus(f, u), [-grund[0], -grund[1], -grund[2], grund[3]]);
  let d = malQ(soll, [-q.x, -q.y, -q.z, q.w]);
  if (d[3] < 0) d = d.map(v => -v);
  const sinus = Math.hypot(d[0], d[1], d[2]);
  if (sinus < 1e-6) return [0, 0, 0];
  const winkel = 2 * Math.atan2(sinus, d[3]);
  return mal([d[0], d[1], d[2]], Math.min(1.7 * wendig, winkel * 2.4 * wendig) / sinus);
}

function amBoden(veh) {
  return veh.bodies.some(b => b.vc && b.raeder.some(r => r.antrieb && b.vc.wheelIsInContact(r.w)));
}

export function erzeugeAutopilot(index) {
  const ap = {
    an: false, art: "halten",
    halte: { kurs: true, tempo: false, hoehe: false },
    soll: { kurs: 0, tempo: 20, hoehe: 100 },
    ziel: null, route: [], routeNr: 0, programm: [], schritt: 0, schrittZeit: 0,
    lage: "oben", meldung: "", ankunft: false
  };
  let ladung = 0, tastenAlt = false;
  const takte = { nick: 0, roll: 0, gier: 0 };
  let bahnV = null, gesetzt = null, fuehrung = null, bug = null, sitzt = null, haltung = null;

  function schaue(veh, z, f, u, cfg, kanaele, aus) {
    const w = drehTempo(veh, z.q, f, u, cfg.regler);
    const vor = quatRot(z.q, veh.vorwaerts), hoch = quatRot(z.q, [0, 1, 0]), rechts = kreuz(vor, hoch);
    const befehle = { nick: klemm(punkt(w, rechts) * 1.8), roll: klemm(punkt(w, vor) * 1.4), gier: klemm(-punkt(w, hoch) * 2.2) };
    veh.plan.parts.forEach((p, i) => {
      if (p.t !== "steuerflaeche" || !heil(veh, i) || cfg.fm === "keine") return;
      if (cfg.fm === "wahl" && !cfg.fl.includes(flaechenSchluessel(p))) return;
      aus.ruder.set(i, befehle[p.k.kanal] ?? 0);
    });
    for (const [k, a, b] of [["nick", "np", "nm"], ["roll", "rp", "rm"], ["gier", "gp", "gm"]]) {
      takte[k] = klemm(takte[k] + befehle[k], -1.5, 1.5);
      if (Math.abs(takte[k]) < 1 - 1e-9) continue;
      const taste = cfg[takte[k] > 0 ? a : b];
      if (taste) aus.tasten.add(taste);
      takte[k] -= Math.sign(takte[k]);
    }
    return w;
  }

  function triebwerkZeigen(veh, anteil, schubwerk, aus) {
    aus.gas = anteil;
    for (const h of schubwerk.hebel) {
      const stand = veh.hebel.get(h.i) ?? 0;
      if (stand < anteil - 0.04) aus.tasten.add(h.auf);
      else if (stand > anteil + 0.04) aus.tasten.add(h.ab);
    }
    ladung = Math.min(1.5, ladung + anteil);
    if (ladung >= 1 - 1e-9) {
      ladung -= 1;
      for (const t of schubwerk.tasten) aus.tasten.add(t);
    }
  }

  function bahn(veh, z, wunschV, schubwerk, segelt, cfg, kanaele, aus) {
    const kraft = schubwerk.kraft / Math.max(1, fahrzeugMasse(veh));
    const vermag = Math.max(5, kraft) * cfg.regler;
    let ziel = wunschV;
    const quer = Math.hypot(ziel[0], ziel[2]);
    if (segelt && quer > 0.5 && quer < 32) ziel = [(ziel[0] / quer) * 32, ziel[1], (ziel[2] / quer) * 32];
    let a = mal(minus(ziel, bahnV || z.v), 3.2);
    if (betrag(a) > vermag) a = mal(einheit(a), vermag);
    const vor = quatRot(z.q, veh.vorwaerts);
    const flach = einheit([vor[0], 0, vor[2]]);
    if (Math.hypot(ziel[0], ziel[2]) > (segelt ? 2 : 7)) bug = einheit([ziel[0], 0, ziel[2]]);
    bug ??= betrag(flach) ? flach : [0, 0, -1];
    const lauf = bug;
    const neig = (cfg.neig * Math.PI) / 180;
    let f, u = [0, 1, 0];
    if (segelt) {
      const v = bahnV || z.v, schnell = betrag(v);
      const steig = klemm(schnell > 3 ? Math.asin(klemm(v[1] / schnell)) : 0, -neig, neig);
      const dreh = klemm(((((kursAus(lauf) - kursAus(flach) + 540) % 360) - 180) * Math.PI) / 180 * 0.8, -0.5, 0.5);
      const bogen = (kursAus(flach) + (klemm(dreh * 2.2, -1, 1) * 180) / Math.PI * 0.6 + 360) % 360;
      const nase = Math.abs(dreh) > 0.05 ? richtungAus(bogen) : lauf;
      f = [nase[0] * Math.cos(steig), Math.sin(steig), nase[2] * Math.cos(steig)];
      const grenze = (cfg.quer * Math.PI) / 180;
      const schraeg = klemm(Math.atan((Math.max(20, Math.min(schnell, 90)) * dreh) / 9.81), -grenze, grenze);
      const rechts = einheit(kreuz(f, [0, 1, 0])), oben = kreuz(rechts, f);
      u = plus(mal(oben, Math.cos(schraeg)), mal(rechts, Math.sin(schraeg)));
    } else {
      const schub = [a[0], Math.max(9.81, a[1] + 9.81), a[2]];
      const seit = Math.hypot(schub[0], schub[2]);
      const kipp = Math.min(neig, Math.atan2(seit, schub[1]));
      if (seit > 1e-3) u = [(schub[0] / seit) * Math.sin(kipp), Math.cos(kipp), (schub[2] / seit) * Math.sin(kipp)];
      f = einheit(minus(lauf, mal(u, punkt(lauf, u))));
    }
    const w = haltung ? drehZu(haltung, z.q, cfg.regler) : schaue(veh, z, f, u, cfg, kanaele, aus);
    const g = 9.81 * schwereAn({ x: z.ort[0], y: z.ort[1], z: z.ort[2] });
    const last = betrag(plus(a, [0, g, 0]));
    triebwerkZeigen(veh, klemm(last / Math.max(kraft, 0.1), 0, 1), schubwerk, aus);
    fuehrung = { a, w, g };
  }

  function fahren(veh, z, wunschV, aus) {
    const vor = quatRot(z.q, veh.vorwaerts);
    const soll = Math.hypot(wunschV[0], wunschV[2]);
    const vorn = punkt(z.v, einheit([vor[0], 0, vor[2]]));
    aus.gas = klemm((soll - vorn) * 0.25 + (soll > 0.5 ? 0.15 : 0));
    aus.bremse = soll < 0.5 && z.tempo > 0.3;
    if (aus.bremse) aus.gas = 0;
    if (soll > 0.5) {
      const fehler = Math.atan2(vor[0] * wunschV[2] - vor[2] * wunschV[0], vor[0] * wunschV[0] + vor[2] * wunschV[2]);
      aus.lenk = klemm(fehler * 1.6);
    }
  }

  function andocken(veh) {
    const s = dockSchritt(veh, ap.ziel?.eigen, ap.ziel?.dock?.());
    if (!s) { ap.stoppe("Dock nicht erreichbar"); return null; }
    ap.meldung = `${ap.ziel.name || "Dock"} · ${s.abstand < 20 ? s.abstand.toFixed(1) : Math.round(s.abstand)} m`;
    sitzt = s.rasten;
    haltung = s.dreh;
    if (s.fest) ap.angedockt = true;
    return s.wunsch;
  }

  function anflug(veh, z, ziel, schubwerk, radius, durch, boden) {
    const weg = minus([ziel.x, ziel.h ?? z.ort[1], ziel.z], z.ort);
    const dist = betrag(weg);
    const brems = boden ? 5 : Math.max(5, schubwerk.kraft / Math.max(1, fahrzeugMasse(veh)));
    const deckel = ap.soll.tempo > 0 ? ap.soll.tempo : boden ? 30 : Infinity;
    const rest = Math.max(0, dist - radius * 0.5);
    let tempo;
    if (durch) tempo = Math.min(deckel, Math.sqrt(2 * brems * (dist + 200)));
    else if (boden) tempo = dist < radius * 0.5 ? 0 : Math.min(deckel, Math.sqrt(2 * brems * 0.45 * rest), rest * 0.5 + 1);
    else tempo = dist < 0.05 ? 0 : Math.min(deckel, Math.sqrt(2 * brems * 0.4 * dist), dist * 0.75);
    return { wunsch: mal(einheit(weg), tempo), dist };
  }

  function wunsch(veh, z, schubwerk, boden, dt) {
    const vorn = quatRot(z.q, veh.vorwaerts);
    const reise = () => {
      const richtung = ap.halte.kurs ? richtungAus(ap.soll.kurs) : einheit([z.v[0] || vorn[0], 0, z.v[2] || vorn[2]]);
      const tempo = ap.halte.tempo ? ap.soll.tempo : Math.hypot(z.v[0], z.v[2]);
      const steig = ap.halte.hoehe ? (ap.soll.hoehe - hoehe(z.ort[1])) * 0.25 : boden ? 0 : z.v[1];
      return [richtung[0] * tempo, steig, richtung[2] * tempo];
    };
    ap.hoeheZiel = ap.halte.hoehe ? ap.soll.hoehe + basisHoehe() : ap.hoeheAlt;
    if (ap.art === "halten") return reise();
    if (ap.art === "anhalten") return [0, 0, 0];
    if (ap.art === "folgen") return folgen(z, boden);
    if (ap.art === "docken") return andocken(veh);
    if (ap.art === "ziel" && ap.ziel) {
      const { welt: dort, orbit, sprung } = ap.ziel;
      const weitWeg = sprung && Math.hypot(sprung.x - lage.ax - z.ort[0], sprung.hoehe - hoehe(z.ort[1]), sprung.z - lage.az - z.ort[2]) > SPRUNG_LOHNT;
      if (dort && (dort !== lage.welt || weitWeg || (orbit !== undefined && Math.abs(orbit - hoehe(z.ort[1])) > SPRUNG_LOHNT))) {
        ap.reiseWunsch = sprung ? { welt: dort, hoehe: sprung.hoehe, ort: { x: sprung.x, z: sprung.z } } : { welt: dort, hoehe: orbit };
        ap.meldung = "Steigt auf, dann startet der Reiseantrieb";
        const ab = ABFLUG[lage.welt === "erde" ? "erde" : "fremd"] + 1500;
        if (hoehe(z.ort[1]) >= ab - 1500) return [0, 0, 0];
        ap.hoeheZiel = ab + basisHoehe();
        return anflug(veh, z, { x: z.ort[0], z: z.ort[2], h: ap.hoeheZiel }, schubwerk, 5, true, false).wunsch;
      }
      const hin = { ...ap.ziel, ...ap.ziel.live?.(z.ort) };
      if (orbit !== undefined) hin.h = orbit + basisHoehe();
      ap.hoeheZiel = hin.h ?? ap.hoeheAlt;
      const radius = hin.radius ?? (boden ? 14 : 45);
      const a = anflug(veh, z, hin, schubwerk, radius, !!hin.durch, boden);
      ap.meldung = `${hin.name || "Ziel"} · ${a.dist < 20 ? a.dist.toFixed(1) : Math.round(a.dist)} m`;
      const da = boden ? a.dist < radius && z.tempo < 4 : a.dist < GENAU && z.tempo < 0.8;
      ap.ankunft = !hin.durch && !hin.zwischen && da;
      sitzt = !boden && !hin.durch && !hin.zwischen && !ap.ziel.landen && a.dist < 0.6 ? [hin.x - z.ort[0], hin.h - z.ort[1], hin.z - z.ort[2]] : null;
      if (ap.ziel.landen && !boden && a.dist < 4 && z.tempo < 1.2) ap.aufgesetzt = true;
      return a.wunsch;
    }
    if (ap.art === "route" && ap.route.length) {
      const nr = Math.min(ap.routeNr, ap.route.length - 1), p = ap.route[nr];
      const letzter = nr === ap.route.length - 1, radius = boden ? 16 : 90;
      ap.hoeheZiel = p.h;
      const a = anflug(veh, z, p, schubwerk, radius, !letzter, boden);
      ap.meldung = `${nr + 1}/${ap.route.length} ${p.name || ""} · ${Math.round(a.dist)} m`;
      if (!letzter && a.dist < radius) ap.routeNr++;
      ap.ankunft = letzter && a.dist < radius && z.tempo < 4;
      return a.wunsch;
    }
    if (ap.art === "programm") return programm(veh, z, schubwerk, boden, dt);
    return null;
  }

  function folgen(z, boden) {
    const wen = ap.ziel?.live?.(z.ort);
    if (!wen) { ap.meldung = "Mitspieler nicht mehr da"; return [0, 0, 0]; }
    const dx = wen.x - z.ort[0], dz = wen.z - z.ort[2], weit = Math.hypot(dx, dz);
    ap.meldung = `${ap.ziel.name || "Ziel"} · ${Math.round(weit)} m`;
    if (!boden) return [0, 0, 0];
    const deckel = ap.soll.tempo > 0 ? ap.soll.tempo : 45;
    const tempo = weit <= FOLGE_ABSTAND ? 0 : Math.min(deckel, (weit - FOLGE_ABSTAND) * 0.6 + 1.5);
    return [(dx / weit) * tempo || 0, 0, (dz / weit) * tempo || 0];
  }

  function programm(veh, z, schubwerk, boden, dt) {
    const s = ap.programm[ap.schritt];
    if (!s) {
      ap.meldung = "Programm fertig";
      ap.ankunft = true;
      return [0, 0, 0];
    }
    ap.schrittZeit += dt;
    ap.hoeheZiel = s.ziel?.h ?? (s.aktion === "steigen" ? (s.bis === "hoehe" ? s.grenze + 15 + basisHoehe() : z.ort[1] + 80) : ap.hoeheAlt);
    ap.meldung = `Schritt ${ap.schritt + 1}/${ap.programm.length}`;
    let aus = z.v.slice(), dist = Infinity;
    if (s.aktion === "steigen") aus = [0, Math.max(5, s.wert || 100), 0];
    else if (s.aktion === "kurs") aus = mal(richtungAus(s.wert || 0), ap.soll.tempo);
    else if (s.aktion === "bremsen" || s.aktion === "warten") aus = [0, 0, 0];
    const fremd = s.ziel?.welt && s.ziel.welt !== lage.welt;
    if (fremd) {
      ap.reiseWunsch = s.ziel.welt;
      aus = [0, z.ort[1] - basisHoehe() < 110000 ? 600 : 0, 0];
    } else if (s.ziel) {
      const hin = s.ziel.welt && s.ziel.welt !== "erde" ? { ...s.ziel, h: bodenUnter({ x: z.ort[0], z: z.ort[2] }) + 3, x: z.ort[0], z: z.ort[2] } : s.ziel;
      const a = anflug(veh, z, hin, schubwerk, boden ? 14 : 45, false, boden);
      dist = a.dist;
      if (s.aktion === "ziel") aus = a.wunsch;
    }
    const fertig = s.aktion === "taste" ? ap.schrittZeit > 0.25
      : s.bis === "hoehe" ? hoehe(z.ort[1]) >= s.grenze
        : s.bis === "abstand" ? dist <= s.grenze
          : s.bis === "tempo" ? z.tempo <= s.grenze
            : ap.schrittZeit >= s.grenze;
    if (fertig) { ap.schritt++; ap.schrittZeit = 0; }
    return aus;
  }

  return Object.assign(ap, {
    starte(art) {
      Object.assign(ap, { an: true, art, schritt: 0, schrittZeit: 0, routeNr: 0, ankunft: false, meldung: "", hoeheAlt: null });
      ladung = 0;
      takte.nick = takte.roll = takte.gier = 0;
      bahnV = gesetzt = fuehrung = bug = null;
      ap.aufgesetzt = ap.angedockt = false;
    },
    stoppe(grund = "") { ap.an = false; ap.meldung = grund; bahnV = fuehrung = null; },
    verschiebe([dx, dy, dz]) {
      if (ap.ziel) ap.ziel = { ...ap.ziel, x: ap.ziel.x + dx, z: ap.ziel.z + dz, h: ap.ziel.h + dy };
      if (Number.isFinite(ap.hoeheAlt)) ap.hoeheAlt += dy;
      bahnV = gesetzt = null;
    },
    fuehre(veh, dt) {
      if (!ap.an || !fuehrung || !veh) return;
      const { a, w, g, setz } = fuehrung;
      const rb = sitzKoerper(veh).rb, t = rb.worldCom(), l = rb.linvel();
      if (a) {
        if (!bahnV || (gesetzt && Math.hypot(l.x - gesetzt[0], l.y - gesetzt[1], l.z - gesetzt[2]) > 18)) bahnV = [l.x, l.y, l.z];
        bahnV = plus(bahnV, mal(a, dt));
        if (setz && betrag(bahnV) < 0.8) {
          const rutsch = betrag(setz) < 0.05 ? setz : mal(setz, Math.min(1, dt * 4));
          for (const b of veh.bodies) {
            const o = b.rb.translation();
            b.rb.setTranslation({ x: o.x + rutsch[0], y: o.y + rutsch[1], z: o.z + rutsch[2] }, true);
          }
          fuehrung.setz = minus(setz, rutsch);
          bahnV = [0, 0, 0];
        }
      }
      for (const b of veh.bodies) {
        if (veh.gruppe && veh.gruppe[b.index] !== veh.gruppe[Math.max(0, veh.ana.sitzBody)]) continue;
        const o = b.rb.worldCom(), r = [o.x - t.x, o.y - t.y, o.z - t.z];
        if (a) {
          const s = plus(plus(bahnV, kreuz(w, r)), [0, g * dt, 0]);
          b.rb.setLinvel({ x: s[0], y: s[1], z: s[2] }, true);
          b.rb.resetForces(false);
          b.rb.resetTorques(false);
        }
        b.rb.setAngvel({ x: w[0], y: w[1], z: w[2] }, true);
      }
      if (a) gesetzt = [bahnV[0], bahnV[1], bahnV[2]];
    },
    steuere(veh, ein, dt) {
      if (!ap.an || !veh) return ein;
      if (!hatAutopilot(veh) || (index !== undefined && !autopilotTeile(veh).includes(index))) { ap.stoppe("Kein Autopilot-Block"); return ein; }
      const cfg = einstellung(veh, index);
      const hand = ein.gas || ein.lenk || ein.bremse || ["arrowup", "arrowdown", "arrowleft", "arrowright"].some(t => ein.tasten?.has(t));
      fuehrung = null;
      if (hand) { if (!tastenAlt) ap.meldung = "Pausiert: Handsteuerung"; tastenAlt = true; bahnV = null; return ein; }
      tastenAlt = false;
      const z = lies(veh);
      const mitte = sitzKoerper(veh).rb.worldCom();
      z.ort = [mitte.x, mitte.y, mitte.z];
      const aus = { ...ein, gas: 0, lenk: 0, bremse: false, tasten: new Set(ein.tasten), achsen: {}, rad: false, ruder: new Map() };
      const schubwerk = triebwerke(veh);
      const boden = amBoden(veh);
      const kanaele = steuerKanaele(veh, cfg);
      ap.hoeheAlt ??= z.ort[1];
      if (ap.art === "ausrichten") {
        const vorn = quatRot(z.q, veh.vorwaerts);
        const flach = einheit([vorn[0], 0, vorn[2]]);
        const f = ap.lage === "kurs" ? richtungAus(ap.soll.kurs) : betrag(flach) ? flach : [0, 0, -1];
        const hatRad = veh.plan.parts.some((p, i) => p.t === "reaktionsrad" && heil(veh, i));
        if (schubwerk.kraft || hatRad) fuehrung = { a: null, w: schaue(veh, z, f, [0, 1, 0], cfg, kanaele, aus), g: 0 };
        ap.meldung = `Kurs ${Math.round(kursAus(vorn))}°`;
        return aus;
      }
      sitzt = haltung = null;
      const v = wunsch(veh, z, schubwerk, boden, dt);
      if (!v) return ein;
      if (ap.aufgesetzt) { ap.ankunft = true; ap.stoppe("Gelandet"); return ein; }
      if (ap.art === "docken" && ap.angedockt) { ap.ankunft = true; ap.stoppe("Angedockt"); return aus; }
      const s = ap.art === "programm" ? ap.programm[ap.schritt] : null;
      if (s?.aktion === "taste" && s.taste) aus.tasten.add(s.taste);
      const senkrecht = schubwerk.kraft > 0 && schubwerk.achse[1] > 0.5;
      const segelt = !senkrecht && hoehe(z.ort[1]) < 40000;
      const hinauf = ap.hoeheZiel - z.ort[1] > 6;
      const faehrt = cfg.fw && boden && ap.art !== "docken" && (ap.art === "folgen" || (segelt && kanaele.hatNick ? !hinauf : !schubwerk.kraft || Math.abs(v[1]) < 1));
      if (ap.art === "folgen" && !faehrt) {
        ap.meldung = "Folgen geht nur mit Rädern am Boden";
        return aus;
      }
      if (faehrt) { bahnV = null; fahren(veh, z, v, aus); }
      else if (schubwerk.kraft) {
        bahn(veh, z, v, schubwerk, segelt, cfg, kanaele, aus);
        if (sitzt) fuehrung.setz = sitzt;
      }
      else ap.meldung = "Kein Antrieb zum Fliegen";
      return aus;
    }
  });
}

export function bereinigeProgramm(roh) {
  const zahl = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
  return (Array.isArray(roh) ? roh : []).slice(0, MAX_SCHRITTE).filter(s => s && SCHRITT_AKTIONEN.includes(s.aktion)).map(s => ({
    aktion: s.aktion,
    wert: zahl(s.wert, 0, 100000, 0),
    bis: SCHRITT_BIS.includes(s.bis) ? s.bis : "zeit",
    grenze: zahl(s.grenze, 0, 1e7, 5),
    ...(typeof s.taste === "string" ? { taste: s.taste.toLowerCase().slice(0, 12) } : {}),
    ...(s.ziel && Number.isFinite(Number(s.ziel.x)) ? { ziel: { ...(typeof s.ziel.welt === "string" ? { welt: s.ziel.welt.slice(0, 16) } : {}), x: Number(s.ziel.x), z: Number(s.ziel.z), h: zahl(s.ziel.h, -100, 1e300, 100), name: String(s.ziel.name || "").slice(0, 24) } } : {})
  }));
}
