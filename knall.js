const wuerfel = (a, b) => a + Math.random() * (b - a);

function tiefpass(rate) {
  let y = 0;
  return (x, hz) => (y += (x - y) * (1 - Math.exp(-6.2832 * hz / rate)));
}

function wirbel(rate, takt) {
  const schritt = Math.max(1, Math.floor(rate * takt));
  let alt = 1, neu = 1;
  return i => {
    const rest = i % schritt;
    if (!rest) {
      alt = neu;
      neu = wuerfel(0.35, 1.35);
    }
    return alt + (neu - alt) * (rest / schritt);
  };
}

function brocken(d, rate, ab, lang, hz, laut) {
  const a = tiefpass(rate), b = tiefpass(rate);
  const start = Math.floor(ab * rate), n = Math.floor(lang * rate);
  for (let i = 0; i < n && start + i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    d[start + i] += (a(w, hz * 1.6) - b(w, hz * 0.6)) * laut * Math.exp(-5 * i / n) * Math.min(1, i / (rate * 0.001));
  }
}

function wumms(d, rate, ab, hz, abfall, laut) {
  const a = tiefpass(rate), b = tiefpass(rate);
  const start = Math.floor(ab * rate);
  const gleich = laut * Math.sqrt(rate / (hz * 6));
  for (let i = 0; start + i < d.length && i < abfall * rate * 7; i++) {
    const t = i / rate;
    d[start + i] += b(a(Math.random() * 2 - 1, hz), hz * 1.5) * gleich * Math.exp(-t / abfall) * Math.min(1, t / 0.003);
  }
}

function blech(d, rate, ab, laut) {
  const hz = 150 * Math.pow(20, Math.random());
  const abfall = wuerfel(0.006, 0.045) / (1 + hz / 2400);
  const phase = wuerfel(0, 6.28);
  const stark = laut / (1 + hz / 1300);
  const start = Math.floor(ab * rate);
  for (let i = 0; start + i < d.length && i < abfall * rate * 6; i++) {
    d[start + i] += Math.sin(phase + 6.2832 * hz * i / rate + (Math.random() - 0.5) * 0.9) * stark * Math.exp(-i / (abfall * rate));
  }
}

function echos(d, rate, liste) {
  const trocken = d.slice();
  for (const [spaeter, laut, hz] of liste) {
    const f = tiefpass(rate), g = tiefpass(rate);
    const versatz = Math.floor(spaeter * wuerfel(0.85, 1.2) * rate);
    for (let i = 0; i + versatz < d.length; i++) d[i + versatz] += g(f(trocken[i], hz), hz) * laut;
  }
}

function abrunden(d, rate, druck, spitze) {
  let hoch = 0;
  for (let i = 0; i < d.length; i++) {
    d[i] = Math.tanh(d[i] * druck);
    hoch = Math.max(hoch, Math.abs(d[i]));
  }
  const ende = Math.floor(rate * 0.08);
  for (let i = 0; i < d.length; i++) d[i] *= spitze / (hoch || 1) * Math.min(1, (d.length - i) / ende);
  return d;
}

export function detonation(rate, { dauer, tiefe, schaerfe, truemmer }) {
  const d = new Float32Array(Math.floor(rate * dauer));
  const eins = tiefpass(rate), zwei = tiefpass(rate), bass = tiefpass(rate), bass2 = tiefpass(rate);
  const flattern = wirbel(rate, wuerfel(0.011, 0.019)), rollen = wirbel(rate, wuerfel(0.07, 0.12));
  const lang = dauer / 3;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    const w = Math.random() * 2 - 1;
    const hz = 130 + tiefe * Math.exp(-t / (0.09 + 0.12 * lang)) + 260 * Math.exp(-t / lang);
    const rumpf = zwei(eins(w, hz), hz * 1.4) * Math.sqrt(rate / (hz * 5));
    const koerper = (0.75 * Math.exp(-t / (0.16 * lang + 0.05)) + 0.32 * Math.exp(-t / (0.75 * lang))) * Math.min(1, t / 0.003);
    const druck = bass2(bass(Math.random() * 2 - 1, 62), 85) * 15 * Math.exp(-t / (0.5 * lang + 0.06)) * Math.min(1, t / 0.012);
    const riss = w * schaerfe * (Math.exp(-t / 0.0045) + 0.25 * Math.exp(-t / 0.035));
    d[i] = riss + rumpf * koerper * flattern(i) * (t > 0.15 ? rollen(i) : 1) + druck;
  }
  for (let n = 0; n < truemmer; n++) {
    const ab = 0.04 + Math.pow(Math.random(), 1.6) * dauer * 0.75;
    brocken(d, rate, ab, wuerfel(0.004, 0.04), wuerfel(500, 4200), wuerfel(0.12, 0.7) * Math.exp(-ab / lang));
  }
  echos(d, rate, [[0.085, 0.3, 1900], [0.19, 0.22, 900], [0.37, 0.16, 480]]);
  return abrunden(d, rate, 1.5, 0.95);
}

export function aufprall(rate) {
  const d = new Float32Array(Math.floor(rate * 0.5));
  wumms(d, rate, 0, 230, 0.05, 1.3);
  for (let n = 0; n < 14; n++) blech(d, rate, Math.random() < 0.75 ? wuerfel(0, 0.008) : wuerfel(0.05, 0.12), wuerfel(0.04, 0.13));
  for (let n = 0; n < 8; n++) brocken(d, rate, n < 3 ? wuerfel(0, 0.01) : wuerfel(0.02, 0.18), wuerfel(0.006, 0.028), wuerfel(500, 2600), n < 3 ? 0.9 : 0.28);
  echos(d, rate, [[0.043, 0.16, 2000]]);
  return abrunden(d, rate, 1.1, 0.75);
}

export function absturz(rate) {
  const d = new Float32Array(Math.floor(rate * 1.7));
  wumms(d, rate, 0, 140, 0.13, 1.5);
  wumms(d, rate, 0.004, 480, 0.06, 0.8);
  for (const [ab, laut] of [[wuerfel(0.14, 0.22), 0.65], [wuerfel(0.36, 0.5), 0.35]]) wumms(d, rate, ab, 190, 0.07, laut);
  for (let n = 0; n < 70; n++) {
    const ab = Math.pow(Math.random(), 1.8) * 0.75;
    brocken(d, rate, ab, wuerfel(0.008, 0.05), wuerfel(350, 3400), wuerfel(0.25, 1) * Math.exp(-ab / 0.3));
  }
  for (let n = 0; n < 40; n++) {
    const ab = Math.pow(Math.random(), 1.5) * 0.9;
    blech(d, rate, ab, wuerfel(0.05, 0.16) * Math.exp(-ab / 0.45));
  }
  const reib = tiefpass(rate), reib2 = tiefpass(rate), zucken = wirbel(rate, 0.016);
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    const w = Math.random() * 2 - 1;
    d[i] += (reib(w, 2100) - reib2(w, 520)) * 0.5 * zucken(i) * Math.min(1, t / 0.05) * Math.exp(-t / 0.28);
  }
  echos(d, rate, [[0.07, 0.22, 1700], [0.16, 0.14, 800]]);
  return abrunden(d, rate, 1.35, 0.92);
}

export function abkoppeln(rate) {
  const d = new Float32Array(Math.floor(rate * 0.42));
  brocken(d, rate, 0, 0.018, 1300, 1.2);
  brocken(d, rate, wuerfel(0.028, 0.042), 0.026, 700, 0.9);
  wumms(d, rate, 0, 170, 0.045, 1);
  const luft = tiefpass(rate), luft2 = tiefpass(rate);
  for (let i = Math.floor(rate * 0.03); i < d.length; i++) {
    const t = i / rate - 0.03;
    const w = Math.random() * 2 - 1;
    d[i] += (luft(w, 4600) - luft2(w, 1500)) * 0.13 * Math.exp(-t / 0.09) * Math.min(1, t / 0.02);
  }
  return abrunden(d, rate, 1.05, 0.55);
}
