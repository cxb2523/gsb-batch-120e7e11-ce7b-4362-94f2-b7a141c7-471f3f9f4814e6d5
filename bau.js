
export const ZELLE = 0.5;
export const BAU_X = 60;
export const BAU_Z = 60;
export const BAU_Y = 64;

const ROT_X = [1, 0, 0, 0, 0, -1, 0, 1, 0];
const ROT_Y = [0, 0, 1, 0, 1, 0, -1, 0, 0];
const ROT_Z = [0, -1, 0, 1, 0, 0, 0, 0, 1];

export function matMul(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    }
  }
  return r;
}

export function matVec(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
  ];
}

export const ORIENT = (() => {
  const list = [[1, 0, 0, 0, 1, 0, 0, 0, 1]];
  const key = m => m.join(",");
  const seen = new Set([key(list[0])]);
  for (let i = 0; i < list.length; i++) {
    for (const r of [ROT_X, ROT_Y, ROT_Z]) {
      const m = matMul(r, list[i]);
      if (!seen.has(key(m))) {
        seen.add(key(m));
        list.push(m);
      }
    }
  }
  return list;
})();

const orientIndex = new Map(ORIENT.map((m, i) => [m.join(","), i]));

export function findOrient(m) {
  return orientIndex.get(m.join(",")) ?? 0;
}

export function orientFromUp(normal, spin = 0) {
  const fits = [];
  for (let i = 0; i < ORIENT.length; i++) {
    const up = matVec(ORIENT[i], [0, 1, 0]);
    if (up[0] === normal[0] && up[1] === normal[1] && up[2] === normal[2]) fits.push(i);
  }
  const first = fits[0];
  const ordered = [first];
  const axisRot = rotAbout(normal);
  let cur = ORIENT[first];
  for (let k = 1; k < 4; k++) {
    cur = matMul(axisRot, cur);
    ordered.push(findOrient(cur));
  }
  return ordered[((spin % 4) + 4) % 4];
}

export function rotAbout(axis) {
  const [x, y, z] = axis;
  if (x) return x > 0 ? ROT_X : matMul(ROT_X, matMul(ROT_X, ROT_X));
  if (y) return y > 0 ? ROT_Y : matMul(ROT_Y, matMul(ROT_Y, ROT_Y));
  return z > 0 ? ROT_Z : matMul(ROT_Z, matMul(ROT_Z, ROT_Z));
}

export function orientFromYawTilt(yaw, tilt) {
  let m = ORIENT[0];
  for (let i = 0; i < ((tilt % 4) + 4) % 4; i++) m = matMul(ROT_X, m);
  for (let i = 0; i < ((yaw % 4) + 4) % 4; i++) m = matMul(ROT_Y, m);
  return findOrient(m);
}

const ALLE = ["px", "nx", "py", "ny", "pz", "nz"];
export const FACE_VEC = {
  px: [1, 0, 0], nx: [-1, 0, 0],
  py: [0, 1, 0], ny: [0, -1, 0],
  pz: [0, 0, 1], nz: [0, 0, -1]
};

export const GRUPPEN_REIHENFOLGE = ["Struktur", "Sitz", "Antrieb", "Tuning", "Mechanik", "Sensorik", "Neon", "Spuren", "Gadgets", "Kampf"];

export const TEILE = {
  wand:     { name: "Dünne Wand", art: "anbau", faces: ["ny"], masse: 4, gruppe: "Struktur" },
  block:    { name: "Block", art: "bau", faces: ALLE, masse: 30, gruppe: "Struktur" },
  panzer:   { name: "Panzerblock", art: "bau", faces: ALLE, masse: 150, gruppe: "Struktur", sprengfest: true },
  glas:     { name: "Glas", art: "bau", faces: ALLE, masse: 8, gruppe: "Struktur" },
  halb:     { name: "Stufe (halb)", art: "bau", faces: ALLE, masse: 16, gruppe: "Struktur" },
  keil:     { name: "Schräge", art: "bau", faces: ["ny", "pz", "px", "nx"], masse: 16, gruppe: "Struktur" },
  ecke:     { name: "Eckschräge", art: "bau", faces: ["ny", "pz", "px"], masse: 10, gruppe: "Struktur" },
  helium:   { name: "Helium", art: "bau", faces: ALLE, masse: 2, gruppe: "Struktur" },
  fluegel:  { name: "Tragfläche", art: "bau", faces: ALLE, masse: 6, gruppe: "Struktur" },
  steuerflaeche: { name: "Steuerfläche", art: "bau", faces: ALLE, masse: 5, gruppe: "Struktur" },
  sitz:     { name: "Sitz", art: "bau", faces: ["ny", "px", "nx", "pz", "nz"], masse: 25, gruppe: "Sitz" },
  rad_lenk: { name: "Lenkrad (lenkbar)", art: "anbau", faces: ["ny"], masse: 18, gruppe: "Antrieb", rad: true, seiteNoetig: true },
  rad_fest: { name: "Starres Rad", art: "anbau", faces: ["ny"], masse: 18, gruppe: "Antrieb", rad: true, seiteNoetig: true },
  rad_bock: { name: "Einkaufswagenrad", art: "anbau", faces: ["ny"], masse: 6, gruppe: "Antrieb", rad: true },
  auspuff:  { name: "Auspuff", art: "anbau", faces: ["ny"], masse: 6, gruppe: "Mechanik" },
  nebel:    { name: "Nebelgenerator", art: "anbau", faces: ["ny"], masse: 12, gruppe: "Mechanik" },
  duese:    { name: "Triebwerk", art: "anbau", faces: ["ny"], masse: 40, gruppe: "Antrieb" },
  rakete:   { name: "Raketentriebwerk", art: "anbau", faces: ["ny"], masse: 35, gruppe: "Antrieb" },
  servo:    { name: "Stellmotor", art: "anbau", faces: ["ny", "py"], masse: 15, gruppe: "Mechanik", gelenk: "servo" },
  mikro:    { name: "Micro Drive", art: "anbau", faces: ["ny", "py"], masse: 22, gruppe: "Mechanik", gelenk: "mikro" },
  scheinwerfer: { name: "Scheinwerfer", art: "anbau", faces: ["ny"], masse: 4, gruppe: "Mechanik" },
  leiter:   { name: "Leiter", art: "bau", faces: ALLE, masse: 5, gruppe: "Mechanik" },
  propeller: { name: "Propellermotor", art: "anbau", faces: ["ny"], masse: 30, gruppe: "Antrieb" },
  tank:     { name: "Treibstofftank", art: "bau", faces: ALLE, masse: 25, gruppe: "Antrieb" },
  kamera:   { name: "Kamera", art: "anbau", faces: ["ny"], masse: 4, gruppe: "Mechanik" },
  fallschirm: { name: "Fallschirm", art: "anbau", faces: ["ny"], masse: 10, gruppe: "Mechanik" },
  bruch:    { name: "Sollbruchstelle", art: "anbau", faces: ["ny", "py"], masse: 8, gruppe: "Mechanik", gelenk: "bruch" },
  explosive: { name: "Explosive", art: "anbau", faces: ["ny"], masse: 10, gruppe: "Mechanik" },
  autopilot: { name: "Autopilot", art: "bau", faces: ALLE, masse: 10, gruppe: "Mechanik" },
  reaktionsrad: { name: "Reaktionsrad", art: "bau", faces: ALLE, masse: 30, gruppe: "Mechanik" },
  motor:    { name: "Motor", art: "bau", faces: ALLE, masse: 40, gruppe: "Antrieb" },
  turbo:    { name: "Turbolader", art: "bau", faces: ALLE, masse: 18, gruppe: "Tuning" },
  lader:    { name: "Kompressor", art: "bau", faces: ALLE, masse: 26, gruppe: "Tuning" },
  nox:      { name: "NOx-Flasche", art: "bau", faces: ALLE, masse: 14, gruppe: "Tuning" },
  fernsteuerung: { name: "Fernsteuerung", art: "anbau", faces: ["ny"], masse: 8, gruppe: "Mechanik" },
  dock:     { name: "Dock", art: "anbau", faces: ["ny"], masse: 45, gruppe: "Mechanik" },
  sensormodul: { name: "Sensor-Kombimodul", art: "anbau", faces: ["ny"], masse: 60, gruppe: "Sensorik" },
  lidar:    { name: "Lidar-Kuppel", art: "anbau", faces: ["ny"], masse: 6, gruppe: "Sensorik" },
  radar:    { name: "Ortungsradar", art: "anbau", faces: ["ny"], masse: 8, gruppe: "Sensorik" },
  gyro:     { name: "Gyro-Kugel", art: "anbau", faces: ["ny"], masse: 5, gruppe: "Sensorik" },
  hoehe:    { name: "Radar-Höhenmesser", art: "anbau", faces: ["ny"], masse: 3, gruppe: "Sensorik" },
  kraft:    { name: "G-Kraft-Kristall", art: "anbau", faces: ["ny"], masse: 3, gruppe: "Sensorik" },
  unterboden: { name: "Unterbodenlicht", art: "anbau", faces: ["ny"], masse: 2, gruppe: "Neon" },
  strahler:   { name: "Flutlicht", art: "anbau", faces: ["ny"], masse: 5, gruppe: "Neon" },
  blinker:    { name: "Warnblinker", art: "anbau", faces: ["ny"], masse: 2, gruppe: "Neon" },
  blaulicht:  { name: "Rundumleuchte", art: "anbau", faces: ["ny"], masse: 4, gruppe: "Neon" },
  laser:      { name: "Laserstrahl", art: "anbau", faces: ["ny"], masse: 3, gruppe: "Neon" },
  funken:     { name: "Funkenschweif", art: "anbau", faces: ["ny"], masse: 3, gruppe: "Spuren" },
  regenbogen: { name: "Regenbogen-Abgas", art: "anbau", faces: ["ny"], masse: 4, gruppe: "Spuren" },
  staubspur:  { name: "Staubfahne", art: "anbau", faces: ["ny"], masse: 3, gruppe: "Spuren" },
  plasma:     { name: "Plasmaspur", art: "anbau", faces: ["ny"], masse: 4, gruppe: "Spuren" },
  konfetti:   { name: "Konfetti-Kanone", art: "anbau", faces: ["ny"], masse: 5, gruppe: "Spuren" },
  rauchwerfer: { name: "Rauchwerfer", art: "anbau", faces: ["ny"], masse: 8, gruppe: "Gadgets" },
  fackel:     { name: "Leuchtfackel", art: "anbau", faces: ["ny"], masse: 4, gruppe: "Gadgets" },
  stoersender: { name: "Störsender", art: "anbau", faces: ["ny"], masse: 6, gruppe: "Gadgets" },
  schild:     { name: "Schildgenerator", art: "anbau", faces: ["ny"], masse: 15, gruppe: "Gadgets" },
  feuerloescher: { name: "Feuerlöscher", art: "anbau", faces: ["ny"], masse: 6, gruppe: "Gadgets" },
  geschuetz: { name: "Geschütz", art: "anbau", faces: ALLE, masse: 30, gruppe: "Kampf", nurFight: true },
  verschluss: { name: "Geschützverschluss", art: "bau", faces: ALLE, masse: 20, gruppe: "Kampf", nurFight: true },
  munition: { name: "Munitionslager", art: "bau", faces: ALLE, masse: 45, gruppe: "Kampf", nurFight: true },
  schnellfeuer: { name: "Schnellfeuerkanone", art: "anbau", faces: ALLE, masse: 35, gruppe: "Kampf", nurFight: true }
};

export const LAGER_VOLUMEN = ZELLE * ZELLE * ZELLE;
export const LAGER_FUELLGRAD = 0.6;
export function munitionKapazitaet(kaliberMm) {
  const d = Math.max(GRENZEN.kaliber[0], Math.min(GRENZEN.kaliber[1], Number(kaliberMm) || 75)) / 1000;
  const patrone = Math.PI / 4 * d * d * (5.5 * d);
  return Math.max(1, Math.floor((LAGER_VOLUMEN * LAGER_FUELLGRAD) / patrone));
}

export const FIGHT_AKTIV_AUF_TOUCH = true;
export function fightVerfuegbar(touch) {
  return !touch || FIGHT_AKTIV_AUF_TOUCH;
}

export const KALIBER = { min: 25, max: 155 };
export const STANDARD_MOTOR_PS = 150;
const PS_PRO_LEISTUNG = 30;

export function teilMasse(p) {
  const m = TEILE[p.t]?.masse || 0;
  return p.t === "panzer" ? m * Math.max(20, Math.min(300, p.k?.staerke ?? 100)) / 100 : m;
}
export function planMasse(bauplan) {
  return bauplan.parts.reduce((s, p) => s + teilMasse(p), 0);
}

export const KANAL_TASTEN = {
  nick: ["arrowdown", "arrowup"],
  roll: ["arrowright", "arrowleft"],
  gier: ["e", "q"]
};

export const MIKRO_TEMPO = 30;
export const MIKRO_NEIGUNG = 15;

export const RAD_GROESSEN = { S: 0.22, M: 0.32, L: 0.45 };
export const GRENZEN = {
  winkel: [0, 180], schub: [0, 100000], dauer: [0.1, 3600], flaeche: [0, 1000], fov: [1, 170], kapazitaet: [1, 1000000], tempo: [0, 10000],
  reichweite: [0.5, 50], kraft: [0, 100000], ps: [20, 1500], druck: [0.2, 2], regler: [0.2, 3], daempf: [0, 3], neig: [5, 60], quer: [5, 70], kaliber: [25, 155], durchmesser: [25, 155],
  haltekraft: [0, 100000], drehkraft: [0, 100000], staerke: [20, 300], auftrieb: [0, 1000], messweite: [5, 1000], alarm: [0, 1000]
};

export const SITZ_RECHTE = [["fahren", "Fahren (WASD, Bremse)"], ["flug", "Flug (Triebwerke, Ruder)"], ["kampf", "Kampf (Geschütze)"], ["mechanik", "Mechanik & Extras"]];
export const RECHTE_GRUPPE = {
  nox: "fahren",
  autopilot: "mechanik",
  duese: "flug", rakete: "flug", propeller: "flug", steuerflaeche: "flug",
  geschuetz: "kampf", verschluss: "kampf", schnellfeuer: "kampf",
  servo: "mechanik", mikro: "mechanik", bruch: "mechanik", fallschirm: "mechanik", kamera: "mechanik", nebel: "mechanik", explosive: "mechanik", scheinwerfer: "mechanik",
  unterboden: "mechanik", strahler: "mechanik", blinker: "mechanik", blaulicht: "mechanik", laser: "mechanik", konfetti: "mechanik",
  rauchwerfer: "mechanik", fackel: "mechanik", stoersender: "mechanik", schild: "mechanik", feuerloescher: "mechanik"
};
export const GESCHOSS_ARTEN = ["he", "ap", "heat"];
export const RAD_TIEFE = 0.05;

export function standardEinstellungen(typ, bauplan) {
  switch (typ) {
    case "rad_lenk": return { winkel: 35, groesse: "M", antrieb: true, umkehr: "auto" };
    case "rad_fest": return { groesse: "M", antrieb: true };
    case "rad_bock": return { groesse: "S" };
    case "auspuff": return { farbe: "#5b5f66" };
    case "nebel": return { farbe: "#e8f0ff", taste: "f" };
    case "duese": return { taste: "shift", schub: 4 };
    case "rakete": return { taste: "r", schub: 14, dauer: 3 };
    case "fallschirm": return { taste: "p", flaeche: 12, farbe: "#ff6a1a" };
    case "scheinwerfer": return { taste: "l", farbe: "#fff6d0" };
    case "explosive": return { taste: "z", farbe: "#ffffff", reichweite: 3, kraft: 25 };
    case "propeller": return { plus: "g", minus: "h", schub: 4, tempo: 80 };
    case "tank": return { kapazitaet: 60 };
    case "motor": return { ps: STANDARD_MOTOR_PS };
    case "fernsteuerung": return { taste: "4" };
    case "turbo": return { druck: 0.8 };
    case "autopilot": return { fm: "auto", fl: [], rad: true, tw: true, fw: true, regler: 1, daempf: 1, neig: 25, quer: 35 };
    case "sensormodul": return { messweite: 300, alarm: 5, farbe: "#7de0ff" };
    case "lader": return { druck: 0.5 };
    case "nox": return { taste: "shift", ps: 100, dauer: 12 };
    case "lidar": return { messweite: 120, alarm: 8, farbe: "#2fe6ff" };
    case "radar": return { messweite: 250, farbe: "#ff9a2b" };
    case "gyro": return { farbe: "#a78bff" };
    case "hoehe": return { messweite: 400, alarm: 3, farbe: "#4dffb4" };
    case "kraft": return { alarm: 4, farbe: "#35f0a0" };
    case "unterboden": return { taste: "n", farbe: "#ff2bd6" };
    case "strahler": return { taste: "7", farbe: "#e8f4ff" };
    case "blinker": return { taste: "8", farbe: "#ffa31a" };
    case "blaulicht": return { taste: "j", farbe: "#2f6bff" };
    case "laser": return { taste: "9", farbe: "#ff2b2b", messweite: 60 };
    case "funken": return { farbe: "#ffb347" };
    case "regenbogen": return {};
    case "staubspur": return { farbe: "#b59a73" };
    case "plasma": return { farbe: "#6fb7ff" };
    case "konfetti": return { taste: "0" };
    case "rauchwerfer": return { taste: "g", farbe: "#d9dde3" };
    case "fackel": return { taste: "h", farbe: "#ff5a2a" };
    case "stoersender": return { taste: "b", farbe: "#7dffb0" };
    case "schild": return { taste: "v", farbe: "#4dd2ff", reichweite: 3 };
    case "feuerloescher": return { taste: "u" };
    case "geschuetz": return { kaliber: 75 };
    case "verschluss": return { taste: "t", durchmesser: 75, geschoss: "he", wechsel: "o" };
    case "munition": return { kaliber: 75, geschoss: "he" };
    case "schnellfeuer": return { taste: "y", kaliber: 30 };
    case "panzer": return { staerke: 100 };
    case "helium": return { auftrieb: 45 };
    case "sitz": return { fahren: true, flug: true, kampf: true, mechanik: true, fremd: false };
    case "fluegel": return { flaeche: 4 };
    case "steuerflaeche": return { flaeche: 1.5, winkel: 25, kanal: "nick", plus: KANAL_TASTEN.nick[0], minus: KANAL_TASTEN.nick[1], gegenlauf: false };
    case "kamera": {
      const belegt = new Set((bauplan?.parts || []).filter(p => p.t === "kamera").map(p => p.k?.taste));
      return { taste: ["v", "b", "n", "u", "5", "6"].find(t => !belegt.has(t)) || "v", fov: 70 };
    }
    case "servo": return { plus: "e", minus: "q", winkel: 90, tempo: 90, modus: "winkel", haltekraft: 100, drehkraft: 100, richt: false };
    case "mikro": return { plus: "e", minus: "q", hoch: "arrowup", runter: "arrowdown", tempo: MIKRO_TEMPO, haltekraft: 100, drehkraft: 100, richt: false };
    case "bruch": {
      const used = new Set((bauplan?.parts || []).filter(p => p.t === "bruch").map(p => p.k?.taste));
      let n = 1;
      while (used.has(String(n)) && n < 9) n++;
      return { taste: String(n) };
    }
    default: return {};
  }
}

export const FARBEN = [
  "#1a1c20", "#e5484d", "#f5a524", "#ffd43b", "#46b96b",
  "#2f9ee0", "#6e56cf", "#f2f2f2", "#8b8f98", "#9a6b3f"
];

export const PAKET_FARBEN = {
  farben_gold: ["#d4af37", "#c0c4cc", "#b87333", "#cd7f32", "#878681"],
  farben_tarn: ["#6b7a3a", "#c2a878", "#4a545c", "#2f4a2c", "#1b2128"]
};

export const PAKET_TEILE = {
  engines: ["turbo", "lader", "nox"],
  sensorik: ["lidar", "radar", "gyro", "hoehe", "kraft", "sensormodul"],
  neon: ["unterboden", "strahler", "blinker", "blaulicht", "laser"],
  spuren: ["funken", "regenbogen", "staubspur", "plasma", "konfetti"],
  gadgets: ["rauchwerfer", "fackel", "stoersender", "schild", "feuerloescher"],
  remote: ["fernsteuerung"]
};
export const PAKET_NAMEN = {
  engines: ["Engines Plus", "Engines Plus"],
  navigation: ["Navigation", "Navigation"],
  neon: ["Neon", "Neon"],
  spuren: ["Spuren-Effekte", "Trail effects"],
  gadgets: ["Gadgets", "Gadgets"],
  remote: ["Remote Controls", "Remote Controls"],
  farben_gold: ["Gold & Metall", "Gold & metal"],
  farben_tarn: ["Tarnfarben", "Camouflage"],
  sensorik: ["Sensorik", "Sensors"]
};
const FARBE_PAKET = new Map(Object.entries(PAKET_FARBEN).flatMap(([id, f]) => f.map(c => [c, id])));
const TEIL_PAKET = new Map(Object.entries(PAKET_TEILE).flatMap(([id, t]) => t.map(x => [x, id])));
export function paketFilter(plan, besitz, admin = false) {
  if (admin) return { plan, fehlend: [] };
  const fehlend = new Set();
  const parts = plan.parts.filter(p => {
    const luecke = [TEIL_PAKET.get(p.t), FARBE_PAKET.get(String(p.c).toLowerCase())].filter(id => id && !besitz.has(id));
    luecke.forEach(id => fehlend.add(id));
    return !luecke.length;
  });
  return fehlend.size ? { plan: { ...plan, parts }, fehlend: [...fehlend] } : { plan, fehlend: [] };
}

const cellKey = (x, y, z) => `${x},${y},${z}`;

export function inBauraum(x, y, z) {
  return x >= -BAU_X && x < BAU_X && z >= -BAU_Z && z < BAU_Z && y >= 0 && y < BAU_Y;
}

export const ADMIN_NAME = "kroxenstudios";
export const ADMIN_REICHWEITE = 1000;

export function kompakt(plan) {
  return {
    v: 1,
    parts: plan.parts.map(p => {
      const a = [p.t, p.x, p.y, p.z, p.o, p.c];
      if (p.k && Object.keys(p.k).length) a.push(p.k);
      return a;
    })
  };
}
const ausKompakt = a => ({ t: a[0], x: a[1], y: a[2], z: a[3], o: a[4], c: a[5], k: a[6] });

const ALT_BELEGT = { strahler: "m", blinker: "x", laser: "c", konfetti: "k" };

export function bereinige(raw, opts = {}) {
  const parts = [];
  const used = new Set();
  const list = Array.isArray(raw?.parts) ? raw.parts : [];

  for (let p of list) {
    if (Array.isArray(p)) p = ausKompakt(p);
    if (typeof p?.t !== "string" || !Object.hasOwn(TEILE, p.t)) continue;
    const x = Math.trunc(Number(p.x)), y = Math.trunc(Number(p.y)), z = Math.trunc(Number(p.z));
    if (![x, y, z].every(Number.isFinite) || !inBauraum(x, y, z)) continue;
    const key = cellKey(x, y, z);
    if (used.has(key)) continue;
    const o = Math.trunc(Number(p.o));
    const c = typeof p.c === "string" && /^#[0-9a-f]{6}$/i.test(p.c) ? p.c : FARBEN[0];
    const k = { ...standardEinstellungen(p.t), ...bereinigeEinstellungen(p.t, p.k, !!opts.admin) };
    if (k.taste && ALT_BELEGT[p.t] === k.taste) k.taste = standardEinstellungen(p.t).taste;
    used.add(key);
    parts.push({ t: p.t, x, y, z, o: o >= 0 && o < 24 ? o : 0, c, k });
  }
  return { v: 1, parts };
}

function bereinigeEinstellungen(typ, k, admin = false) {
  if (!k || typeof k !== "object") return {};
  const out = {};
  const taste = v => (typeof v === "string" ? v.toLowerCase().slice(0, 12) : undefined);
  const zahl = (v, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : undefined;
  };
  const farbe = v => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  const set = (name, value) => { if (value !== undefined) out[name] = value; };

  set("winkel", zahl(k.winkel, ...GRENZEN.winkel));
  set("groesse", ["S", "M", "L"].includes(k.groesse) ? k.groesse : undefined);
  set("antrieb", typeof k.antrieb === "boolean" ? k.antrieb : undefined);
  set("umkehr", ["auto", "nein", "ja"].includes(k.umkehr) ? k.umkehr : undefined);
  set("farbe", farbe(k.farbe));
  set("taste", taste(k.taste));
  set("plus", taste(k.plus));
  set("minus", taste(k.minus));
  set("hoch", typ === "mikro" ? taste(k.hoch) : undefined);
  set("runter", typ === "mikro" ? taste(k.runter) : undefined);
  set("schub", zahl(k.schub, ...GRENZEN.schub));
  set("dauer", zahl(k.dauer, ...GRENZEN.dauer));
  set("flaeche", zahl(k.flaeche, ...GRENZEN.flaeche));
  set("kanal", ["nick", "roll", "gier"].includes(k.kanal) ? k.kanal : undefined);
  set("gegenlauf", typeof k.gegenlauf === "boolean" ? k.gegenlauf : undefined);
  set("fov", zahl(k.fov, ...GRENZEN.fov));
  set("kapazitaet", zahl(k.kapazitaet, ...GRENZEN.kapazitaet));
  set("tempo", zahl(k.tempo, 0, typ === "mikro" ? MIKRO_TEMPO : GRENZEN.tempo[1]));
  set("reichweite", zahl(k.reichweite, GRENZEN.reichweite[0], admin ? ADMIN_REICHWEITE : GRENZEN.reichweite[1]));
  set("kraft", zahl(k.kraft, ...GRENZEN.kraft));
  set("ps", zahl(k.ps ?? (Number.isFinite(Number(k.leistung)) ? Number(k.leistung) * PS_PRO_LEISTUNG : undefined), ...GRENZEN.ps));
  set("kaliber", zahl(k.kaliber, ...GRENZEN.kaliber));
  set("druck", typ === "turbo" || typ === "lader" ? zahl(k.druck, ...GRENZEN.druck) : undefined);
  set("durchmesser", zahl(k.durchmesser, ...GRENZEN.durchmesser));
  set("geschoss", GESCHOSS_ARTEN.includes(k.geschoss) ? k.geschoss : undefined);
  set("auftrieb", typ === "helium" ? zahl(k.auftrieb, ...GRENZEN.auftrieb) : undefined);
  const sensor = ["lidar", "radar", "hoehe", "laser", "sensormodul"].includes(typ);
  set("messweite", sensor ? zahl(k.messweite, ...GRENZEN.messweite) : undefined);
  set("alarm", ["lidar", "hoehe", "kraft", "sensormodul"].includes(typ) ? zahl(k.alarm, ...GRENZEN.alarm) : undefined);
  if (typ === "autopilot") {
    set("fm", ["auto", "wahl", "keine"].includes(k.fm) ? k.fm : undefined);
    set("fl", Array.isArray(k.fl) ? k.fl.filter(x => typeof x === "string").slice(0, 16).map(x => x.toLowerCase().slice(0, 25)) : undefined);
    for (const r of ["rad", "tw", "fw"]) set(r, typeof k[r] === "boolean" ? k[r] : undefined);
    for (const r of ["regler", "daempf", "neig", "quer"]) set(r, zahl(k[r], ...GRENZEN[r]));
    for (const r of ["np", "nm", "rp", "rm", "gp", "gm"]) set(r, taste(k[r]) || undefined);
  }
  if (typ === "sitz") for (const r of [...SITZ_RECHTE.map(x => x[0]), "fremd"]) set(r, typeof k[r] === "boolean" ? k[r] : undefined);
  set("staerke", typ === "panzer" ? zahl(k.staerke, ...GRENZEN.staerke) : undefined);
  set("wechsel", typ === "verschluss" ? taste(k.wechsel) : undefined);
  set("haltekraft", zahl(k.haltekraft, ...GRENZEN.haltekraft));
  set("drehkraft", zahl(k.drehkraft, ...GRENZEN.drehkraft));
  set("modus", ["winkel", "dauer"].includes(k.modus) ? k.modus : undefined);
  set("richt", (typ === "servo" || typ === "mikro") && typeof k.richt === "boolean" ? k.richt : undefined);
  const name = typeof k.name === "string" ? k.name.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 10) : "";
  set("name", name || undefined);
  return out;
}

export function zellenMap(bauplan) {
  const map = new Map();
  bauplan.parts.forEach((p, i) => map.set(cellKey(p.x, p.y, p.z), i));
  return map;
}

export function teilAn(map, x, y, z) {
  return map.get(cellKey(x, y, z));
}

export function weltFlaechen(part) {
  const m = ORIENT[part.o];
  return TEILE[part.t].faces.map(f => ({ name: f, dir: matVec(m, FACE_VEC[f]) }));
}

export function teilAchse(part, local = [0, 1, 0]) {
  return matVec(ORIENT[part.o], local);
}

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const sameDir = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const hasFace = (part, dir) => weltFlaechen(part).some(f => sameDir(f.dir, dir));

export function sprengZiele(bauplan, ana, i, pos = null, reichweite = null) {
  const parts = bauplan.parts;
  const lad = parts[i];
  const r = reichweite ?? lad.k?.reichweite ?? 3;
  const mitte = n => (pos ? pos(n) : zellMitte(parts[n]));
  const m0 = mitte(i);
  const map = zellenMap(bauplan);
  const gebunden = new Set();
  for (const g of ana.gelenke) { gebunden.add(g.teil); gebunden.add(g.other); }
  const out = [];
  parts.forEach((p, n) => {
    const def = TEILE[p.t];
    if (n === i || def.sprengfest || def.gelenk || p.t === "sitz" || gebunden.has(n)) return;
    const c = mitte(n);
    if (Math.hypot(c[0] - m0[0], c[1] - m0[1], c[2] - m0[2]) > r) return;
    for (const d of DIRS) {
      const j = teilAn(map, p.x + d[0], p.y + d[1], p.z + d[2]);
      if (j !== undefined && TEILE[parts[j].t].sprengfest) return;
    }
    out.push(n);
  });
  return out;
}

export function analysiere(bauplan) {
  const parts = bauplan.parts;
  const map = zellenMap(bauplan);
  const parent = parts.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => { parent[find(a)] = find(b); };
  const gelenkKanten = [];

  for (let i = 0; i < parts.length; i++) {
    const a = parts[i];
    for (const d of DIRS) {
      const j = teilAn(map, a.x + d[0], a.y + d[1], a.z + d[2]);
      if (j === undefined || j < i) continue;
      const b = parts[j];
      const nd = [-d[0], -d[1], -d[2]];
      if (!hasFace(a, d) || !hasFace(b, nd)) continue;

      const aHead = TEILE[a.t].gelenk && sameDir(teilAchse(a), d);
      const bHead = TEILE[b.t].gelenk && sameDir(teilAchse(b), nd);

      if (aHead) gelenkKanten.push({ owner: i, other: j, dir: d });
      else if (bHead) gelenkKanten.push({ owner: j, other: i, dir: nd });
      else union(i, j);
    }
  }

  const bodyOf = new Array(parts.length);
  const bodies = [];
  const rootToBody = new Map();
  for (let i = 0; i < parts.length; i++) {
    const r = find(i);
    if (!rootToBody.has(r)) {
      rootToBody.set(r, bodies.length);
      bodies.push({ parts: [] });
    }
    bodyOf[i] = rootToBody.get(r);
    bodies[bodyOf[i]].parts.push(i);
  }

  const gelenke = [];
  for (const k of gelenkKanten) {
    const a = bodyOf[k.owner], b = bodyOf[k.other];
    if (a === b) continue;
    gelenke.push({
      art: TEILE[parts[k.owner].t].gelenk,
      teil: k.owner,
      bodyA: a,
      bodyB: b,
      dir: k.dir,
      other: k.other
    });
  }

  for (const body of bodies) {
    let m = 0, x = 0, y = 0, z = 0;
    for (const i of body.parts) {
      const p = parts[i];
      const pm = teilMasse(p);
      const c = zellMitte(p);
      m += pm; x += c[0] * pm; y += c[1] * pm; z += c[2] * pm;
    }
    body.masse = m;
    body.ursprung = [x / m, y / m, z / m];
  }

  const sitz = parts.findIndex(p => p.t === "sitz");
  return { bodies, bodyOf, gelenke, sitz, sitzBody: sitz >= 0 ? bodyOf[sitz] : -1 };
}

export function zellMitte(p) {
  return [(p.x + 0.5) * ZELLE, (p.y + 0.5) * ZELLE, (p.z + 0.5) * ZELLE];
}

export function bodenAbstand(bauplan, radTiefe = 0) {
  let lowest = Infinity;
  for (const p of bauplan.parts) {
    const c = zellMitte(p);
    const def = TEILE[p.t];
    let bottom;
    if (def.rad) bottom = c[1] - radRadius(p) - radTiefe;
    else bottom = c[1] - ZELLE / 2;
    lowest = Math.min(lowest, bottom);
  }
  return Number.isFinite(lowest) ? -lowest : 0;
}

export function radRadius(p) {
  return RAD_GROESSEN[p.k?.groesse] || (p.t === "rad_bock" ? RAD_GROESSEN.S : RAD_GROESSEN.M);
}

export function pruefePlatz(bauplan, teil) {
  if (!inBauraum(teil.x, teil.y, teil.z)) return "Außerhalb des Bauraums";
  const map = zellenMap(bauplan);
  if (teilAn(map, teil.x, teil.y, teil.z) !== undefined) return "Platz belegt";
  const def = TEILE[teil.t];
  if (def.max && bauplan.parts.filter(p => p.t === teil.t).length >= def.max) {
    return `Nur ${def.max} ${def.name} erlaubt`;
  }
  if (def.seiteNoetig && teilAchse(teil)[1] !== 0) return "Räder gehören an eine Seitenfläche";
  return null;
}

export function starterKart() {
  const parts = [];
  const add = (t, x, y, z, o = 0, c = "#e5484d", k) =>
    parts.push({ t, x, y, z, o, c, k: { ...standardEinstellungen(t, { parts }), ...(k || {}) } });

  for (let z = -3; z <= 2; z++) {
    for (let x = -1; x <= 0; x++) add("block", x, 0, z, 0, z === -3 ? "#2b2f36" : "#e5484d");
  }
  add("sitz", -1, 1, 0, 0, "#2b2f36");
  add("block", 0, 1, 0, 0, "#e5484d");
  add("keil", -1, 1, -2, 0, "#e5484d");
  add("keil", 0, 1, -2, 0, "#e5484d");
  add("block", -1, 1, 2, 0, "#e5484d");
  add("block", 0, 1, 2, 0, "#e5484d");

  const links = orientFromUp([-1, 0, 0]);
  const rechts = orientFromUp([1, 0, 0]);
  const hinten = orientFromUp([0, 0, 1]);
  add("rad_lenk", -2, 0, -2, links, "#2b2f36");
  add("rad_lenk", 1, 0, -2, rechts, "#2b2f36");
  add("rad_fest", -2, 0, 1, links, "#2b2f36");
  add("rad_fest", 1, 0, 1, rechts, "#2b2f36");
  add("auspuff", 0, 0, 3, hinten, "#8b8f98");
  return { v: 1, parts };
}

export function orientAchsen(yDir, zDir) {
  for (let i = 0; i < ORIENT.length; i++) {
    const y = matVec(ORIENT[i], [0, 1, 0]), z = matVec(ORIENT[i], [0, 0, 1]);
    if (y.every((v, k) => v === yDir[k]) && z.every((v, k) => v === zDir[k])) return i;
  }
  return 0;
}

const C = { rot: "#e5484d", orange: "#f5a524", gelb: "#ffd43b", gruen: "#46b96b", blau: "#2f9ee0", weiss: "#f2f2f2", grau: "#8b8f98", dunkel: "#2b2f36" };

function baue(fn) {
  const parts = [];
  const add = (t, x, y, z, o = 0, c = C.grau, k = {}) =>
    parts.push({ t, x, y, z, o, c, k: { ...standardEinstellungen(t, { parts }), ...k } });
  fn(add, {
    links: orientFromUp([-1, 0, 0]), rechts: orientFromUp([1, 0, 0]),
    hinten: orientFromUp([0, 0, 1]), vorne: orientFromUp([0, 0, -1]),
    oben: orientFromUp([0, 1, 0]), unten: orientFromUp([0, -1, 0])
  });
  return bereinige({ v: 1, parts });
}

export const VORLAGEN_SICHTBAR = ["kart"];
export const VORLAGEN = [
  { id: "kart", name: "Kart", bauen: () => bereinige(starterKart()) },

  { id: "panzer", name: "Panzer", bauen: () => baue((add, o) => {
    const oliv = "#5d6b3f", dunkel = "#3f4a2b";
    for (let z = -3; z <= 3; z++) for (let x = -1; x <= 1; x++) {
      if (x === 0 && z === 3) add("motor", 0, 0, 3, 0, C.dunkel, { ps: 250 });
      else add(z === -3 ? "panzer" : "block", x, 0, z, 0, z === -3 ? dunkel : oliv);
    }
    for (let x = -1; x <= 1; x++) add("keil", x, 1, -3, 0, dunkel);
    add("sitz", 0, 1, 2, 0, C.dunkel);
    add("block", -1, 1, 3, 0, oliv); add("block", 1, 1, 3, 0, oliv); add("block", 0, 1, 3, 0, oliv);
    add("rad_lenk", -2, 0, -2, o.links, C.dunkel, { winkel: 30 });
    add("rad_lenk", 2, 0, -2, o.rechts, C.dunkel, { winkel: 30 });
    add("rad_fest", -2, 0, 0, o.links, C.dunkel); add("rad_fest", 2, 0, 0, o.rechts, C.dunkel);
    add("rad_fest", -2, 0, 2, o.links, C.dunkel); add("rad_fest", 2, 0, 2, o.rechts, C.dunkel);
    add("servo", 0, 1, -1, 0, C.grau, { modus: "dauer", plus: "e", minus: "q", tempo: 45 });
    add("block", 0, 2, -1, 0, oliv); add("block", -1, 2, -1, 0, oliv);
    add("block", 0, 2, 0, 0, oliv); add("block", -1, 2, 0, 0, oliv);
    add("kamera", -1, 2, -2, o.vorne, C.rot);
    add("servo", 1, 2, -1, o.rechts, C.grau, { modus: "winkel", plus: "arrowup", minus: "arrowdown", winkel: 18, tempo: 25 });
    add("verschluss", 2, 2, -1, 0, C.dunkel, { durchmesser: 90, taste: "t", geschoss: "ap", wechsel: "o" });
    add("geschuetz", 2, 2, -2, o.vorne, C.grau, { kaliber: 90 });
    add("munition", 2, 2, 0, 0, C.dunkel, { kaliber: 90, geschoss: "ap" });
    add("munition", 2, 3, -1, 0, C.dunkel, { kaliber: 90, geschoss: "he" });
    add("munition", 3, 2, -1, 0, C.dunkel, { kaliber: 90, geschoss: "heat" });
  }) },

  { id: "dragster", name: "Dragster", bauen: () => baue((add, o) => {
    for (let z = -5; z <= 3; z++) add("block", 0, 0, z, 0, z % 3 === 0 ? C.weiss : C.orange);
    add("sitz", 0, 1, 0, 0, C.dunkel);
    add("rakete", 0, 0, 4, o.hinten, C.grau, { dauer: 4, schub: 16 });
    add("fallschirm", 0, 1, 3, o.oben, C.grau, { flaeche: 14 });
    add("kamera", 0, 0, -6, o.vorne, C.rot);
    add("rad_lenk", -1, 0, -4, o.links, C.dunkel, { winkel: 25 });
    add("rad_lenk", 1, 0, -4, o.rechts, C.dunkel, { winkel: 25 });
    add("rad_fest", -1, 0, 2, o.links, C.dunkel);
    add("rad_fest", 1, 0, 2, o.rechts, C.dunkel);
  }) },

  { id: "wagen", name: "Einkaufswagen", bauen: () => baue((add, o) => {
    for (let x = 0; x <= 1; x++) for (let z = 0; z <= 2; z++) add("block", x, 1, z, 0, C.grau);
    for (let x = 0; x <= 1; x++) add("block", x, 0, 2, 0, C.grau);
    add("sitz", 0, 2, 1, 0, C.dunkel);
    add("block", 1, 2, 1, 0, C.grau);
    add("rad_bock", 0, 0, 0, o.unten, C.dunkel);
    add("rad_bock", 1, 0, 0, o.unten, C.dunkel);
    add("rad_fest", -1, 0, 2, o.links, C.dunkel, { antrieb: false });
    add("rad_fest", 2, 0, 2, o.rechts, C.dunkel, { antrieb: false });
    add("duese", 0, 1, 3, o.hinten, C.grau, { schub: 1.5 });
    add("duese", 1, 1, 3, o.hinten, C.grau, { schub: 1.5 });
    add("duese", -1, 1, 1, o.links, C.grau, { schub: 1.2, taste: "d" });
    add("duese", 2, 1, 1, o.rechts, C.grau, { schub: 1.2, taste: "a" });
    add("nebel", 1, 2, 2, o.oben, C.weiss);
  }) },
  { id: "gelaende", name: "Geländewagen", bauen: () => baue((add, o) => {
    for (let z = -3; z <= 3; z++) for (let x = -1; x <= 0; x++) add("block", x, 0, z, 0, C.gruen);
    add("sitz", -1, 1, 0, 0, C.dunkel);
    add("sitz", 0, 1, 0, 0, C.dunkel);
    add("keil", -1, 1, -2, 0, C.gruen);
    add("keil", 0, 1, -2, 0, C.gruen);
    add("block", -1, 1, 2, 0, C.dunkel);
    add("block", 0, 1, 2, 0, C.dunkel);
    add("kamera", 0, 0, -4, o.vorne, C.dunkel);
    add("auspuff", -1, 0, 4, o.hinten, C.grau);
    add("rad_lenk", -2, 0, -3, o.links, C.dunkel, { groesse: "L", winkel: 30 });
    add("rad_lenk", 1, 0, -3, o.rechts, C.dunkel, { groesse: "L", winkel: 30 });
    add("rad_fest", -2, 0, 2, o.links, C.dunkel, { groesse: "L" });
    add("rad_fest", 1, 0, 2, o.rechts, C.dunkel, { groesse: "L" });
  }) },

  { id: "flugzeug", name: "Flugzeug", bauen: () => baue((add, o) => {
    for (let z = -3; z <= 2; z++) add("block", 0, 0, z, 0, C.weiss);
    add("sitz", 0, 1, -1, 0, C.dunkel);
    add("kamera", 0, 0, -4, o.vorne, C.rot);
    for (const x of [-2, -1, 1, 2]) for (const z of [0, 1]) add("fluegel", x, 0, z, 0, C.rot);
    for (const z of [0, 1]) {
      add("steuerflaeche", -3, 0, z, 0, C.gelb, { kanal: "roll", plus: "arrowright", minus: "arrowleft", gegenlauf: true, flaeche: 0.6, winkel: 12 });
      add("steuerflaeche", 3, 0, z, 0, C.gelb, { kanal: "roll", plus: "arrowright", minus: "arrowleft", flaeche: 0.6, winkel: 12 });
    }
    add("fluegel", -1, 0, 3, 0, C.rot, { flaeche: 3 });
    add("fluegel", 1, 0, 3, 0, C.rot, { flaeche: 3 });
    add("steuerflaeche", 0, 0, 3, 0, C.gelb, { kanal: "nick", flaeche: 1.2, winkel: 20 });
    add("steuerflaeche", 0, 0, 4, 0, C.gelb, { kanal: "nick", flaeche: 1.2, winkel: 20 });
    const senkrecht = orientAchsen([1, 0, 0], [0, 0, 1]);
    add("steuerflaeche", 0, 1, 4, senkrecht, C.rot, { kanal: "gier", plus: "e", minus: "q", flaeche: 1.5, winkel: 20 });
    add("steuerflaeche", 0, 2, 4, senkrecht, C.rot, { kanal: "gier", plus: "e", minus: "q", flaeche: 1.5, winkel: 20 });
    add("rakete", 0, 0, 5, o.hinten, C.grau, { dauer: 6, schub: 9 });
    add("rad_lenk", -1, 0, -3, o.links, C.dunkel);
    add("rad_lenk", 1, 0, -3, o.rechts, C.dunkel);
    add("rad_fest", -1, 0, 2, o.links, C.dunkel);
    add("rad_fest", 1, 0, 2, o.rechts, C.dunkel);
  }) },
  { id: "kran", name: "Kranwagen", bauen: () => baue((add, o) => {
    for (let z = -3; z <= 2; z++) for (let x = -1; x <= 0; x++) add("block", x, 0, z, 0, C.gelb);
    add("sitz", -1, 1, 0, 0, C.dunkel);
    add("servo", 0, 1, 1, 0, C.grau, { winkel: 120 });
    for (let z = 1; z >= -2; z--) add("block", 0, 2, z, 0, C.orange);
    add("keil", 0, 2, -3, 0, C.dunkel);
    add("rad_lenk", -2, 0, -2, o.links, C.dunkel);
    add("rad_lenk", 1, 0, -2, o.rechts, C.dunkel);
    add("rad_fest", -2, 0, 1, o.links, C.dunkel);
    add("rad_fest", 1, 0, 1, o.rechts, C.dunkel);
  }) },

  { id: "zug", name: "Zugmaschine mit Anhänger", bauen: () => baue((add, o) => {
    for (let z = -3; z <= 2; z++) add("block", 0, 0, z, 0, C.blau);
    add("sitz", 0, 1, 0, 0, C.dunkel);
    add("rad_lenk", -1, 0, -2, o.links, C.dunkel);
    add("rad_lenk", 1, 0, -2, o.rechts, C.dunkel);
    add("rad_fest", -1, 0, 1, o.links, C.dunkel);
    add("rad_fest", 1, 0, 1, o.rechts, C.dunkel);
    add("bruch", 0, 0, 3, o.hinten, C.gelb, { taste: "1" });
    for (let z = 4; z <= 6; z++) add("block", 0, 0, z, 0, C.grau);
    add("rad_fest", -1, 0, 5, o.links, C.dunkel, { antrieb: false });
    add("rad_fest", 1, 0, 5, o.rechts, C.dunkel, { antrieb: false });
    add("kamera", 0, 0, 7, o.hinten, C.rot);
  }) },
  { id: "bus", name: "Reisebus", bauen: () => baue((add, o) => {
    add("sitz", 0, 0, -6, 0, C.dunkel);
    for (let z = -8; z <= 8; z++) {
      for (let x = -1; x <= 1; x++) {
        if (x === 0 && z === -6) continue;
        const kante = z === -8 || z === 8;
        const sitzPlatz = x !== 0 && z >= -5 && z <= 5 && (z + 5) % 2 === 0;
        if (sitzPlatz) add("sitz", x, 0, z, 0, C.blau);
        else add(kante ? "block" : "halb", x, 0, z, 0, kante ? C.gelb : C.grau);
      }
    }
    for (const x of [-1, 1]) for (const z of [-7, -4, -1, 2, 5, 7]) for (const y of [1, 2]) add("block", x, y, z, 0, C.gelb);
    for (const z of [-8, 8]) for (let x = -1; x <= 1; x++) for (const y of [1, 2]) add("block", x, y, z, 0, C.gelb);
    for (let z = -8; z <= 8; z++) for (let x = -1; x <= 1; x++) add("halb", x, 3, z, 0, C.weiss);
    add("scheinwerfer", -1, 0, -9, o.vorne, C.weiss);
    add("scheinwerfer", 1, 0, -9, o.vorne, C.weiss);
    add("kamera", 0, 2, -9, o.vorne, C.dunkel);
    for (let y = 0; y <= 3; y++) add("leiter", 0, y, 9, 0, C.grau);
    add("auspuff", 1, 0, 9, o.hinten, C.grau);
    add("rad_lenk", -2, 0, -6, o.links, C.dunkel, { groesse: "L", winkel: 28 });
    add("rad_lenk", 2, 0, -6, o.rechts, C.dunkel, { groesse: "L", winkel: 28 });
    for (const z of [4, 6]) {
      add("rad_fest", -2, 0, z, o.links, C.dunkel, { groesse: "L" });
      add("rad_fest", 2, 0, z, o.rechts, C.dunkel, { groesse: "L" });
    }
  }) },

  { id: "rakete_gross", name: "Raumrakete", bauen: () => baue((add, o) => {
    const unten = orientFromUp([0, -1, 0]);
    add("sitz", 0, 7, 0, 0, C.dunkel);
    add("sitz", 1, 7, 0, 0, C.dunkel);
    for (let y = 1; y <= 8; y++) for (const x of [0, 1]) for (const z of [0, 1]) {
      if (y === 7 && z === 0) continue;
      add("block", x, y, z, 0, y % 3 === 0 ? C.rot : C.weiss);
    }
    add("ecke", 0, 9, 0, orientFromYawTilt(0, 0), C.rot);
    add("ecke", 1, 9, 0, orientFromYawTilt(3, 0), C.rot);
    add("ecke", 1, 9, 1, orientFromYawTilt(2, 0), C.rot);
    add("ecke", 0, 9, 1, orientFromYawTilt(1, 0), C.rot);
    for (const x of [0, 1]) for (const z of [0, 1]) add("rakete", x, 0, z, unten, C.grau, { dauer: 8, schub: 22 });
    const flosseX = orientAchsen([1, 0, 0], [0, 1, 0]), flosseZ = orientAchsen([0, 0, 1], [0, 1, 0]);
    for (const y of [1, 2]) {
      for (const z of [0, 1]) { add("fluegel", -1, y, z, flosseX, C.rot, { flaeche: 2 }); add("fluegel", 2, y, z, flosseX, C.rot, { flaeche: 2 }); }
      for (const x of [0, 1]) { add("fluegel", x, y, -1, flosseZ, C.rot, { flaeche: 2 }); add("fluegel", x, y, 2, flosseZ, C.rot, { flaeche: 2 }); }
    }
    add("fallschirm", -1, 6, 0, orientFromUp([-1, 0, 0]), C.grau, { flaeche: 30 });
    add("kamera", 0, 8, -1, orientFromUp([0, 0, -1]), C.dunkel);
  }) },

  { id: "prop", name: "Propellerflugzeug", bauen: () => baue((add, o) => {
    add("sitz", 0, 1, -2, 0, C.dunkel);
    add("sitz", 0, 1, 0, 0, C.dunkel);
    for (let z = -5; z <= 3; z++) add("block", 0, 0, z, 0, C.weiss);
    add("tank", 0, 1, -4, 0, C.rot, { kapazitaet: 120 });
    add("scheinwerfer", 0, 0, -6, o.vorne, C.gelb);
    for (const x of [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]) for (const z of [0, 1]) add("fluegel", x, 0, z, 0, C.rot, { flaeche: 3 });
    for (const z of [0, 1]) {
      add("steuerflaeche", -6, 0, z, 0, C.gelb, { kanal: "roll", plus: "arrowright", minus: "arrowleft", gegenlauf: true, flaeche: 1, winkel: 12 });
      add("steuerflaeche", 6, 0, z, 0, C.gelb, { kanal: "roll", plus: "arrowright", minus: "arrowleft", flaeche: 1, winkel: 12 });
    }
    add("propeller", -3, 0, 2, o.hinten, C.grau, { schub: 5 });
    add("propeller", 3, 0, 2, o.hinten, C.grau, { schub: 5 });
    add("fluegel", -1, 0, 4, 0, C.rot, { flaeche: 3 });
    add("fluegel", 1, 0, 4, 0, C.rot, { flaeche: 3 });
    add("steuerflaeche", 0, 0, 4, 0, C.gelb, { kanal: "nick", flaeche: 4.5, winkel: 25 });
    add("steuerflaeche", 0, 0, 5, 0, C.gelb, { kanal: "nick", flaeche: 4.5, winkel: 25 });
    const senkrecht = orientAchsen([1, 0, 0], [0, 0, 1]);
    add("steuerflaeche", 0, 1, 5, senkrecht, C.rot, { kanal: "gier", plus: "e", minus: "q", flaeche: 1.5, winkel: 20 });
    add("steuerflaeche", 0, 2, 5, senkrecht, C.rot, { kanal: "gier", plus: "e", minus: "q", flaeche: 1.5, winkel: 20 });
    add("rad_lenk", -1, 0, -4, o.links, C.dunkel);
    add("rad_lenk", 1, 0, -4, o.rechts, C.dunkel);
    add("rad_fest", -1, 0, 2, o.links, C.dunkel);
    add("rad_fest", 1, 0, 2, o.rechts, C.dunkel);
  }) },

  { id: "feuerwehr", name: "Feuerwehrauto", bauen: () => baue((add, o) => {
    add("sitz", -1, 1, -4, 0, C.dunkel);
    add("sitz", 1, 1, -4, 0, C.dunkel);
    for (let z = -6; z <= 6; z++) for (let x = -1; x <= 1; x++) add("halb", x, 0, z, 0, C.rot);
    for (let x = -1; x <= 1; x++) for (const z of [-6, -5]) add("block", x, 1, z, 0, C.rot);
    for (let x = -1; x <= 1; x++) { add("block", x, 1, -3, 0, C.rot); add("block", x, 2, -3, 0, C.weiss); }
    for (let z = -1; z <= 6; z++) for (let x = -1; x <= 1; x++) {
      if (!(x === 0 && z === 2)) add("block", x, 1, z, 0, C.rot);
      add("block", x, 2, z, 0, C.weiss);
    }
    add("tank", 0, 1, 2, 0, C.blau, { kapazitaet: 300 });
    add("scheinwerfer", -1, 1, -7, o.vorne, C.weiss);
    add("scheinwerfer", 1, 1, -7, o.vorne, C.weiss);
    add("scheinwerfer", -1, 3, 0, o.oben, C.blau, { taste: "j", farbe: "#4aa3ff" });
    add("scheinwerfer", 1, 3, 0, o.oben, C.blau, { taste: "j", farbe: "#4aa3ff" });
    add("nebel", 0, 3, 3, o.oben, C.weiss, { farbe: "#ffffff" });
    add("kamera", 0, 1, -7, o.vorne, C.dunkel);
    for (let y = 0; y <= 3; y++) add("leiter", 0, y, 7, 0, C.grau);
    add("auspuff", 1, 0, 7, o.hinten, C.grau);
    add("rad_lenk", -2, 0, -5, o.links, C.dunkel, { groesse: "L" });
    add("rad_lenk", 2, 0, -5, o.rechts, C.dunkel, { groesse: "L" });
    for (const z of [3, 5]) {
      add("rad_fest", -2, 0, z, o.links, C.dunkel, { groesse: "L" });
      add("rad_fest", 2, 0, z, o.rechts, C.dunkel, { groesse: "L" });
    }
  }) },

  { id: "buggy", name: "Propeller-Buggy", bauen: () => baue((add, o) => {
    add("sitz", 0, 1, -2, 0, C.dunkel);
    for (let z = -3; z <= 2; z++) for (let x = 0; x <= 1; x++) add("block", x, 0, z, 0, C.orange);
    add("tank", 1, 1, -2, 0, C.rot, { kapazitaet: 80 });
    add("block", 0, 1, 2, 0, C.grau);
    add("block", 0, 2, 2, 0, C.grau);
    add("propeller", 0, 2, 3, o.hinten, C.grau, { schub: 2.5, tempo: 35 });
    add("scheinwerfer", 0, 0, -4, o.vorne, C.gelb);
    add("rad_lenk", -1, 0, -3, o.links, C.dunkel, { antrieb: false, winkel: 12 });
    add("rad_lenk", 2, 0, -3, o.rechts, C.dunkel, { antrieb: false, winkel: 12 });
    add("rad_fest", -1, 0, 2, o.links, C.dunkel, { antrieb: false });
    add("rad_fest", 2, 0, 2, o.rechts, C.dunkel, { antrieb: false });
  }) },

  { id: "zug_lang", name: "Zug mit zwei Wagen", bauen: () => baue((add, o) => {
    add("sitz", 0, 1, -1, 0, C.dunkel);
    for (let z = -4; z <= 0; z++) add("block", 0, 0, z, 0, C.rot);
    add("auspuff", 0, 1, -4, o.oben, C.dunkel);
    add("scheinwerfer", 0, 0, -5, o.vorne, C.gelb);
    add("rad_lenk", -1, 0, -3, o.links, C.dunkel, { winkel: 12 });
    add("rad_lenk", 1, 0, -3, o.rechts, C.dunkel, { winkel: 12 });
    add("rad_fest", -1, 0, -1, o.links, C.dunkel);
    add("rad_fest", 1, 0, -1, o.rechts, C.dunkel);
    for (const [start, farbe, taste] of [[1, C.blau, "1"], [7, C.gruen, "2"]]) {
      add("bruch", 0, 0, start, o.hinten, C.gelb, { taste });
      for (let z = start + 1; z <= start + 5; z++) {
        add("block", 0, 0, z, 0, farbe);
        if (z !== start + 3) add("block", 0, 1, z, 0, farbe);
      }
      add("sitz", 0, 1, start + 3, 0, C.dunkel);
      for (const z of [start + 2, start + 4]) {
        add("rad_fest", -1, 0, z, o.links, C.dunkel, { antrieb: false });
        add("rad_fest", 1, 0, z, o.rechts, C.dunkel, { antrieb: false });
      }
    }
    add("kamera", 0, 0, 13, o.hinten, C.rot);
  }) }
];

export function vorlage(id) {
  const v = VORLAGEN.find(x => x.id === id);
  return v ? v.bauen() : null;
}
