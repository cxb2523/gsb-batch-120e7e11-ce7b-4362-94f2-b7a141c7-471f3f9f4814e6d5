// weltplatz: die vom konto kroxenstudios im welt-editor gesetzten grundstücke und assets (format "junkwing-welt", version 1).
// reine daten und prüfung ohne THREE und dom: client, editor und server benutzen dieselbe funktion (bereinigeWelt).
//
// {
//   "format": "junkwing-welt", "v": 1,
//   "plaetze": [ { "id": 0, "x": 1300, "z": 1780, "b": 48, "t": 72 }, ... ],   // grundstücke: mitte (m), breite x, tiefe z; id = die platznummer (lot) im spiel
//   "assets": [ { "k": "deko", "t": 3, "x": 10, "z": 20, "y": null, "r": 0, "s": 1 }, ... ]   // k: "deko" (index in DEKO) oder "baum" (index in BAUM_ARTEN);
//                                                                                              // y = null: auf dem gelände, sonst höhe in m; r in grad; s = größe
// }
// ohne gespeicherte welt (oder ohne grundstücke) gilt die alte reihe aus 20 grundstücken in der wohngegend (haus.js).

export const FORMAT = "junkwing-welt";
export const GRENZEN = { plaetze: 40, assets: 3000, b: [24, 80], t: [40, 120], welt: 20000, deko: 25, baum: 6, groesse: [0.2, 8], seen: 60, ecken: 80, zellen: 40000, gitter: 401 * 401, dinge: 60, toene: 36 };

const zahl = (v, lo, hi, vorgabe) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : vorgabe; };
const rund = (n, st = 0.1) => Math.round(n / st) * st;

export function leereWelt() { return { format: FORMAT, v: 1, plaetze: [], assets: [] }; }

// prüft und bereinigt (objekt oder json-text): rückgabe ein kanonisches dokument oder null
export function bereinigeWelt(roh) {
  let d = roh;
  if (typeof roh === "string") { try { d = JSON.parse(roh); } catch { return null; } }
  if (!d || typeof d !== "object" || d.format !== FORMAT || d.v !== 1) return null;
  const G = GRENZEN;
  const plaetze = [], ids = new Set();
  for (const e of (Array.isArray(d.plaetze) ? d.plaetze : []).slice(0, G.plaetze)) {
    if (!e || typeof e !== "object") continue;
    const id = Math.floor(Number(e.id));
    if (!(id >= 0 && id < G.plaetze) || ids.has(id)) continue;
    ids.add(id);
    plaetze.push({ id, x: rund(zahl(e.x, -G.welt, G.welt, 0)), z: rund(zahl(e.z, -G.welt, G.welt, 0)), b: Math.round(zahl(e.b, G.b[0], G.b[1], 48)), t: Math.round(zahl(e.t, G.t[0], G.t[1], 72)) });
  }
  plaetze.sort((a, b) => a.id - b.id);
  const assets = [];
  for (const e of (Array.isArray(d.assets) ? d.assets : []).slice(0, G.assets)) {
    if (!e || !["deko", "baum", "mod"].includes(e.k)) continue;
    const t = e.k === "mod" ? String(e.t) : Math.floor(Number(e.t));
    if (e.k === "mod" ? !ORDNERNAME.test(t) : !(t >= 0 && t < G[e.k])) continue;
    assets.push({ k: e.k, t, x: rund(zahl(e.x, -G.welt, G.welt, 0)), z: rund(zahl(e.z, -G.welt, G.welt, 0)), y: e.y == null ? null : rund(zahl(e.y, -500, 3000, 0)), r: Math.round(zahl(e.r, 0, 359, 0)), s: rund(zahl(e.s, G.groesse[0], G.groesse[1], 1), 0.05) });
  }
  const aus = { format: FORMAT, v: 1, plaetze, assets };
  const gewaesser = (Array.isArray(d.gewaesser) ? d.gewaesser : []).slice(0, G.seen).map(putzeSee).filter(Boolean);
  if (gewaesser.length) aus.gewaesser = gewaesser;
  const gelaende = putzeHoehen(d.gelaende);
  if (gelaende.length) aus.gelaende = gelaende;
  const namen = new Set();
  const dinge = (Array.isArray(d.gegenstaende) ? d.gegenstaende : []).slice(0, G.dinge).map(putzeDing).filter(g => g && !namen.has(g.id) && namen.add(g.id));
  if (dinge.length) aus.gegenstaende = dinge;
  return aus;
}

const ORDNERNAME = /^[a-z0-9_-]{1,32}$/;
export const DINGNAME = /^[a-z][a-z0-9_]{1,23}$/;

function putzeDing(roh) {
  if (!roh || !DINGNAME.test(roh.id) || roh.id in Object.prototype) return null;
  const kante = roh.kante === 32 ? 32 : 16;
  const toene = Array.isArray(roh.toene) ? roh.toene.slice(0, GRENZEN.toene) : [];
  if (!toene.every(t => /^#[0-9a-f]{6}$/i.test(t))) return null;
  if (typeof roh.punkte !== "string" || roh.punkte.length !== kante * kante || !/^[0-9a-z.]*$/.test(roh.punkte)) return null;
  if ([...roh.punkte].some(z => z !== "." && parseInt(z, 36) >= toene.length)) return null;
  const wort = (v, sonst) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 28) || sonst;
  const de = wort(roh.de, roh.id);
  return { id: roh.id, de, en: wort(roh.en, de), stapel: Math.round(zahl(roh.stapel, 1, 99, 1)), kante, toene: toene.map(t => t.toLowerCase()), punkte: roh.punkte };
}

function putzeSee(roh) {
  if (!roh || !Array.isArray(roh.p)) return null;
  const ecken = roh.p.slice(0, GRENZEN.ecken)
    .filter(q => Array.isArray(q) && q.length === 2 && q.every(v => Number.isFinite(Number(v))))
    .map(q => q.map(v => rund(zahl(v, -GRENZEN.welt, GRENZEN.welt, 0))));
  if (ecken.length < 3) return null;
  return {
    y: rund(zahl(roh.y, -15, 1500, 0), 0.05),
    farbe: /^#[0-9a-f]{6}$/i.test(roh.farbe) ? roh.farbe.toLowerCase() : "#1f7f9c",
    deckung: rund(zahl(roh.deckung, 0.2, 1, 0.78), 0.01),
    p: ecken
  };
}

function putzeHoehen(roh) {
  if (!Array.isArray(roh)) return [];
  const aus = [];
  let lese = 0, zellen = 0, grenze = 0;
  while (lese + 2 < roh.length) {
    const ab = roh[lese], lang = roh[lese + 1];
    if (!Number.isInteger(ab) || !Number.isInteger(lang) || ab < grenze || lang < 1) break;
    if (ab + lang > GRENZEN.gitter || lese + 2 + lang > roh.length || (zellen += lang) > GRENZEN.zellen) break;
    aus.push(ab, lang);
    for (let i = 0; i < lang; i++) aus.push(Math.round(zahl(roh[lese + 2 + i], -3000, 30000, 0)));
    lese += 2 + lang;
    grenze = ab + lang;
  }
  return aus;
}

export function wendeGelaendeAn(d, laeufe) {
  d.basis ||= Float32Array.from(d.h);
  for (let lese = 0; laeufe && lese < laeufe.length; ) {
    const ab = laeufe[lese++], lang = laeufe[lese++];
    for (let i = 0; i < lang; i++, lese++) if (ab + i < d.h.length) d.h[ab + i] = laeufe[lese] / 10;
  }
}

export function packeGelaende(d) {
  const aus = [];
  let zellen = 0, kopf = -1;
  for (let i = 0; i <= d.h.length; i++) {
    const anders = i < d.h.length && Math.abs(d.h[i] - d.basis[i]) > 0.06;
    if (anders) {
      if (kopf < 0) { kopf = aus.length; aus.push(i, 0); }
      aus[kopf + 1]++;
      aus.push(Math.round(d.h[i] * 10));
      zellen++;
    } else kopf = -1;
  }
  return zellen > GRENZEN.zellen ? null : aus;
}

export function imUmriss(ecken, x, z) {
  let drin = false;
  ecken.reduce((vor, nun) => {
    if ((nun[1] > z) !== (vor[1] > z) && x < ((vor[0] - nun[0]) * (z - nun[1])) / (vor[1] - nun[1]) + nun[0]) drin = !drin;
    return nun;
  }, ecken[ecken.length - 1]);
  return drin;
}

export function seeBei(seen, x, z) {
  let spiegel = null;
  for (const s of seen || []) if ((spiegel === null || s.y > spiegel) && imUmriss(s.p, x, z)) spiegel = s.y;
  return spiegel;
}

// freier platz: ein neues grundstück bekommt die kleinste unbenutzte id
export function freieId(welt) {
  const benutzt = new Set(welt.plaetze.map(p => p.id));
  for (let i = 0; i < GRENZEN.plaetze; i++) if (!benutzt.has(i)) return i;
  return -1;
}
