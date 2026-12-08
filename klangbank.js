import { rauschen } from "./ton.js";

const REZEPTE = {
  duese: [
    { aus: "weiss", typ: "bandpass", q: 0.65, f: (s, h) => 2300 * h, g: s => 0.2 * s },
    { aus: "braun", typ: "lowpass", f: s => 240 + 260 * s, g: s => 0.38 * s },
    { aus: "sine", f: (s, h) => h * (2350 + 900 * s), g: s => 0.014 * s, zittern: [7.3, 14] }
  ],
  rakete: [
    { aus: "braun", typ: "lowpass", f: (s, h) => 720 * h, g: s => 0.85 * s, welle: [11.7, 0.35] },
    { aus: "weiss", typ: "bandpass", q: 0.4, f: (s, h) => 1150 * h, g: s => 0.24 * s },
    { aus: "knister", typ: "highpass", f: () => 900, g: s => 0.3 * s }
  ],
  propeller: [
    { aus: "sawtooth", typ: "lowpass", f: () => 520, o: (s, h) => h * (31 + 74 * s), g: s => 0.05 + 0.09 * s },
    { aus: "triangle", o: (s, h) => h * (62.6 + 149 * s), g: s => 0.06 * s },
    { aus: "weiss", typ: "bandpass", q: 0.9, f: (s, h) => h * (420 + 700 * s), g: s => 0.03 + 0.14 * s, welle: [(s, h) => h * (17 + 40 * s), 0.8] }
  ],
  servo: [
    { aus: "square", typ: "bandpass", q: 3.5, f: () => 1450, o: (s, h) => h * (290 + 330 * s), g: s => 0.07 * s, welle: [43, 0.55] },
    { aus: "sawtooth", typ: "highpass", f: () => 2100, o: (s, h) => h * (870 + 940 * s), g: s => 0.012 * s },
    { aus: "weiss", typ: "bandpass", q: 6, f: () => 3300, g: s => 0.025 * s, welle: [61, 0.9] }
  ],
  rollen: [
    { aus: "braun", typ: "lowpass", f: (s, h) => 90 + 420 * h, g: s => 0.55 * s },
    { aus: "knister", typ: "bandpass", q: 0.8, f: (s, h) => 500 + 900 * h, g: s => 0.12 * s }
  ],
  quietschen: [
    { aus: "sawtooth", typ: "bandpass", q: 7, f: (s, h) => 1750 * h, o: (s, h) => 880 * h, g: s => 0.07 * s, zittern: [23, 55] },
    { aus: "weiss", typ: "bandpass", q: 11, f: (s, h) => 2150 * h, g: s => 0.22 * s }
  ],
  nebel: [{ aus: "weiss", typ: "highpass", f: () => 5400, g: s => 0.028 * s }],
  zischen: [
    { aus: "weiss", typ: "highpass", f: () => 2500, g: s => 0.15 * s },
    { aus: "braun", typ: "bandpass", q: 1.2, f: () => 700, g: s => 0.08 * s }
  ],
  fackel: [
    { aus: "knister", typ: "bandpass", q: 0.7, f: () => 2100, g: s => 0.22 * s },
    { aus: "weiss", typ: "highpass", f: () => 4300, g: s => 0.045 * s, welle: [6.1, 0.5] }
  ],
  brand: [
    { aus: "knister", typ: "bandpass", q: 0.5, f: () => 1300, g: s => 0.34 * s },
    { aus: "braun", typ: "lowpass", f: () => 330, g: s => 0.2 * s, welle: [3.7, 0.6] }
  ],
  funken: [{ aus: "knister", typ: "highpass", f: () => 3600, g: s => 0.18 * s }],
  plasma: [
    { aus: "sawtooth", typ: "lowpass", f: () => 900, o: () => 108, g: s => 0.05 * s },
    { aus: "sawtooth", typ: "lowpass", f: () => 900, o: () => 114.5, g: s => 0.05 * s },
    { aus: "knister", typ: "bandpass", q: 2, f: () => 2800, g: s => 0.12 * s }
  ],
  nox: [{ aus: "weiss", typ: "bandpass", q: 1.8, f: () => 3900, g: s => 0.18 * s, welle: [29, 0.3] }],
  turbo: [
    { aus: "sine", o: (s, h) => 1500 + 5200 * h, g: s => 0.022 * s },
    { aus: "weiss", typ: "bandpass", q: 9, f: (s, h) => 1500 + 5200 * h, g: s => 0.07 * s }
  ],
  lader: [
    { aus: "triangle", o: (s, h) => h, g: s => 0.045 * s },
    { aus: "sine", o: (s, h) => h * 2.02, g: s => 0.018 * s }
  ],
  laser: [
    { aus: "sine", o: () => 1243, g: s => 0.012 * s },
    { aus: "sine", o: () => 1251, g: s => 0.012 * s }
  ],
  schild: [
    { aus: "sine", o: () => 87, g: s => 0.07 * s, welle: [4.3, 0.5] },
    { aus: "triangle", o: s => 330 + 120 * s, g: s => 0.018 * s, zittern: [2.2, 40] }
  ],
  stoer: [
    { aus: "square", typ: "bandpass", q: 4, f: () => 2700, o: () => 57, g: s => 0.06 * s, zittern: [13, 900] },
    { aus: "weiss", typ: "highpass", f: () => 6000, g: s => 0.012 * s, welle: [19, 1] }
  ],
  flattern: [{ aus: "braun", typ: "lowpass", f: (s, h) => 350 + 500 * h, g: s => 0.45 * s, welle: [(s, h) => 6 + 8 * h, 0.85] }],
  wind: [
    { aus: "braun", typ: "lowpass", f: (s, h) => 140 + 520 * h, g: s => 0.5 * s, welle: [0.31, 0.35] },
    { aus: "weiss", typ: "bandpass", q: 0.8, f: (s, h) => 380 + 1300 * h, g: s => 0.12 * s * s, welle: [0.73, 0.4] }
  ],
  wasser: [
    { aus: "braun", typ: "lowpass", f: () => 950, g: s => 0.4 * s, welle: [2.3, 0.5] },
    { aus: "weiss", typ: "bandpass", q: 0.6, f: (s, h) => 1400 + 2400 * h, g: s => 0.15 * s }
  ],
  brandung: [
    { aus: "braun", typ: "lowpass", f: () => 520, g: s => 0.32 * s, welle: [0.127, 0.85] },
    { aus: "weiss", typ: "bandpass", q: 0.5, f: () => 1800, g: s => 0.04 * s, welle: [0.093, 1] }
  ],
  warp: [
    { aus: "sawtooth", typ: "lowpass", f: s => 200 + 900 * s, o: () => 54.6, g: s => 0.09 * s },
    { aus: "sawtooth", typ: "lowpass", f: s => 200 + 900 * s, o: () => 55.9, g: s => 0.09 * s },
    { aus: "weiss", typ: "bandpass", q: 5, f: () => 900, g: s => 0.1 * s, zittern: [0.23, 1900] }
  ]
};

const OBERTOENE = [0, 1, 0.62, 0.81, 0.33, 0.47, 0.19, 0.28, 0.09, 0.16, 0.07, 0.11, 0.03, 0.05];

export const REICHWEITE = { rakete: 55, duese: 30, motor: 20, propeller: 24, brand: 12, quietschen: 18, servo: 5, nebel: 4, laser: 4, stoer: 6, rollen: 9 };

function werkstatt(ctx) {
  const laeuft = [];
  const knoten = (art, werte = {}) => {
    const k = ctx[art]();
    for (const [name, w] of Object.entries(werte)) {
      if (k[name] instanceof AudioParam) k[name].value = w;
      else k[name] = w;
    }
    return k;
  };
  const an = quelle => {
    if (quelle.buffer) quelle.start(0, Math.random() * 2);
    else quelle.start();
    laeuft.push(quelle);
    return quelle;
  };
  return {
    knoten,
    osc: (type, frequency = 100) => an(knoten("createOscillator", { type, frequency })),
    rausch: art => an(knoten("createBufferSource", { buffer: rauschen(art), loop: true })),
    ende: wann => laeuft.forEach(q => q.stop(wann))
  };
}

const gleite = (param, wert, t, tau = 0.06) => param.setTargetAtTime(wert, t, tau);

function schicht(w, lage, ziel) {
  const istRausch = ["weiss", "braun", "knister"].includes(lage.aus);
  const quelle = istRausch ? w.rausch(lage.aus) : w.osc(lage.aus);
  const laut = w.knoten("createGain", { gain: 0 });
  let kette = quelle;
  const filter = lage.typ && w.knoten("createBiquadFilter", { type: lage.typ, Q: lage.q ?? 0.8 });
  if (filter) kette = kette.connect(filter);
  let puls = null;
  if (lage.welle) {
    const [rate, tiefe] = lage.welle;
    const huber = w.knoten("createGain", { gain: 1 - tiefe / 2 });
    const takt = w.osc("sine", typeof rate === "number" ? rate : 8);
    takt.connect(w.knoten("createGain", { gain: tiefe / 2 })).connect(huber.gain);
    kette = kette.connect(huber);
    if (typeof rate === "function") puls = { takt, rate };
  }
  kette.connect(laut).connect(ziel);
  if (lage.zittern) {
    const [rate, cents] = lage.zittern;
    const tiefe = w.knoten("createGain", { gain: cents });
    w.osc("sine", rate).connect(tiefe).connect(istRausch ? filter.detune : quelle.detune);
  }
  return (s, h, t) => {
    gleite(laut.gain, lage.g(s, h), t);
    if (filter) gleite(filter.frequency, lage.f(s, h), t, 0.09);
    if (!istRausch) gleite(quelle.frequency, (lage.o || lage.f)(s, h), t);
    if (puls) gleite(puls.takt.frequency, puls.rate(s, h), t, 0.12);
  };
}

function verzerrung(haerte) {
  const kurve = new Float32Array(257);
  for (let i = 0; i < kurve.length; i++) {
    const x = i / 128 - 1;
    kurve[i] = Math.tanh(haerte * x + 0.22 * x * x);
  }
  return kurve;
}

function motor(ctx, w, ziel) {
  const form = ctx.createPeriodicWave(new Float32Array(OBERTOENE.length), Float32Array.from(OBERTOENE));
  const zuendung = w.osc("sine"), zweite = w.osc("sine"), grollen = w.osc("triangle");
  zuendung.setPeriodicWave(form);
  zweite.setPeriodicWave(form);
  zweite.detune.value = 11;
  const topf = w.knoten("createWaveShaper", { curve: verzerrung(2.6), oversample: "2x" });
  const druck = w.knoten("createGain", { gain: 0.5 });
  const klappe = w.knoten("createBiquadFilter", { type: "lowpass", Q: 1.7 });
  const laut = w.knoten("createGain", { gain: 0 });
  zuendung.connect(druck);
  zweite.connect(w.knoten("createGain", { gain: 0.55 })).connect(druck);
  grollen.connect(w.knoten("createGain", { gain: 0.7 })).connect(druck);
  druck.connect(topf).connect(klappe).connect(laut).connect(ziel);

  const saugFilter = w.knoten("createBiquadFilter", { type: "bandpass", Q: 0.7 });
  const stoss = w.knoten("createGain", { gain: 0.5 });
  const saugLaut = w.knoten("createGain", { gain: 0 });
  zuendung.connect(w.knoten("createGain", { gain: 0.5 })).connect(stoss.gain);
  w.rausch("braun").connect(saugFilter).connect(stoss).connect(saugLaut).connect(ziel);

  return (s, h, t, { zylinder = 4, last = 0 } = {}) => {
    const hz = Math.max(12, h / 60 * zylinder / 2);
    gleite(zuendung.frequency, hz, t, 0.035);
    gleite(zweite.frequency, hz * 0.5, t, 0.035);
    gleite(grollen.frequency, hz * (zylinder > 4 ? 0.375 : 0.25), t, 0.035);
    gleite(druck.gain, 0.3 + 0.75 * last, t);
    gleite(klappe.frequency, 260 + hz * (2.2 + 5.5 * last), t);
    gleite(laut.gain, s * (0.11 + 0.13 * last), t);
    gleite(saugFilter.frequency, 180 + hz * 4, t);
    gleite(saugLaut.gain, s * (0.1 + 0.3 * last), t);
  };
}

export function stimme(ctx, art, ziel) {
  const w = werkstatt(ctx);
  const lagen = art === "motor" ? [motor(ctx, w, ziel)] : (REZEPTE[art] || []).map(l => schicht(w, l, ziel));
  return {
    setze: (s, h, t, mehr) => lagen.forEach(l => l(s, h, t, mehr)),
    ende: w.ende
  };
}
