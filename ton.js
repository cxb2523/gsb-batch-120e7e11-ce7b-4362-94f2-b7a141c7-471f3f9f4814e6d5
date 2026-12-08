import { detonation, aufprall, absturz, abkoppeln } from "./knall.js";

const SCHALL = 343;
const MERKER = "bastelkarre-ton";
const STUFEN = [1, 0.45, 0];

let ctx = null;
let sammel = null, regler = null;
let pegel = 1;
let duenn = 1;
const puffer = {};
const zuletzt = new Map();
const bilder = new Map();
const PAUSE = { krach: 0.32, absturz: 0.9, bruch: 0.3 };
const GEMALT = {
  krach: [aufprall, 0.55],
  absturz: [absturz, 0.75],
  bruch: [abkoppeln, 0.32]
};
const SPRENG = {
  klein: { dauer: 1.1, tiefe: 2600, schaerfe: 0.9, truemmer: 14 },
  mittel: { dauer: 2.2, tiefe: 1700, schaerfe: 0.75, truemmer: 36 },
  gross: { dauer: 3.8, tiefe: 1100, schaerfe: 0.6, truemmer: 60 }
};

try {
  const alt = Number(localStorage.getItem(MERKER) ?? 1);
  if (STUFEN.includes(alt)) pegel = alt;
} catch {}

export const stufe = () => pegel;

export function setze(wert) {
  pegel = Math.min(1, Math.max(0, wert));
  try { localStorage.setItem(MERKER, String(pegel)); } catch {}
  regler?.gain.setTargetAtTime(pegel * 0.8, ctx.currentTime, 0.03);
}

export function schalte() {
  pegel = STUFEN[(STUFEN.indexOf(pegel) + 1) % STUFEN.length];
  try { localStorage.setItem(MERKER, String(pegel)); } catch {}
  regler?.gain.setTargetAtTime(pegel * 0.8, ctx.currentTime, 0.03);
  return pegel;
}

export function starte() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    sammel = ctx.createGain();
    const deckel = ctx.createDynamicsCompressor();
    deckel.threshold.value = -16;
    deckel.knee.value = 14;
    deckel.ratio.value = 5;
    deckel.attack.value = 0.004;
    deckel.release.value = 0.22;
    regler = ctx.createGain();
    regler.gain.value = pegel * 0.8;
    sammel.connect(deckel).connect(regler).connect(ctx.destination);
    bevorrate();
  }
  if (ctx.state === "suspended" && !document.hidden) ctx.resume();
}

if (typeof addEventListener === "function") {
  for (const ereignis of ["keydown", "pointerdown", "touchend"]) addEventListener(ereignis, starte, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });
}

export const anlage = () => (pegel > 0 && ctx?.state === "running" ? { ctx, ziel: sammel } : null);

export const setzeLuft = anteil => { duenn = anteil; };

function fuelle(art, d, rate) {
  let rest = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (art === "braun") {
      rest = (rest + 0.024 * w) / 1.022;
      d[i] = rest * 3.4;
    } else if (art === "knister") {
      if (Math.random() < 55 / rate) rest = w < 0 ? -1 : 1;
      rest *= 0.986;
      d[i] = rest * (0.55 + 0.45 * w);
    } else d[i] = w;
  }
  const naht = Math.floor(rate * 0.03);
  for (let i = 0; i < naht; i++) {
    const t = i / naht;
    d[i] = d[i] * t + d[d.length - naht + i] * (1 - t);
  }
}

export function rauschen(art = "weiss") {
  if (!puffer[art]) {
    const p = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2.9), ctx.sampleRate);
    fuelle(art, p.getChannelData(0), ctx.sampleRate);
    puffer[art] = p;
  }
  return puffer[art];
}

function bild(name, maler, wahl = Math.floor(Math.random() * 3)) {
  let reihe = bilder.get(name);
  if (!reihe) bilder.set(name, reihe = []);
  if (!reihe[wahl]) {
    const daten = maler(ctx.sampleRate);
    reihe[wahl] = ctx.createBuffer(1, daten.length, ctx.sampleRate);
    reihe[wahl].getChannelData(0).set(daten);
  }
  return reihe[wahl];
}

function bevorrate() {
  const offen = [...Object.entries(GEMALT).map(([name, [maler]]) => [name, maler]), ...Object.keys(SPRENG).map(art => [art, rate => detonation(rate, SPRENG[art])])]
    .flatMap(paar => [0, 1, 2].map(n => [...paar, n]));
  const weiter = () => {
    const dran = offen.shift();
    if (!dran) return;
    bild(...dran);
    setTimeout(weiter, 90);
  };
  setTimeout(weiter, 400);
}

function spiele(was, aus, t0, laut, klar = 20000) {
  const quelle = ctx.createBufferSource();
  quelle.buffer = was;
  quelle.playbackRate.value = zufall(0.9, 1.1);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 0.4;
  filter.frequency.value = klar;
  const g = ctx.createGain();
  g.gain.value = laut;
  quelle.connect(filter).connect(g).connect(aus);
  quelle.start(t0);
}

function huelle(t0, laut, an, dauer) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, laut), t0 + an);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(dauer, an + 0.01));
  return g;
}

function fetzen(aus, t0, { laut, dauer, von, bis = von, art = "weiss", typ = "lowpass", q = 0.8, an = 0.004 }) {
  const quelle = ctx.createBufferSource();
  quelle.buffer = rauschen(art);
  quelle.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = typ;
  f.Q.value = q;
  f.frequency.setValueAtTime(von, t0);
  f.frequency.exponentialRampToValueAtTime(Math.max(30, bis), t0 + dauer);
  quelle.connect(f).connect(huelle(t0, laut, an, dauer)).connect(aus);
  quelle.start(t0, Math.random() * 2);
  quelle.stop(t0 + dauer + 0.04);
}

function klang(aus, t0, { laut, dauer, von, bis = von, form = "sine", an = 0.005 }) {
  const o = ctx.createOscillator();
  o.type = form;
  o.frequency.setValueAtTime(von, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(18, bis), t0 + dauer);
  o.connect(huelle(t0, laut, an, dauer)).connect(aus);
  o.start(t0);
  o.stop(t0 + dauer + 0.04);
}

const zufall = (a, b) => a + Math.random() * (b - a);

const REZEPTE = {
  setzen: (f, o, k) => {
    o(0, { laut: 0.2 * k, dauer: 0.09, von: zufall(190, 230), bis: 90 });
    f(0, { laut: 0.12 * k, dauer: 0.05, von: 3400, bis: 900 });
  },
  weg: (f, o, k) => {
    f(0, { laut: 0.16 * k, dauer: 0.12, von: 700, bis: 3800, typ: "bandpass", q: 2.5 });
    o(0.02, { laut: 0.08 * k, dauer: 0.1, von: 130, bis: 260 });
  },
  tuer: (f, o, k) => {
    o(0, { laut: 0.07 * k, dauer: 0.5, von: zufall(310, 360), bis: 190, form: "sawtooth", an: 0.12 });
    f(0.46, { laut: 0.3 * k, dauer: 0.14, von: 900, bis: 150, art: "braun" });
  },
  gesperrt: (f, o, k) => [0, 0.09, 0.18].forEach(v => f(v, { laut: 0.2 * k, dauer: 0.05, von: 1500, typ: "bandpass", q: 4 })),
  truhe: (f, o, k) => {
    o(0, { laut: 0.05 * k, dauer: 0.3, von: 140, bis: 240, form: "sawtooth", an: 0.08 });
    o(0.27, { laut: 0.1 * k, dauer: 0.25, von: 880, bis: 860 });
  },
  leiter: (f, o, k) => {
    o(0, { laut: 0.09 * k, dauer: 0.16, von: zufall(520, 700), bis: 480, form: "triangle" });
    f(0, { laut: 0.06 * k, dauer: 0.04, von: 2200 });
  },
  schritt: (f, o, k) => {
    f(0, { laut: 0.17 * k, dauer: zufall(0.07, 0.11), von: zufall(520, 900), bis: 130, art: "braun", an: 0.008 });
    f(0.012, { laut: 0.04 * k, dauer: 0.05, von: zufall(1800, 3200), typ: "bandpass", q: 1.5 });
  },
  sprung: (f, o, k) => f(0, { laut: 0.1 * k, dauer: 0.18, von: 300, bis: 1400, typ: "bandpass", q: 1, an: 0.05 }),
  landung: (f, o, k) => {
    f(0, { laut: 0.2 * k, dauer: 0.2, von: 420, bis: 70, art: "braun", an: 0.006 });
    f(0.006, { laut: 0.07 * k, dauer: 0.09, von: 1500, bis: 350 });
  },
  platsch: (f, o, k) => {
    f(0, { laut: 0.5 * k, dauer: 0.6, von: 5200, bis: 320, an: 0.015 });
    f(0.04, { laut: 0.35 * k, dauer: 0.8, von: 600, bis: 90, art: "braun", an: 0.04 });
    for (let n = 0; n < 5; n++) o(0.12 + n * zufall(0.04, 0.1), { laut: 0.05 * k, dauer: 0.06, von: zufall(500, 900), bis: zufall(1100, 1900) });
  },
  konfetti: (f, o, k) => {
    f(0, { laut: 0.4 * k, dauer: 0.09, von: 4200, bis: 900, an: 0.001 });
    f(0.05, { laut: 0.1 * k, dauer: 0.9, von: 6000, bis: 2500, art: "knister", typ: "highpass" });
  },
  schirm: (f, o, k) => {
    f(0, { laut: 0.5 * k, dauer: 0.35, von: 1600, bis: 180, art: "braun", an: 0.02 });
    f(0.08, { laut: 0.25 * k, dauer: 0.16, von: 900, bis: 300 });
  },
  zuendung: (f, o, k) => {
    f(0, { laut: 0.55 * k, dauer: 0.5, von: 300, bis: 2800, an: 0.03 });
    o(0, { laut: 0.3 * k, dauer: 0.4, von: 70, bis: 40 });
  },
  schaltung: (f, o, k) => {
    f(0, { laut: 0.09 * k, dauer: 0.045, von: 1100, typ: "bandpass", q: 3 });
    f(0.02, { laut: 0.07 * k, dauer: 0.18, von: 4800, bis: 1800, typ: "highpass" });
  },
  knallen: (f, o, k) => f(0, { laut: 0.35 * k, dauer: zufall(0.05, 0.12), von: zufall(1200, 2600), bis: 240, an: 0.001 }),
  blink: (f, o, k) => o(0, { laut: 0.06 * k, dauer: 0.03, von: zufall(1150, 1190), form: "square", an: 0.001 }),
  nachricht: (f, o, k) => [[880, 0], [1318, 0.085]].forEach(([hz, v]) => o(v, { laut: 0.07 * k, dauer: 0.22, von: hz })),
  grille: (f, o, k) => {
    const hz = zufall(4100, 4700);
    for (let i = 0; i < 9; i++) o(i * 0.034 + (i > 4 ? 0.12 : 0), { laut: 0.014 * k, dauer: 0.022, von: hz, an: 0.006 });
  }
};

export function effekt(name, { abstand = 0, staerke = 1, pan = 0 } = {}) {
  if (!anlage() || !(REZEPTE[name] || GEMALT[name])) return;
  const jetzt = ctx.currentTime;
  if (jetzt - (zuletzt.get(name) ?? -9) < (PAUSE[name] ?? 0.045)) return;
  const k = staerke / (1 + abstand / 14) * (abstand > 6 ? duenn : 1);
  if (k < 0.02) return;
  zuletzt.set(name, jetzt);
  let aus = sammel;
  if (pan && ctx.createStereoPanner) {
    aus = ctx.createStereoPanner();
    aus.pan.value = Math.max(-1, Math.min(1, pan));
    aus.connect(sammel);
  }
  const t0 = jetzt + 0.005 + Math.min(2, abstand / SCHALL);
  if (GEMALT[name]) {
    const [maler, laut] = GEMALT[name];
    spiele(bild(name, maler), aus, t0, laut * k, 20000 / (1 + abstand / 40));
  } else REZEPTE[name]((v, was) => fetzen(aus, t0 + v, was), (v, was) => klang(aus, t0 + v, was), k);
}

function knallton(art, abstand, staerke) {
  if (!anlage()) return;
  const g = staerke * (abstand > 6 ? duenn : 1) / (1 + abstand / 45);
  if (g < 0.004) return;
  const t0 = ctx.currentTime + 0.005 + Math.min(4, abstand / SCHALL);
  spiele(bild(art, rate => detonation(rate, SPRENG[art])), sammel, t0, g, 17000 / (1 + abstand / 55));
}

export function schuss(kal, abstand = 0) {
  const k = Math.max(0.15, kal / 155);
  knallton(k > 0.6 ? "mittel" : "klein", abstand, 0.4 + 0.45 * k);
}

export function einschlag(kal, abstand = 0, getroffen = false) {
  const k = Math.max(0.15, kal / 155);
  knallton("klein", abstand, (getroffen ? 0.4 : 0.25) + 0.4 * k);
}

export function explosion(groesse, abstand = 0) {
  const k = Math.min(1, groesse / 5);
  knallton(k > 0.55 ? "gross" : "mittel", abstand, 0.65 + 0.4 * k);
}
