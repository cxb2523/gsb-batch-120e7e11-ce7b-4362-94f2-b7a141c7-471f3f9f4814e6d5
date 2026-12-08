import * as THREE from "three";
import { PLANETEN, KACHEL, grundHoehe, oberflaeche, kachelNetz, rauschen } from "./planeten.js";
import { ERDE } from "./planetenliste.js";
import { lage, reise, welt, hoehe, basisHoehe, globalOrt } from "./weltraum.js";
import { formPunkte } from "./asteroiden.js";

import { TAG_SEK } from "./uhrzeit.js";
export { TAG_SEK };
const KIPPE = 0.6;

export function sonnenStand(ms) {
  const a = (((ms / 1000) % TAG_SEK) / TAG_SEK) * Math.PI * 2;
  return [Math.cos(a), Math.sin(a) * Math.cos(KIPPE), Math.sin(a) * Math.sin(KIPPE)];
}

const GLSL_KORN = `
  float streu(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5453); }
  float rauschen(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(streu(i), streu(i + vec3(1, 0, 0)), f.x), mix(streu(i + vec3(0, 1, 0)), streu(i + vec3(1, 1, 0)), f.x), f.y);
    float b = mix(mix(streu(i + vec3(0, 0, 1)), streu(i + vec3(1, 0, 1)), f.x), mix(streu(i + vec3(0, 1, 1)), streu(i + vec3(1, 1, 1)), f.x), f.y);
    return mix(a, b, f.z);
  }`;

const EIS = new THREE.Color("#e4f0f8"), LAVA = new THREE.Color("#ff5a10"), SEEGRUND = new THREE.Color("#2b4a4a");

function bodenFarbe(p, X, Z, h, c, farben) {
  const fleck = Math.min(1, Math.max(0, (rauschen(X / 2600 + p.saat, Z / 2600, 0.5) - 0.35) * 2.4));
  c.copy(farben[0]).lerp(farben[1], fleck).multiplyScalar(0.82 + 0.36 * rauschen(X / 37, Z / 37, p.saat));
  if (p.spiegel !== null && h <= p.spiegel + 0.01) {
    if (p.zustand === "eis") c.copy(EIS).multiplyScalar(0.85 + 0.15 * fleck);
    else if (p.zustand === "wasser") c.copy(SEEGRUND);
  }
  return c;
}

const KORN_WEIT = 22;

function kornBild() {
  const kante = 256, leinwand = document.createElement("canvas");
  leinwand.width = leinwand.height = kante;
  const g = leinwand.getContext("2d"), bild = g.createImageData(kante, kante);
  const rund = (x, y, n) => rauschen((x % n) + n * 3.1, (y % n) + n * 1.7, n * 0.37);
  for (let y = 0; y < kante; y++) for (let x = 0; x < kante; x++) {
    let h = 0;
    for (const [n, anteil] of [[6, 0.4], [17, 0.3], [47, 0.18], [128, 0.12]]) h += rund((x / kante) * n, (y / kante) * n, n) * anteil;
    const grau = Math.max(0, Math.min(255, 128 + h * 190 - 50));
    bild.data.set([grau, grau, grau, 255], (y * kante + x) * 4);
  }
  g.putImageData(bild, 0, 0);
  const t = new THREE.CanvasTexture(leinwand);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function erzeugeBodenBild(scene) {
  const gruppe = new THREE.Group();
  scene.add(gruppe);
  const koernung = kornBild();
  const stein = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, map: koernung, bumpMap: koernung, bumpScale: 2.5 });
  const brocken = new THREE.DodecahedronGeometry(1, 0), brockenStoff = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
  const lege = new THREE.Object3D();

  function geroell(p, a, b) {
    const wuerfel = n => {
      let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(n + p.saat, 1274126177);
      h = Math.imul(h ^ (h >>> 13), 1103515245);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const menge = p.oberflaeche === "glatt" ? 50 : 170;
    const m = new THREE.InstancedMesh(brocken, brockenStoff, menge);
    const grund = new THREE.Color(p.farben[1]);
    let n = 0;
    for (let i = 0; i < menge; i++) {
      const x = wuerfel(i * 7) * KACHEL, z = wuerfel(i * 7 + 1) * KACHEL;
      const h = oberflaeche(p, a * KACHEL + x, b * KACHEL + z);
      if (p.spiegel !== null && h <= p.spiegel + 0.2) continue;
      const gross = 0.15 + wuerfel(i * 7 + 2) ** 3 * 1.8;
      lege.position.set(x, h + gross * 0.18, z);
      lege.scale.set(gross, gross * (0.4 + 0.5 * wuerfel(i * 7 + 3)), gross * (0.7 + 0.6 * wuerfel(i * 7 + 4)));
      lege.rotation.set(wuerfel(i * 7 + 5), wuerfel(i * 7 + 6) * 6.28, wuerfel(i * 7 + 3) * 0.6);
      lege.updateMatrix();
      m.setMatrixAt(n, lege.matrix);
      m.setColorAt(n++, c.copy(grund).multiplyScalar(0.7 + 0.7 * wuerfel(i * 7 + 4)));
    }
    m.count = n;
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    gruppe.add(m);
    return m;
  }
  const wasser = new THREE.MeshStandardMaterial({ color: "#1a6c93", roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.82 });
  const glut = new THREE.MeshBasicMaterial({ color: LAVA });
  const flach = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const kacheln = new Map(), c = new THREE.Color();
  let fern = null, see = null, stempel = "";

  function netz(p, orte, ecken, ax, az) {
    const geo = new THREE.BufferGeometry(), farbe = new Float32Array(orte.length), uv = new Float32Array((orte.length / 3) * 2);
    const farben = p.farben.map(f => new THREE.Color(f));
    geo.setAttribute("position", new THREE.BufferAttribute(orte, 3));
    geo.setIndex(new THREE.BufferAttribute(ecken, 1));
    geo.computeVertexNormals();
    const quer = geo.attributes.normal;
    for (let n = 0; n < orte.length; n += 3) {
      bodenFarbe(p, ax + orte[n], az + orte[n + 2], orte[n + 1], c, farben);
      const steil = Math.min(1, Math.max(0, (0.97 - quer.getY(n / 3)) * 4.5));
      const oben = Math.min(1, Math.max(-1, orte[n + 1] / 1500));
      c.multiplyScalar((1 - 0.46 * steil) * (1 + 0.2 * oben));
      farbe.set([c.r, c.g, c.b], n);
      uv.set([(orte[n] + (ax % KORN_WEIT)) / KORN_WEIT, (orte[n + 2] + (az % KORN_WEIT)) / KORN_WEIT], (n / 3) * 2);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(farbe, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    const m = new THREE.Mesh(geo, stein);
    m.receiveShadow = true;
    m.frustumCulled = false;
    gruppe.add(m);
    return m;
  }

  const wirf = m => { gruppe.remove(m); m.geometry.dispose(); };
  const raeume = e => { wirf(e.m); if (e.steine) { gruppe.remove(e.steine); e.steine.dispose(); } };

  function leere() {
    for (const e of kacheln.values()) raeume(e);
    kacheln.clear();
    if (fern) wirf(fern.m);
    if (see) gruppe.remove(see);
    fern = see = null;
  }

  function weitNetz(p, i, j) {
    const teil = 150, n = teil + 1, halb = 65 * KACHEL;
    const mx = (i + 0.5) * KACHEL, mz = (j + 0.5) * KACHEL;
    const orte = new Float32Array(n * n * 3), ecken = new Uint32Array(teil * teil * 6);
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const u = (a / teil - 0.5) * 2, v = (b / teil - 0.5) * 2;
      const x = halb * u * Math.abs(u), z = halb * v * Math.abs(v);
      let h = grundHoehe(p, mx + x, mz + z);
      if (p.zustand === "eis" || p.zustand === "lava") h = Math.max(h, p.spiegel);
      const unten = Math.max(Math.abs(x), Math.abs(z)) < 2.4 * KACHEL ? 500 : 3;
      orte.set([x, h - (x * x + z * z) / (2 * p.r) - unten, z], (b * n + a) * 3);
    }
    let m = 0;
    for (let b = 0; b < teil; b++) for (let a = 0; a < teil; a++) {
      const e = b * n + a;
      ecken.set([e, e + n, e + 1, e + 1, e + n, e + n + 1], m);
      m += 6;
    }
    return netz(p, orte, ecken, mx, mz);
  }

  return {
    takt(kamera) {
      const p = reise.an ? null : welt();
      const jetzt = p ? lage.welt : "";
      if (jetzt !== stempel) { leere(); stempel = jetzt; }
      gruppe.visible = !!p && p.art === "fest" && hoehe(kamera.position.y) < 60000;
      if (!gruppe.visible) return;
      const X = lage.ax + kamera.position.x, Z = lage.az + kamera.position.z;
      const i = Math.floor(X / KACHEL), j = Math.floor(Z / KACHEL);
      const soll = new Map();
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) soll.set(`${i + a},${j + b}`, Math.max(Math.abs(a), Math.abs(b)) < 2 ? 64 : 24);
      for (const [k, e] of kacheln) if (!soll.has(k)) { raeume(e); kacheln.delete(k); }
      let frisch = 0;
      for (const [k, teilung] of soll) {
        const e = kacheln.get(k);
        if (e?.teilung === teilung || frisch >= 3) continue;
        const [a, b] = k.split(",").map(Number);
        const { orte, ecken } = kachelNetz(p, a, b, teilung);
        if (e) raeume(e);
        kacheln.set(k, { m: netz(p, orte, ecken, a * KACHEL, b * KACHEL), steine: teilung === 64 ? geroell(p, a, b) : null, teilung, a, b });
        frisch++;
      }
      for (const e of kacheln.values()) {
        e.m.position.set(e.a * KACHEL - lage.ax, basisHoehe(), e.b * KACHEL - lage.az);
        e.steine?.position.copy(e.m.position);
      }
      if (!fern || ((fern.i !== i || fern.j !== j) && performance.now() - fern.t > 700)) {
        if (fern) wirf(fern.m);
        fern = { m: weitNetz(p, i, j), i, j, t: performance.now() };
      }
      fern.m.position.set((fern.i + 0.5) * KACHEL - lage.ax, basisHoehe(), (fern.j + 0.5) * KACHEL - lage.az);
      if (p.zustand === "wasser" || p.zustand === "lava") {
        if (!see) {
          see = new THREE.Mesh(flach, p.zustand === "lava" ? glut : wasser);
          see.scale.setScalar(5 * KACHEL);
          see.frustumCulled = false;
          gruppe.add(see);
        }
        see.position.set((i + 0.5) * KACHEL - lage.ax, basisHoehe() + p.spiegel + (p.zustand === "lava" ? 0.03 : 0), (j + 0.5) * KACHEL - lage.az);
      }
    }
  };
}

const KUGEL_VS = "varying vec3 vO; varying vec3 vW; void main() { vO = position; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
const GLSL_SCHICHT = `
  ${GLSL_KORN}
  float fbm(vec3 p) { return rauschen(p) * 0.5 + rauschen(p * 2.07) * 0.26 + rauschen(p * 4.31) * 0.14 + rauschen(p * 9.7) * 0.07 + rauschen(p * 21.3) * 0.03; }
  float napf(vec3 p) {
    vec3 a = floor(p - 0.5);
    float h = 0.0;
    for (int n = 0; n < 8; n++) {
      vec3 z = a + vec3(mod(float(n), 2.0), mod(floor(float(n) / 2.0), 2.0), floor(float(n) / 4.0));
      if (streu(z) > 0.6) continue;
      float weit = 0.12 + streu(z + 3.1) * streu(z + 3.1) * 0.24;
      float d = distance(p, z + 0.35 + 0.3 * vec3(streu(z + 1.3), streu(z + 2.7), streu(z + 4.9))) / weit;
      if (d < 1.5) h += d < 1.0 ? (d * d - 1.0) * weit + pow(d, 6.0) * weit * 0.35 : weit * 0.35 * (1.0 - (d - 1.0) * 2.0) * (1.0 - (d - 1.0) * 2.0);
    }
    return h;
  }`;

function felsKugel(p, gemein) {
  const stoff = new THREE.ShaderMaterial({
    uniforms: {
      sonne: gemein.sonne, schleier: gemein.schleier, punktig: { value: 0 }, uhr: gemein.uhr,
      a: { value: new THREE.Color(p.farben[0]).convertLinearToSRGB() }, b: { value: new THREE.Color(p.farben[1]).convertLinearToSRGB() },
      art: { value: new THREE.Vector4(p.oberflaeche === "krater" ? 1 : p.oberflaeche === "duenen" ? 0.45 : 0, p.zustand === "wasser" ? 1 : p.zustand === "eis" ? 2 : p.zustand === "lava" ? 3 : 0, p.wasser ?? 0, p.saat % 53) },
      luft: { value: new THREE.Vector4(0, 0, 0, 0) }, wolken: { value: p.wolken || 0 }, abstandsMass: { value: 1 }
    },
    vertexShader: KUGEL_VS,
    fragmentShader: `
      varying vec3 vO; varying vec3 vW;
      uniform vec3 sonne, schleier, a, b;
      uniform vec4 art, luft;
      uniform float punktig, wolken, uhr, abstandsMass;
      ${GLSL_SCHICHT}
      float gestalt(vec3 d) {
        float h = fbm(d * 2.3 + art.w);
        h += fbm(d * 11.0 - art.w) * 0.28;
        if (art.x > 0.0) h += (napf(d * 4.0 + art.w) * 0.55 + napf(d * 13.0) * 0.3 + napf(d * 37.0) * 0.14) * art.x;
        return h;
      }
      void main() {
        vec3 d = normalize(vO);
        float h = gestalt(d);
        vec3 t = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), q = cross(d, t);
        float e = 0.0035;
        vec3 hang = t * (gestalt(normalize(d + t * e)) - h) + q * (gestalt(normalize(d + q * e)) - h);
        float stufe = 0.38 + art.z * 0.45;
        bool nass = art.y > 0.5 && fbm(d * 2.3 + art.w) * 1.25 < stufe;
        vec3 n = nass ? d : normalize(d - hang / e * 0.085);
        float fleck = smoothstep(0.38, 0.72, fbm(d * 4.7 + art.w + 7.0));
        vec3 grund = mix(a, b, fleck) * (0.62 + 0.62 * fbm(d * 17.0));
        grund *= 0.86 + 0.28 * smoothstep(0.35, 0.95, h);
        vec3 glut = vec3(0.0);
        float glanz = 0.0;
        vec3 blick = normalize(cameraPosition - vW);
        if (nass && art.y < 1.5) {
          grund = mix(vec3(0.015, 0.09, 0.2), vec3(0.06, 0.34, 0.46), smoothstep(stufe - 0.09, stufe, fbm(d * 2.3 + art.w) * 1.25));
          glanz = pow(max(dot(reflect(-blick, d), sonne), 0.0), 60.0) * 0.8;
        } else if (art.y > 1.5 && art.y < 2.5) {
          float riss = 1.0 - smoothstep(0.0, 0.035, abs(fbm(d * 7.0 + fbm(d * 3.0) * 1.7) - 0.5));
          grund = mix(vec3(0.86, 0.91, 0.95) * (0.82 + 0.3 * fbm(d * 23.0)), vec3(0.52, 0.31, 0.22), riss * 0.8);
        } else if (art.y > 2.5) {
          float ader = 1.0 - smoothstep(0.0, 0.045, abs(fbm(d * 8.0 + art.w) - 0.5));
          glut = vec3(1.0, 0.36, 0.05) * (ader * 1.1 + (nass ? 0.75 : 0.0)) * (0.7 + 0.6 * fbm(d * 40.0));
        }
        float pol = abs(dot(d, normalize(vec3(0.15, 0.2, 1.0))));
        if (art.y > 0.5 && art.y < 1.5) grund = mix(grund, vec3(0.92, 0.95, 0.98), smoothstep(0.87, 0.94, pol + (fbm(d * 15.0) - 0.5) * 0.1));
        float dicht2 = (fbm(d * 190.0) - 0.5) * 0.55 + (fbm(d * 1300.0) - 0.5) * 0.4;
        grund *= 1.0 + dicht2 * (1.0 - abstandsMass);
        float flach = dot(d, sonne);
        float hell = max(dot(n, sonne), 0.0) * smoothstep(-0.08, 0.22, flach);
        vec3 farbe = grund * (0.025 + 1.15 * hell) + vec3(1.0, 0.95, 0.85) * glanz * smoothstep(0.0, 0.2, flach);
        if (wolken > 0.01) {
          vec3 w = d + vec3(fbm(d * 3.0 + 4.0), fbm(d * 3.0 + 9.0), fbm(d * 3.0 + 1.0)) * 0.55;
          float decke = smoothstep(0.72 - wolken * 0.32, 0.92 - wolken * 0.2, fbm(w * vec3(3.2, 6.5, 3.2) + uhr * 0.004) + dicht2 * 0.45 * (1.0 - abstandsMass));
          vec3 ton = mix(vec3(1.0), luft.rgb, smoothstep(0.7, 0.9, wolken)) * (1.0 + dicht2 * 0.7 * (1.0 - abstandsMass));
          farbe = mix(farbe, ton * (0.04 + 0.85 * smoothstep(-0.1, 0.5, flach)), decke * min(1.0, wolken + 0.35) * (0.45 + 0.55 * abstandsMass));
        }
        farbe += glut * (1.0 - 0.55 * smoothstep(0.0, 0.4, flach)) * (1.0 - wolken);
        float rand = pow(1.0 - max(dot(d, blick), 0.0), 2.6);
        vec3 abend = mix(vec3(1.0, 0.45, 0.2), luft.rgb, smoothstep(0.0, 0.35, flach));
        farbe = mix(farbe, abend * smoothstep(-0.2, 0.4, flach) * 1.15, clamp(rand * luft.w * 1.2, 0.0, 0.9) * abstandsMass);
        farbe *= 0.86 + 0.14 * smoothstep(0.0, 0.5, dot(d, blick));
        gl_FragColor = vec4(mix(farbe, vec3(0.95, 0.93, 0.85), punktig) + schleier, 1.0);
      }`
  });
  if (p.atmosphaere) {
    const c = new THREE.Color(p.atmosphaere.farbe).convertLinearToSRGB();
    stoff.uniforms.luft.value.set(c.r, c.g, c.b, p.atmosphaere.dichte);
  }
  return new THREE.Mesh(new THREE.SphereGeometry(1, 144, 96), stoff);
}

function gasKugel(p, gemein) {
  const [a, b, c] = [0, 1, 2].map(n => new THREE.Color(p.farben[n % p.farben.length]).convertLinearToSRGB());
  return new THREE.Mesh(new THREE.SphereGeometry(1, 144, 96), new THREE.ShaderMaterial({
    uniforms: { sonne: gemein.sonne, schleier: gemein.schleier, uhr: gemein.uhr, a: { value: a }, b: { value: b }, c: { value: c }, punktig: { value: 0 }, abstandsMass: { value: 1 } },
    vertexShader: KUGEL_VS,
    fragmentShader: `
      varying vec3 vO; varying vec3 vW;
      uniform vec3 sonne, schleier, a, b, c;
      uniform float punktig, uhr, abstandsMass;
      ${GLSL_SCHICHT}
      void main() {
        vec3 d = normalize(vO);
        float zieh = uhr * 0.006 * sin(d.y * 19.0);
        vec3 w = vec3(d.x * cos(zieh) - d.z * sin(zieh), d.y, d.x * sin(zieh) + d.z * cos(zieh));
        float wirbel = (fbm(w * vec3(4.0, 14.0, 4.0)) - 0.5) * 0.22 + (fbm(w * vec3(13.0, 34.0, 13.0)) - 0.5) * 0.07;
        float band = sin((d.y + wirbel) * 29.0) * 0.5 + 0.5;
        float breit = sin((d.y + wirbel * 0.6) * 12.0 + 1.7) * 0.5 + 0.5;
        float fein = sin((d.y + wirbel * 1.8) * 83.0) * 0.5 + 0.5;
        vec3 farbe = mix(mix(a, b, smoothstep(0.18, 0.82, band)), c, breit * 0.55) * (0.88 + 0.2 * fein);
        vec3 fleckOrt = normalize(vec3(0.55, -0.34, 0.76));
        vec3 weg = w - fleckOrt;
        float oval = length(vec2(length(weg.xz), weg.y * 2.1));
        float sturm = 1.0 - smoothstep(0.09, 0.19, oval + wirbel * 0.25);
        farbe = mix(farbe, vec3(0.72, 0.3, 0.17) * (0.8 + 0.45 * fbm(vec3(atan(weg.y, weg.x) * 3.0 + oval * 40.0, oval * 25.0, uhr * 0.02))), sturm);
        farbe = mix(farbe, vec3(0.52, 0.47, 0.42), smoothstep(0.72, 0.95, abs(dot(d, normalize(vec3(0.15, 0.25, 1.0))))));
        float schlieren = (fbm(w * vec3(80.0, 420.0, 80.0)) - 0.5) * 0.7 + (fbm(w * vec3(500.0, 1800.0, 500.0)) - 0.5) * 0.45;
        farbe *= 1.0 + schlieren * (1.0 - abstandsMass);
        vec3 blick = normalize(cameraPosition - vW);
        float flach = dot(d, sonne), mitte = max(dot(d, blick), 0.0);
        vec3 aus = farbe * (0.03 + 0.88 * smoothstep(-0.1, 0.75, flach)) * (0.55 + 0.45 * pow(mitte, 0.35));
        aus += vec3(0.9, 0.75, 0.55) * pow(1.0 - mitte, 3.0) * smoothstep(-0.15, 0.4, flach) * 0.55;
        gl_FragColor = vec4(mix(aus, vec3(1.0, 0.9, 0.72), punktig) + schleier, 1.0);
      }`
  }));
}

function hof(p, gemein) {
  return new THREE.Mesh(new THREE.SphereGeometry(1.035, 96, 64), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    uniforms: { sonne: gemein.sonne, farbe: { value: new THREE.Color(p.atmosphaere.farbe).convertLinearToSRGB() }, dicht: { value: p.atmosphaere.dichte } },
    vertexShader: KUGEL_VS,
    fragmentShader: `
      varying vec3 vO; varying vec3 vW;
      uniform vec3 sonne, farbe;
      uniform float dicht;
      void main() {
        vec3 d = normalize(vO), blick = normalize(cameraPosition - vW);
        float saum = smoothstep(0.0, 0.34, -dot(d, blick));
        gl_FragColor = vec4(farbe * pow(saum, 1.7) * smoothstep(-0.35, 0.45, dot(d, sonne)) * dicht * 1.1, 1.0);
      }`
  }));
}

const HEIMAT = { id: "erde", r: ERDE.r, ort: [0, 0, 0], art: "fest", oberflaeche: "huegel", farben: ["#3d7a45", "#9a855a"], saat: 3, spiegel: null, zustand: "wasser", wasser: 0.66, wolken: 0.5, atmosphaere: { farbe: "#6aa6f5", dichte: 0.8 } };

export function erzeugePlaneten(scene) {
  const gemein = { sonne: { value: new THREE.Vector3(0, 1, 0) }, schleier: { value: new THREE.Color(0, 0, 0) }, uhr: { value: 0 } };
  const koerper = [HEIMAT, ...PLANETEN].map(p => {
    const netz = p.art === "gas" ? gasKugel(p, gemein) : felsKugel(p, gemein);
    netz.material.depthWrite = false;
    if (p.atmosphaere) netz.add(hof(p, gemein));
    netz.traverse(o => { o.frustumCulled = false; o.userData.keinSchatten = true; });
    scene.add(netz);
    return { p, netz };
  });
  const mondBlick = new THREE.Vector3(0.42, 0.13, -0.9).normalize(), blick = new THREE.Vector3();
  return {
    folge(kamera, sonne, tag) {
      gemein.sonne.value.copy(sonne);
      gemein.uhr.value = (performance.now() / 1000) % 3600;
      gemein.schleier.value.setRGB(0.16, 0.3, 0.46).multiplyScalar(tag);
      const hier = globalOrt(kamera.position), aussen = kamera.far * 0.72;
      for (const { p, netz } of koerper) {
        netz.visible = reise.an || p.id !== lage.welt;
        const v = [p.ort[0] - hier[0], p.ort[1] - hier[1], p.ort[2] - hier[2]];
        const weit = Math.max(1, Math.hypot(...v));
        blick.set(v[0] / weit, v[1] / weit, v[2] / weit);
        if (p.id === "mond" && lage.welt === "erde") mondBlick.copy(blick);
        const echt = Math.min(0.999, p.r / Math.max(weit, p.r * 1.001));
        const sinus = Math.max(0.0011, echt);
        netz.material.uniforms.punktig.value = echt < 0.0011 ? 0.9 : 0;
        const frei = Math.min(1, Math.max(0, (weit / p.r - 1.06) / 0.5));
        if (netz.material.uniforms.abstandsMass) netz.material.uniforms.abstandsMass.value = frei;
        const mitte = aussen / (1 + sinus * 1.04);
        netz.scale.setScalar(mitte * sinus);
        netz.position.copy(kamera.position).addScaledVector(blick, mitte);
        netz.renderOrder = -9 - Math.log10(weit) / 40;
        for (const kind of netz.children) {
          kind.visible = echt >= 0.004 && weit > p.r * 1.09;
          kind.material.uniforms.dicht.value = p.atmosphaere.dichte * frei;
          kind.renderOrder = netz.renderOrder - 0.0004;
        }
      }
      return mondBlick;
    }
  };
}

export function erzeugeSprung(scene) {
  const ANZAHL = 900, orte = new Float32Array(ANZAHL * 6), farben = new Float32Array(ANZAHL * 6);
  const saat = Array.from({ length: ANZAHL }, () => ({ um: Math.random() * Math.PI * 2, weit: 5 + Math.random() ** 1.6 * 130, tief: Math.random() * 520, eile: 0.65 + Math.random() * 0.8, ton: Math.random() }));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(orte, 3).setUsage(THREE.DynamicDrawUsage));
  saat.forEach((s, i) => farben.set([0.75 + 0.25 * s.ton, 0.85 + 0.15 * s.ton, 1, 0, 0.02, 0.14], i * 6));
  geo.setAttribute("color", new THREE.BufferAttribute(farben, 3));
  const stoff = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const striche = new THREE.LineSegments(geo, stoff);
  striche.frustumCulled = false;
  striche.renderOrder = 8;
  striche.visible = false;
  scene.add(striche);
  const nach = new THREE.Vector3();
  let weg = 0;
  return {
    takt(kamera, dt, staerke) {
      striche.visible = staerke > 0.001;
      if (!striche.visible) return;
      weg += dt * (60 + 900 * staerke);
      stoff.opacity = Math.min(1, staerke * 1.4);
      striche.position.copy(kamera.position);
      kamera.getWorldDirection(nach);
      striche.lookAt(nach.multiplyScalar(-1).add(kamera.position));
      const lang = 0.6 + staerke * staerke * 110;
      saat.forEach((s, i) => {
        const z = ((s.tief + weg * s.eile) % 520) - 480;
        const x = Math.cos(s.um) * s.weit, y = Math.sin(s.um) * s.weit;
        orte.set([x, y, z, x, y, z - lang * s.eile], i * 6);
      });
      geo.attributes.position.needsUpdate = true;
    }
  };
}

export function asteroidenBilder(scene) {
  const stoffe = ["#8a8078", "#6f6a66", "#9a8a72"].map(farbe => new THREE.MeshStandardMaterial({ color: farbe, roughness: 1, flatShading: true }));
  const formen = Array.from({ length: 6 }, (_, form) => {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const stuetzen = formPunkte(form).map(p => new THREE.Vector3(...p));
    const ort = geo.attributes.position, v = new THREE.Vector3();
    for (let n = 0; n < ort.count; n++) {
      v.fromBufferAttribute(ort, n).normalize();
      let beste = stuetzen[0], nah = -2;
      for (const s of stuetzen) {
        const d = v.dot(s) / s.length();
        if (d > nah) { nah = d; beste = s; }
      }
      v.multiplyScalar(beste.length());
      ort.setXYZ(n, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  });
  return {
    dazu(b) {
      const netz = new THREE.Mesh(formen[b.form], stoffe[b.form % stoffe.length]);
      netz.scale.setScalar(b.r);
      netz.position.set(...b.ort);
      scene.add(netz);
      return netz;
    },
    weg: netz => scene.remove(netz),
    folge(liste) {
      for (const { rb, bild } of liste.values()) {
        bild.position.copy(rb.translation());
        bild.quaternion.copy(rb.rotation());
      }
    }
  };
}
