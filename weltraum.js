import { ERDE } from "./planetenliste.js";
import { planet, oberflaeche, landePlatz, kachelNetz, KACHEL } from "./planeten.js";

export const BASIS = 30000;
export const ANKER_AB = 12000;
export const ABFLUG = { erde: 100000, fremd: 20000 };
export const ANKUNFT = { erde: 120000, fremd: 25000 };

export const lage = { welt: "erde", ax: 0, ay: 0, az: 0 };
const RUND = 50000, DECKE = 40000, MITTE = 26000, UNTEN = 22000, STUFE = 2048, FERN = 2 ** 62;
export const reise = { an: false, ziel: "", t: 0, dauer: 1, sprung: 1, von: [0, 0, 0], nach: [0, 0, 0], auf: [0, 0, 0], an2: [0, 0, 0], richtung: [0, 0, -1], strecke: 0 };
export const ABFLUG_DAUER = 5, ANFLUG_DAUER = 6, SPRUNG_AB = 1e6, LICHTJAHR = 9.4607e15;

export const welt = () => (lage.welt === "erde" ? null : planet(lage.welt));
const sockel = () => (lage.ay > FERN ? MITTE : lage.welt === "erde" ? 0 : BASIS);
export const basisHoehe = () => sockel() - lage.ay;
export const hoehe = y => y - basisHoehe();
export const lokalHoehe = alt => alt - lage.ay + sockel();

export function setzeLage(id = "erde", ax = 0, az = 0) {
  Object.assign(lage, { welt: id === "erde" || planet(id) ? id : "erde", ax, ay: 0, az });
}

export function weltSchwere(t) {
  const p = welt();
  if (!p) return null;
  const h = hoehe(t.y);
  if (p.art === "gas" && h < 0) return 0;
  return p.schwere * (p.r / (p.r + Math.max(0, h))) ** 2;
}

export function imGas(t) {
  const p = welt();
  return p?.art === "gas" && hoehe(t.y) < 400 ? p : null;
}

export function wasserHoehe() {
  const p = welt();
  return p?.zustand === "wasser" ? basisHoehe() + p.spiegel : null;
}

export const bodenUnter = t => {
  const p = welt();
  return p ? basisHoehe() + oberflaeche(p, lage.ax + t.x, lage.az + t.z) : 0;
};

export function globalOrt(t) {
  if (reise.an) return reiseOrt();
  const p = welt();
  if (!p) return [lage.ax + t.x, ERDE.r + hoehe(t.y), lage.az + t.z];
  return [p.ort[0] + t.x, p.ort[1] + p.r + hoehe(t.y), p.ort[2] + t.z];
}

export function ankunftsPunkt(id, h = ANKUNFT[id === "erde" ? "erde" : "fremd"]) {
  const p = planet(id);
  if (!p) return [0, ERDE.r + h, 0];
  return [p.ort[0], p.ort[1] + p.r + h, p.ort[2]];
}

export const SPRUNG_LOHNT = 150000;

export const reiseDauer = strecke => 6 + 3.2 * Math.max(0, Math.log10(strecke / 1e8));

export function darfReisen(t) {
  return hoehe(t.y) >= (lage.welt === "erde" ? ABFLUG.erde : ABFLUG.fremd) - 1;
}

const weiter = (a, richt, weit) => {
  const l = Math.hypot(...richt) || 1;
  return a.map((v, n) => v + (richt[n] / l) * weit);
};
const zwischen = (a, b, g) => a.map((v, n) => v + (b[n] - v) * g);
const abstand = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const rahmenTakt = id => (id === "erde" ? RUND : KACHEL);

export function starteReise(ziel, t, blick = [0, 0, -1], wunschHoehe, wunschOrt) {
  if (reise.an || (ziel !== "erde" && !planet(ziel))) return false;
  const daheim = ziel === lage.welt;
  const seitlich = wunschOrt ? Math.hypot(wunschOrt.x - lage.ax - t.x, wunschOrt.z - lage.az - t.z) : 0;
  if (daheim && (wunschHoehe === undefined || Math.hypot(wunschHoehe - hoehe(t.y), seitlich) < SPRUNG_LOHNT)) return false;
  const von = globalOrt(t), nach = ankunftsPunkt(ziel, wunschHoehe);
  if (wunschOrt) {
    const basis = planet(ziel)?.ort || [0, 0, 0];
    nach[0] = basis[0] + wunschOrt.x;
    nach[2] = basis[2] + wunschOrt.z;
  } else if (daheim) { nach[0] = von[0]; nach[2] = von[2]; }
  const strecke = abstand(nach, von), saum = Math.min(SPRUNG_AB, strecke / 4);
  const flach = Math.hypot(blick[0], blick[2]);
  const f = flach > 0.01 ? [blick[0] / flach, 0, blick[2] / flach] : [0, 0, -1];
  const sprung = reiseDauer(strecke);
  Object.assign(reise, {
    an: true, ziel, wunschHoehe, wunschOrt, t: 0, sprung, dauer: ABFLUG_DAUER + sprung + ANFLUG_DAUER, von, nach, strecke, richtung: f,
    auf: weiter(von, [f[0], 0.8, f[2]], saum), an2: weiter(nach, [-f[0], 0.35, -f[2]], saum)
  });
  return true;
}

export function reisePhase(t = reise.t) {
  if (t < ABFLUG_DAUER) return { name: "abflug", u: t / ABFLUG_DAUER, staerke: 0 };
  const s = t - ABFLUG_DAUER;
  if (s < reise.sprung) return { name: "sprung", u: s / reise.sprung, staerke: Math.min(1, s / 0.7, (reise.sprung - s) / 0.7) };
  return { name: "anflug", u: Math.min(1, (s - reise.sprung) / ANFLUG_DAUER), staerke: 0 };
}

export function reiseOrt(t = reise.t) {
  const { name, u } = reisePhase(Math.max(0, t));
  if (name === "abflug") return zwischen(reise.von, reise.auf, u ** 2.4);
  if (name === "sprung") return zwischen(reise.auf, reise.an2, u * u * (3 - 2 * u));
  return zwischen(reise.an2, reise.nach, 1 - (1 - u) ** 2.4);
}

export const reiseRest = (t = reise.t) => abstand(reise.nach, reiseOrt(t));
export const reiseTempo = (t = reise.t) => abstand(reiseOrt(t + 0.04), reiseOrt(Math.max(0, t - 0.04))) / (t < 0.04 ? t + 0.04 : 0.08);

export function ankunft(wo = { x: 0, z: 0 }) {
  const p = planet(reise.ziel), daheim = reise.ziel === lage.welt;
  reise.an = false;
  const h = reise.wunschHoehe ?? ANKUNFT[p ? "fremd" : "erde"];
  let x = wo.x, z = wo.z;
  if (!daheim) {
    const [X, Z] = p ? landePlatz(p) : [0, 0];
    setzeLage(reise.ziel, X, Z);
    x = z = 0;
  }
  if (reise.wunschOrt) {
    const takt = rahmenTakt(reise.ziel);
    lage.ax = Math.round(reise.wunschOrt.x / takt) * takt;
    lage.az = Math.round(reise.wunschOrt.z / takt) * takt;
    x = reise.wunschOrt.x - lage.ax;
    z = reise.wunschOrt.z - lage.az;
  }
  const roh = h + (p ? BASIS : 0);
  lage.ay = roh > DECKE ? Math.floor((roh - MITTE) / STUFE) * STUFE : 0;
  return { x, y: lokalHoehe(h), z };
}

export function rahmenFuer(id, x, hoch, z) {
  const takt = rahmenTakt(id);
  setzeLage(id, Math.round(x / takt) * takt, Math.round(z / takt) * takt);
  const roh = hoch + (lage.welt === "erde" ? 0 : BASIS);
  lage.ay = roh > DECKE ? Math.floor((roh - MITTE) / STUFE) * STUFE : 0;
  return { x: x - lage.ax, y: lokalHoehe(hoch), z: z - lage.az };
}

export function ankerNeu(t) {
  const daheim = lage.welt === "erde", roh = t.y;
  let dx = 0, dy = 0, dz = 0;
  if (lage.ay > FERN) {
    dy = 0;
  } else if (roh > DECKE) {
    dy = -Math.floor((roh - MITTE) / STUFE) * STUFE;
  } else if (lage.ay > 0 && roh < UNTEN) {
    dy = Math.min(lage.ay, Math.ceil((MITTE - roh) / STUFE) * STUFE);
  }
  lage.ay -= dy;
  const oben = hoehe(t.y + dy);
  if (daheim && oben < 20000) lage.ax = lage.az = 0;
  const takt = daheim ? RUND : KACHEL, ab = daheim ? (oben > 20000 ? 60000 : Infinity) : ANKER_AB;
  if (Math.abs(t.x) >= ab || Math.abs(t.z) >= ab) {
    dx = -Math.round(t.x / takt) * takt;
    dz = -Math.round(t.z / takt) * takt;
    lage.ax -= dx;
    lage.az -= dz;
  }
  return dx || dy || dz ? [dx, dy, dz] : null;
}

export function erzeugeBoden({ RAPIER, world }) {
  const da = new Map();
  const leere = () => {
    for (const c of da.values()) world.removeCollider(c, false);
    da.clear();
  };
  let stempel = "";
  return {
    leere,
    anzahl: () => da.size,
    takt(punkte) {
      const p = welt(), jetzt = p ? `${lage.welt} ${lage.ax} ${lage.ay} ${lage.az}` : "";
      if (jetzt !== stempel) { leere(); stempel = jetzt; }
      if (!p || p.art === "gas") return;
      const soll = new Set();
      for (const t of punkte) {
        if (hoehe(t.y) > 12000) continue;
        const i = Math.floor((lage.ax + t.x) / KACHEL), j = Math.floor((lage.az + t.z) / KACHEL);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) soll.add(`${i + a},${j + b}`);
      }
      for (const [k, c] of da) if (!soll.has(k)) { world.removeCollider(c, false); da.delete(k); }
      for (const k of soll) {
        if (da.has(k)) continue;
        const [i, j] = k.split(",").map(Number);
        const { orte, ecken } = kachelNetz(p, i, j, 64);
        da.set(k, world.createCollider(RAPIER.ColliderDesc.trimesh(orte, ecken).setTranslation(i * KACHEL - lage.ax, basisHoehe(), j * KACHEL - lage.az).setFriction(0.9)));
      }
    }
  };
}
