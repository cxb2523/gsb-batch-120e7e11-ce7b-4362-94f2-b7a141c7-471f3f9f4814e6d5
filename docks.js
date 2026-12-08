import { teilAchse, zellMitte, ZELLE } from "./bau.js";
import { quatRot, sitzKoerper } from "./physik.js";

export const DOCK_REICHWEITE = 200;

const plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mal = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const punkt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lang = a => Math.hypot(a[0], a[1], a[2]);
const eins = a => { const l = lang(a); return l > 1e-6 ? mal(a, 1 / l) : [0, 0, 0]; };
const gegen = q => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

export function dockListe(veh) {
  const aus = [];
  const teile = veh.plan.parts;
  if (veh.dockMerk?.bis !== teile.length) veh.dockMerk = { bis: teile.length, nr: teile.flatMap((p, i) => (p.t === "dock" ? [i] : [])) };
  for (const i of veh.dockMerk.nr) {
    const p = teile[i];
    if (veh.zerstoert.has(i)) continue;
    const nr = veh.ana.bodyOf[i];
    if (veh.angetrieben.size && !veh.angetrieben.has(nr)) continue;
    const b = veh.bodies[nr], t = b.rb.translation(), q = b.rb.rotation();
    aus.push({ i, ort: plus([t.x, t.y, t.z], quatRot(q, minus(zellMitte(p), b.ursprung))), n: eins(quatRot(q, teilAchse(p))) });
  }
  return aus;
}

function ausAchsen(spalten) {
  const [a, b, c] = spalten;
  const m = [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
  const spur = m[0] + m[4] + m[8];
  if (spur > 0) { const s = Math.sqrt(spur + 1) * 2; return { x: (m[7] - m[5]) / s, y: (m[2] - m[6]) / s, z: (m[3] - m[1]) / s, w: s / 4 }; }
  if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; return { x: s / 4, y: (m[1] + m[3]) / s, z: (m[2] + m[6]) / s, w: (m[7] - m[5]) / s }; }
  if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; return { x: (m[1] + m[3]) / s, y: s / 4, z: (m[5] + m[7]) / s, w: (m[2] - m[6]) / s }; }
  const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
  return { x: (m[2] + m[6]) / s, y: (m[5] + m[7]) / s, z: s / 4, w: (m[3] - m[1]) / s };
}

const quer = (b, a) => eins(minus(b, mal(a, punkt(a, b))));

export function haltungZum(veh, eigen, ziel) {
  const rb = sitzKoerper(veh).rb, q = rb.rotation(), mitteO = rb.worldCom(), mitte = [mitteO.x, mitteO.y, mitteO.z];
  const arm = quatRot(gegen(q), minus(eigen.ort, mitte)), nl = quatRot(gegen(q), eigen.n);
  const flach = Math.abs(nl[1]) > 0.9;
  const bl = quer(flach ? veh.vorwaerts : [0, 1, 0], nl);
  const aw = mal(ziel.n, -1);
  let bw = quer(flach || Math.abs(aw[1]) > 0.9 ? quatRot(q, bl) : [0, 1, 0], aw);
  if (lang(bw) < 0.5) bw = quer([1, 0, 0], aw);
  const lokal = [nl, bl, kreuz(nl, bl)], welt = [aw, bw, kreuz(aw, bw)];
  const dreh = ausAchsen([0, 1, 2].map(k => [0, 1, 2].map(z => welt[0][z] * lokal[0][k] + welt[1][z] * lokal[1][k] + welt[2][z] * lokal[2][k])));
  return { dreh, arm, mitte, schwerpunkt: dockOrt => minus(dockOrt, quatRot(dreh, arm)) };
}

export function lageZum(veh, eigen, ziel) {
  const h = haltungZum(veh, eigen, ziel);
  const fehlWinkel = Math.acos(Math.max(-1, Math.min(1, -punkt(eigen.n, ziel.n))));
  const v = minus(eigen.ort, ziel.ort);
  const tiefe = punkt(v, ziel.n) - ZELLE;
  const seit = lang(minus(v, mal(ziel.n, punkt(v, ziel.n))));
  return { ...h, fehlWinkel, tiefe, seit };
}

export function setzeStarr(veh, dreh, mitteNeu) {
  const rb = sitzKoerper(veh).rb, q = rb.rotation(), c = rb.worldCom();
  const g = gegen(q);
  const d = {
    w: dreh.w * g.w - dreh.x * g.x - dreh.y * g.y - dreh.z * g.z,
    x: dreh.w * g.x + dreh.x * g.w + dreh.y * g.z - dreh.z * g.y,
    y: dreh.w * g.y - dreh.x * g.z + dreh.y * g.w + dreh.z * g.x,
    z: dreh.w * g.z + dreh.x * g.y - dreh.y * g.x + dreh.z * g.w
  };
  for (const b of veh.bodies) {
    const t = b.rb.translation(), r = b.rb.rotation();
    const p = plus(mitteNeu, quatRot(d, [t.x - c.x, t.y - c.y, t.z - c.z]));
    b.rb.setTranslation({ x: p[0], y: p[1], z: p[2] }, true);
    b.rb.setRotation({
      w: d.w * r.w - d.x * r.x - d.y * r.y - d.z * r.z,
      x: d.w * r.x + d.x * r.w + d.y * r.z - d.z * r.y,
      y: d.w * r.y - d.x * r.z + d.y * r.w + d.z * r.x,
      z: d.w * r.z + d.x * r.y - d.y * r.x + d.z * r.w
    }, true);
    b.rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
}

export function bestesPaar(veh, ziele, reichweite = DOCK_REICHWEITE) {
  let beste = null;
  for (const eigen of dockListe(veh)) {
    for (const ziel of ziele) {
      const weit = lang(minus(eigen.ort, ziel.ort));
      if (weit > reichweite) continue;
      const wert = weit + 4 * (1 + punkt(eigen.n, ziel.n));
      if (!beste || wert < beste.wert) beste = { eigen, ziel, weit, wert };
    }
  }
  return beste;
}

export function dockSchritt(veh, eigenNr, ziel) {
  const eigen = dockListe(veh).find(d => d.i === eigenNr);
  if (!eigen || !ziel) return null;
  const s = lageZum(veh, eigen, ziel);
  const radial = minus(minus(eigen.ort, ziel.ort), mal(ziel.n, punkt(minus(eigen.ort, ziel.ort), ziel.n)));
  const verkehrt = s.tiefe < -0.25 || (s.tiefe < 1.4 && s.seit > 1.2);
  const schluss = !verkehrt && s.seit < 0.14 && s.fehlWinkel < 0.06;
  let wohin;
  if (verkehrt) {
    const weg = lang(radial) > 0.3 ? eins(radial) : eins(quer([1, 0.3, 0], ziel.n));
    wohin = plus(plus(ziel.ort, mal(ziel.n, 7)), mal(weg, Math.max(5, s.seit)));
  } else wohin = plus(ziel.ort, mal(ziel.n, ZELLE + (schluss ? 0 : 2.2)));
  const soll = s.schwerpunkt(wohin), versatz = minus(soll, s.mitte), rest = lang(versatz);
  const eile = rest < 0.02 ? 0 : Math.min(schluss ? 0.55 : 12, rest * 0.9);
  return {
    wunsch: mal(eins(versatz), eile), dreh: s.dreh, rest, schluss,
    rasten: schluss && rest < 0.25 ? versatz : null,
    fest: schluss && s.tiefe < 0.05 && s.seit < 0.05 && s.fehlWinkel < 0.035,
    abstand: Math.max(0, s.tiefe) + s.seit
  };
}
