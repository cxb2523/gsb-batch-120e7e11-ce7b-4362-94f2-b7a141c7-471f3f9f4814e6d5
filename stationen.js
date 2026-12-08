import { bereinige, standardEinstellungen, orientFromUp, ZELLE } from "./bau.js";
import { dockListe } from "./docks.js";
import { entpacke } from "./packen.js";
import { erzeugeFahrzeug, entferneFahrzeug, steuere } from "./physik.js";
import { funktionen, merke, lies, stelleHer } from "./funktionen.js";
import { lage, lokalHoehe } from "./weltraum.js";

const BAUEN_AB = 20000, WEG_AB = 26000;
const ZONEN_RAND = 3;
const SICHERN_NACH = 1.5;

function horizont() {
  const parts = [];
  const setze = (t, x, y, z, c, o = 0) => parts.push({ t, x, y, z, o, c, k: standardEinstellungen(t) });
  for (let x = -16; x <= 16; x++) {
    for (let z = -16; z <= 16; z++) {
      const rand = Math.max(Math.abs(x), Math.abs(z));
      if (Math.abs(x) + Math.abs(z) > 26) continue;
      setze("block", x, 0, z, rand < 4 ? "#f5a524" : (x + z) % 5 === 0 ? "#8b8f98" : "#f2f2f2");
      if (rand === 16 && Math.abs(x) > 3 && Math.abs(z) > 3) setze("glas", x, 1, z, "#2f9ee0");
    }
  }
  for (const [x, z] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) {
    for (let y = 1; y <= 5; y++) setze("block", x, y, z, y === 5 ? "#e5484d" : "#8b8f98");
  }
  setze("dock", -12, 6, -12, "#46e0a0");
  setze("dock", 17, 0, 0, "#46e0a0", orientFromUp([1, 0, 0]));
  setze("dock", -17, 0, 0, "#46e0a0", orientFromUp([-1, 0, 0]));
  return { v: 1, parts };
}

export const TESTSTATION = { id: "horizont", welt: "erde", name: "Station Horizont", von: "KroxenStudios", x: 0, y: 110000, z: 0, meine: false, fest: true, sicht: "alle" };

export function anlegen(k, ort) {
  const x = (k[0][0] + k[1][0]) / 2, z = (k[0][2] + k[1][2]) / 2, h = k[1][1] + 1.5;
  const ende = { x, h, z, zwischen: false };
  if (!ort) return ende;
  const rand = Math.max(k[1][0] - x, k[1][2] - z) + 5, dx = ort[0] - x, dz = ort[2] - z, quer = Math.hypot(dx, dz);
  const ux = quer > 0.5 ? dx / quer : 1, uz = quer > 0.5 ? dz / quer : 0;
  const aussen = { x: x + ux * (rand * 1.5 + 4), z: z + uz * (rand * 1.5 + 4), zwischen: true };
  if (ort[1] < k[1][1] + 0.4 && quer > 0.2) {
    const drunter = Math.abs(dx) < rand && Math.abs(dz) < rand && ort[1] > k[0][1] - 60;
    return { ...aussen, h: drunter ? Math.min(ort[1], k[0][1] - 3) : h + 6 };
  }
  if (ort[1] < k[1][1] + 0.4) return { ...aussen, h: Math.min(ort[1], k[0][1] - 3) };
  if (quer > 0.7) return { x, z, h: h + Math.min(6, quer * 0.25), zwischen: true };
  return ende;
}

export function erzeugeStationen({ scene, world, RAPIER, konto, grafik, entsorge }) {
  let liste = [TESTSTATION];
  let preis = 50, maxTage = 90, maxJe = 5, uhr = 100;
  const gebaut = new Map(), laedt = new Set();
  let rahmen = "";
  const eigeneStaende = new Map();
  const darfBedienen = s => !!s && !s.fest && (s.meine || !!konto.istAdmin?.());
  const eintrag = id => liste.find(s => s.id === id);

  function uebernimm(g, z) {
    stelleHer(g.veh, z);
    g.funk.halten = new Set(z.halten);
  }

  function sichere(id, g) {
    const z = merke(g.veh, g.funk.halten), text = JSON.stringify(z);
    eigeneStaende.set(id, z);
    if (text === g.funk.gesichert) return;
    g.funk.gesichert = text;
    konto.anfrage("PUT", "/stations/" + id, { zustand: text }).catch(() => { g.funk.gesichert = ""; });
  }
  const lokal = s => ((s.welt || "erde") === lage.welt ? { x: s.x - lage.ax, y: lokalHoehe(s.y), z: s.z - lage.az } : null);

  async function lade() {
    try {
      const r = await konto.anfrage("GET", "/stations");
      preis = r.miete; maxTage = r.maxTage; maxJe = r.maxJe || 1;
      liste = [TESTSTATION, ...r.stationen];
    } catch {}
    for (const id of [...gebaut.keys()]) if (!liste.some(s => s.id === id)) raeume(id);
  }

  function raeume(id) {
    const g = gebaut.get(id);
    if (!g) return;
    entferneFahrzeug(world, g.veh);
    for (const gr of g.bild.groups) { scene.remove(gr); entsorge(gr); }
    gebaut.delete(id);
  }

  async function baue(s) {
    laedt.add(s.id);
    try {
      const roh = s.fest ? horizont() : JSON.parse(await entpacke((await konto.anfrage("GET", "/stations/" + s.id)).data));
      const plan = bereinige(roh, { admin: true });
      if (!plan.parts.length) return;
      const o = lokal(s);
      if (!o) return;
      const veh = erzeugeFahrzeug(RAPIER, world, plan, { basis: [o.x, o.y, o.z], verankert: true, verbrauch: false });
      const bild = grafik(plan, {});
      bild.groups.forEach((gr, i) => {
        const u = bild.ana.bodies[i].ursprung;
        gr.position.set(o.x + u[0], o.y + u[1], o.z + u[2]);
        scene.add(gr);
      });
      const kasten = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      for (const p of plan.parts) {
        [o.x + p.x * ZELLE, o.y + p.y * ZELLE, o.z + p.z * ZELLE].forEach((v, a) => {
          kasten[0][a] = Math.min(kasten[0][a], v);
          kasten[1][a] = Math.max(kasten[1][a], v + ZELLE);
        });
      }
      veh.motorAn = false;
      const bedienbar = funktionen(plan);
      const g = { veh, bild, kasten, plan, funk: bedienbar.length ? { liste: bedienbar, halten: new Set(), druck: new Set(), tipp: new Set(), gelesen: s.zustand || "", warte: 0, gesichert: "" } : null };
      if (g.funk) uebernimm(g, eigeneStaende.get(s.id) || lies(s.zustand));
      gebaut.set(s.id, g);
    } catch {} finally {
      laedt.delete(s.id);
    }
  }

  const abstandKasten = (k, p) => Math.hypot(
    Math.max(k[0][0] - p.x, 0, p.x - k[1][0]),
    Math.max(k[0][1] - p.y, 0, p.y - k[1][1]),
    Math.max(k[0][2] - p.z, 0, p.z - k[1][2])
  );

  return {
    lade,
    liste: () => liste,
    lokal,
    docks: () => [...gebaut].flatMap(([id, g]) => dockListe(g.veh).map(d => ({ ...d, station: liste.find(s => s.id === id) }))),
    hier: () => liste.flatMap(s => { const o = lokal(s); return o ? [{ ...s, ...o }] : []; }),
    preis: () => preis,
    maxTage: () => maxTage,
    maxJe: () => maxJe,
    gebaut: id => gebaut.get(id),
    alle: () => [...gebaut],
    laedt: id => laedt.has(id),
    darfBedienen: id => darfBedienen(eintrag(id)) && !!gebaut.get(id)?.funk,
    aktive: () => [...gebaut].filter(([, g]) => g.funk || g.veh.bodies.length > 1),
    boeden: () => [...gebaut.values()].flatMap(g => g.veh.bodies.map(b => b.rb)),
    bedienung(id) {
      const g = gebaut.get(id), f = g?.funk;
      if (!f || !darfBedienen(eintrag(id))) return null;
      const merken = () => { f.warte = SICHERN_NACH; };
      return {
        liste: f.liste,
        druecke(taste, unten) { if (unten) f.druck.add(taste); else f.druck.delete(taste); merken(); },
        dauer(taste, gegen) {
          const war = f.halten.has(taste);
          for (const t of [taste, gegen]) f.halten.delete(t);
          if (!war) f.halten.add(taste);
          merken();
        },
        tippe(taste) { f.tipp.add(taste); merken(); },
        laeuft: taste => f.halten.has(taste),
        an: teil => !!(g.veh.licht.get(teil) || g.veh.nebelAn.get(teil)),
        loslassen() { f.druck.clear(); merken(); }
      };
    },
    schritt(dt, amPult = null) {
      for (const [id, g] of gebaut) {
        const f = g.funk;
        if (!f) continue;
        const s = eintrag(id);
        const hand = amPult?.id === id && darfBedienen(s) ? amPult.tasten : [];
        const vomSitz = [...hand].filter(t => f.liste.some(x => x.tasten.includes(t)));
        if (vomSitz.length) f.warte = SICHERN_NACH;
        const tasten = new Set([...f.halten, ...f.druck, ...f.tipp, ...vomSitz]);
        steuere(world, g.veh, { gas: 0, lenk: 0, bremse: false, achsen: {}, tasten, rad: false }, dt);
        f.tipp.clear();
        if (darfBedienen(s)) {
          if (f.warte > 0 && !f.druck.size && !vomSitz.length && (f.warte -= dt) <= 0) sichere(id, g);
        } else if (s && (s.zustand || "") !== f.gelesen) {
          f.gelesen = s.zustand || "";
          uebernimm(g, lies(s.zustand));
        }
      }
    },
    takt(dt, ort) {
      uhr += dt;
      if (uhr > 90) { uhr = 0; lade(); }
      const jetzt = `${lage.welt} ${lage.ax} ${lage.ay} ${lage.az}`;
      if (jetzt !== rahmen) { for (const id of [...gebaut.keys()]) raeume(id); rahmen = jetzt; }
      if (!ort) return;
      for (const s of liste) {
        const o = lokal(s);
        if (!o) continue;
        const d = Math.hypot(o.x - ort.x, o.y - ort.y, o.z - ort.z);
        if (d < BAUEN_AB && !gebaut.has(s.id) && !laedt.has(s.id)) baue(s);
        else if (d > WEG_AB) raeume(s.id);
      }
    },
    naechste(ort) {
      let beste = null;
      for (const s of liste) {
        const g = gebaut.get(s.id);
        if (!g) continue;
        const d = abstandKasten(g.kasten, ort);
        if (!beste || d < beste.abstand) beste = { station: s, abstand: d, kasten: g.kasten };
      }
      return beste;
    },
    zone: ort => [...gebaut.values()].some(({ kasten: [u, o] }) =>
      ort.x > u[0] - ZONEN_RAND && ort.x < o[0] + ZONEN_RAND && ort.z > u[2] - ZONEN_RAND && ort.z < o[2] + ZONEN_RAND && ort.y > u[1] - 1 && ort.y < o[1] + ZONEN_RAND + 3),
    zielFuer(s) {
      const g = gebaut.get(s.id);
      const sprung = { x: s.x + 90, z: s.z, hoehe: s.y + 40 };
      if (!g) {
        const o = lokal(s) || { x: s.x, y: s.y, z: s.z };
        return { x: o.x, h: o.y + 40, z: o.z, name: s.name, radius: 45, welt: s.welt || "erde", sprung, live: ort => { const jetzt = gebaut.get(s.id); return jetzt ? anlegen(jetzt.kasten, ort) : null; } };
      }
      const ende = anlegen(g.kasten);
      return { x: ende.x, h: ende.h, z: ende.z, name: s.name, radius: s.y < 20000 ? 16 : 5, welt: s.welt || "erde", sprung, live: ort => { const jetzt = gebaut.get(s.id); return jetzt ? anlegen(jetzt.kasten, ort) : null; } };
    }
  };
}
