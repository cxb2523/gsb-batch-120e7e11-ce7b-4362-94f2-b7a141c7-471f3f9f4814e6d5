import { PLANETENLISTE } from "./planetenliste.js";

export const OBERFLAECHEN = ["krater", "huegel", "gebirge", "duenen", "glatt"];

const klemm = (v, a, b) => (v < a ? a : v > b ? b : v);
const weich = t => t * t * (3 - 2 * t);

function wuerfel(saat) {
  let s = saat >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const korn = (x, y, z, s = 0) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s, 1911520717);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export function rauschen(x, y, z) {
  const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z);
  const u = weich(x - a), v = weich(y - b), w = weich(z - c);
  const m = (p, q, t) => p + (q - p) * t;
  const flach = k => m(m(korn(a, b, c + k), korn(a + 1, b, c + k), u), m(korn(a, b + 1, c + k), korn(a + 1, b + 1, c + k), u), v);
  return m(flach(0), flach(1), w);
}

const welle = (o, lang, s) => rauschen(o[0] / lang + s, o[1] / lang - s * 0.37, o[2] / lang + s * 1.71) * 2 - 1;

function krater(o, zelle, saat) {
  const g = o.map(v => v / zelle), a = g.map(v => Math.floor(v - 0.5));
  let h = 0;
  for (let n = 0; n < 8; n++) {
    const i = a[0] + (n & 1), j = a[1] + ((n >> 1) & 1), k = a[2] + (n >> 2);
    if (korn(i, j, k, saat) > 0.55) continue;
    const weit = 0.08 + korn(i, j, k, saat + 1) ** 2 * 0.25;
    const d = Math.hypot(g[0] - i - 0.35 - 0.3 * korn(i, j, k, saat + 2), g[1] - j - 0.35 - 0.3 * korn(i, j, k, saat + 3), g[2] - k - 0.35 - 0.3 * korn(i, j, k, saat + 4)) / weit;
    if (d > 1.5) continue;
    const tief = weit * zelle * 0.16;
    h += d < 1 ? tief * (d * d - 1) + tief * 0.3 * d ** 6 : tief * 0.3 * (1 - (d - 1) * 2) ** 2;
  }
  return h;
}

const GELAENDE = {
  krater: (p, o) => welle(o, 90000, p.saat) * 900 + welle(o, 7000, p.saat + 1) * 90 + welle(o, 90, p.saat + 2) * 0.7
    + krater(o, 160000, p.saat) * 0.35 + krater(o, 22000, p.saat + 10) * 0.55 + krater(o, 3100, p.saat + 20) * 0.7 + krater(o, 420, p.saat + 30) * 0.8 + krater(o, 60, p.saat + 40) * 0.5,
  huegel: (p, o) => welle(o, 900000, p.saat) * 2600 + welle(o, 60000, p.saat + 1) * 700 + welle(o, 6000, p.saat + 2) * 160 + welle(o, 700, p.saat + 3) * 22 + welle(o, 60, p.saat + 4) * 0.8,
  gebirge: (p, o) => (1 - Math.abs(welle(o, 400000, p.saat))) ** 3 * 5200 + (1 - Math.abs(welle(o, 21000, p.saat + 1))) ** 2 * 900 + welle(o, 2400, p.saat + 2) * 110 + welle(o, 180, p.saat + 3) * 6 - 2200,
  duenen: (p, o, X, Z) => welle(o, 700000, p.saat) * 3000 + welle(o, 30000, p.saat + 1) * 450 + Math.sin(X / 95 + welle(o, 900, p.saat + 2) * 3 + Z / 410) * 7 * (0.5 + 0.5 * welle(o, 5000, p.saat + 3)) + krater(o, 48000, p.saat) * 0.3 + welle(o, 160, p.saat + 4) * 1.4,
  glatt: (p, o) => welle(o, 300000, p.saat) * 160 + welle(o, 9000, p.saat + 1) * 40 + (1 - Math.abs(welle(o, 2600, p.saat + 2))) ** 8 * 26 + welle(o, 70, p.saat + 3) * 0.35
};

export function aufKugel(p, X, Z) {
  const laenge = X / p.r, breite = Z / p.r, c = Math.cos(breite);
  return [p.r * c * Math.cos(laenge), p.r * Math.sin(breite), p.r * c * Math.sin(laenge)];
}

const ZUEGE = { krater: 650, huegel: 1300, gebirge: 1600, duenen: 900, glatt: 110 };

function zug(p, o) {
  const wo = klemm((welle(o, 70000, p.saat + 31) + 0.3) * 1.5, 0, 1);
  if (!wo) return 0;
  const kamm = (1 - Math.abs(welle(o, 13000, p.saat + 32))) ** 3;
  const zacken = (1 - Math.abs(welle(o, 3100, p.saat + 33))) ** 2;
  return wo * kamm * (0.78 + 0.22 * zacken) * ZUEGE[p.oberflaeche];
}

export function grundHoehe(p, X, Z) {
  if (p.art === "gas") return 0;
  const o = aufKugel(p, X, Z);
  return GELAENDE[p.oberflaeche](p, o, X, Z) + zug(p, o);
}

export const gewaesserBei = (p, hoch) => p.spiegel !== null && hoch <= p.spiegel;

export function oberflaeche(p, X, Z) {
  const h = grundHoehe(p, X, Z);
  return p.zustand === "eis" || p.zustand === "lava" ? Math.max(h, p.spiegel) : h;
}

function zustandVon(p) {
  if (p.art === "gas" || p.wasser <= 0) return "trocken";
  if (p.temperatur > 600) return "lava";
  if (p.temperatur > 100) return "trocken";
  return p.temperatur < -5 ? "eis" : "wasser";
}

export function bauePlanet(roh) {
  const zahl = (v, a, b, d) => (Number.isFinite(Number(v)) ? klemm(Number(v), a, b) : d);
  const art = roh.art === "gas" ? "gas" : "fest";
  const r = zahl(roh.durchmesser, 1e5, 4e8, 5e6) / 2;
  const weit = zahl(roh.abstand, 5e7, 1e18, 4e8), ri = roh.richtung || [0, 1, 0], lang = Math.hypot(...ri) || 1;
  const p = {
    id: String(roh.id), name: String(roh.name || roh.id), en: String(roh.en || roh.name || roh.id), art, r,
    ort: ri.map(v => (v / lang) * weit), abstand: weit,
    oberflaeche: OBERFLAECHEN.includes(roh.oberflaeche) ? roh.oberflaeche : "huegel",
    wasser: zahl(roh.wasser, 0, 1, 0), temperatur: zahl(roh.temperatur, -270, 2000, 0),
    schwere: zahl(roh.schwere, 0.02, 3, art === "gas" ? 2.4 : 0.4),
    farben: roh.farben?.length ? roh.farben : ["#999999", "#666666"],
    saat: zahl(roh.saat, 0, 1e6, 1), spiegel: null,
    atmosphaere: roh.atmosphaere ? { farbe: String(roh.atmosphaere.farbe), dichte: zahl(roh.atmosphaere.dichte, 0, 1, 0.5) } : null,
    wolken: zahl(roh.wolken, 0, 1, 0)
  };
  p.zustand = zustandVon(p);
  if (p.zustand !== "trocken") {
    const z = wuerfel(p.saat + 77), proben = [];
    for (let i = 0; i < 900; i++) proben.push(grundHoehe(p, z() * Math.PI * 2 * p.r, Math.asin(z() * 2 - 1) * p.r));
    proben.sort((a, b) => a - b);
    p.spiegel = proben[Math.min(proben.length - 1, Math.floor(p.wasser * proben.length))];
  }
  return p;
}

export const PLANETEN = PLANETENLISTE.map(bauePlanet);
export const planet = id => PLANETEN.find(p => p.id === id) || null;

export function landePlatz(p) {
  if (p.zustand !== "wasser") return [0, 0];
  const z = wuerfel(p.saat + 5);
  let beste = [0, 0], hoch = -Infinity;
  for (let i = 0; i < 400; i++) {
    const X = Math.round((z() - 0.5) * p.r / 512) * 1024, Z = Math.round((z() - 0.5) * p.r / 1024) * 1024;
    const h = grundHoehe(p, X, Z);
    if (h > p.spiegel + 15 && h < p.spiegel + 400) return [X, Z];
    if (h > hoch) { hoch = h; beste = [X, Z]; }
  }
  return beste;
}

export const KACHEL = 1024;

export function kachelNetz(p, i, j, teilung, sink = null) {
  const n = teilung + 1, orte = new Float32Array(n * n * 3), ecken = new Uint32Array(teilung * teilung * 6);
  const weit = KACHEL / teilung;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const x = a * weit, z = b * weit, h = oberflaeche(p, i * KACHEL + x, j * KACHEL + z);
    orte.set([x, sink ? sink(h, x, z) : h, z], (b * n + a) * 3);
  }
  let m = 0;
  for (let b = 0; b < teilung; b++) for (let a = 0; a < teilung; a++) {
    const e = b * n + a;
    ecken.set([e, e + n, e + 1, e + 1, e + n, e + n + 1], m);
    m += 6;
  }
  return { orte, ecken };
}
