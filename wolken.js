import * as THREE from "three";

const KACHEL = 9600;
const DECKE = 950;
const DRIFT = 7;
const SCHALL = 340;
const LOCH_BLEIBT = 60, LOCH_HEILT = 30;

const lose = start => {
  let s = start;
  return () => ((s = (s * 48271) % 2147483647) - 1) / 2147483646;
};
const um = (x, m) => ((x % m) + m) % m;
const weich = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function saeen(dicht) {
  const wurf = lose(90001);
  const aus = [];
  for (let n = 0; n < (dicht ? 62 : 44); n++) {
    const mx = wurf() * KACHEL, mz = wurf() * KACHEL, my = DECKE - 90 + wurf() * 190;
    const breit = 130 + wurf() * wurf() * 330;
    const ballen = Math.round((dicht ? 9 : 6) + breit / (dicht ? 34 : 60));
    for (let k = 0; k < ballen; k++) {
      const w = wurf() * Math.PI * 2, f = Math.sqrt(wurf());
      const r = breit * (0.22 + 0.26 * (1 - f * 0.7) + wurf() * 0.08);
      const hoch = (1 - f) * breit * 0.34 * wurf();
      aus.push({ x: um(mx + Math.cos(w) * f * breit, KACHEL), y: my + hoch + r * 0.12, z: um(mz + Math.sin(w) * f * breit * 0.75, KACHEL), r, hell: Math.min(1, 0.25 + hoch / (breit * 0.22)), korn: wurf() * 40 });
    }
  }
  return aus;
}

function schattenBild(ballen) {
  const n = 512, c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, n, n);
  g.globalCompositeOperation = "lighter";
  const f = n / KACHEL;
  for (const b of ballen) {
    const r = b.r * f;
    for (const dx of [-n, 0, n]) for (const dz of [-n, 0, n]) {
      const x = b.x * f + dx, y = b.z * f + dz;
      if (x + r < 0 || x - r > n || y + r < 0 || y - r > n) continue;
      const v = g.createRadialGradient(x, y, r * 0.2, x, y, r);
      v.addColorStop(0, "rgba(255,255,255,0.55)");
      v.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = v;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.flipY = false;
  return t;
}

export const WOLKEN_U = {
  wolkenKarte: { value: null },
  wolkenLage: { value: new THREE.Vector4(0, 0, KACHEL, 0) },
  wolkenSonne: { value: new THREE.Vector2(-0.53, 0.41) },
  wolkenLoch: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  wolkenHeil: { value: new THREE.Vector4(0, 0, 0, 0) }
};

const LOCH_GLSL = `
uniform vec4 wolkenLoch[4];
uniform vec4 wolkenHeil;
float wolkenRest(vec3 p) {
  float rest = 1.0;
  for (int i = 0; i < 4; i++) {
    float r = wolkenLoch[i].w;
    if (r > 0.0) rest *= 1.0 - (1.0 - smoothstep(r * 0.85, r * 1.1, distance(p, wolkenLoch[i].xyz))) * wolkenHeil[i];
  }
  return rest;
}`;

export const SCHATTEN_GLSL = `
uniform sampler2D wolkenKarte;
uniform vec4 wolkenLage;
uniform vec2 wolkenSonne;
${LOCH_GLSL}
float wolkenSchatten(vec3 w) {
  if (wolkenLage.w <= 0.0 || w.y > ${DECKE}.0) return 1.0;
  vec2 q = w.xz + wolkenSonne * (${DECKE}.0 - w.y);
  float dick = texture2D(wolkenKarte, (q - wolkenLage.xy) / wolkenLage.z).r;
  return 1.0 - min(1.0, dick * 1.35) * wolkenLage.w * wolkenRest(vec3(q.x, ${DECKE}.0, q.y));
}`;

export function beschatte(sh) {
  if (!sh.fragmentShader.includes("#include <lights_fragment_end>") || !sh.vertexShader.includes("#include <worldpos_vertex>")) return;
  Object.assign(sh.uniforms, WOLKEN_U);
  sh.vertexShader = "varying vec3 vWolkenW;\n" + sh.vertexShader.replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
{
  vec4 wk = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  wk = instanceMatrix * wk;
  #endif
  vWolkenW = (modelMatrix * wk).xyz;
}`);
  sh.fragmentShader = "varying vec3 vWolkenW;\n" + SCHATTEN_GLSL + "\n" + sh.fragmentShader.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
{
  float ws = wolkenSchatten(vWolkenW);
  reflectedLight.directDiffuse *= ws;
  reflectedLight.directSpecular *= ws;
}`);
}

export function schattenAufAlles() {
  THREE.Material.prototype.onBeforeCompile = function (sh) { beschatte(sh); };
}

export function erzeugeWolken(scene, { dicht = true } = {}) {
  const ballen = saeen(dicht);
  WOLKEN_U.wolkenKarte.value = schattenBild(ballen);
  const MAX = 5200;
  const geo = new THREE.InstancedBufferGeometry();
  const platte = new THREE.PlaneGeometry(2, 2);
  geo.index = platte.index;
  geo.setAttribute("position", platte.attributes.position);
  const ort = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const art = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("ort", ort);
  geo.setAttribute("art", art);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...WOLKEN_U, versatz: { value: new THREE.Vector3() }, sicht: { value: 2400 }, dunst: { value: new THREE.Color("#cdebf5") }, tag: { value: 1 } },
    vertexShader: `
      attribute vec4 ort;
      attribute vec2 art;
      uniform vec3 versatz;
      uniform float sicht;
      varying vec2 vUv;
      varying vec3 vArt;
      varying float vWeit;
      ${LOCH_GLSL}
      void main() {
        vec3 mitte = ort.xyz + versatz;
        float r = ort.w;
        vec4 mv = viewMatrix * vec4(mitte, 1.0);
        float weg = length(mv.xyz);
        float da = wolkenRest(mitte) * smoothstep(r * 0.1, r * 1.3, weg) * (1.0 - smoothstep(sicht * 0.65, sicht, weg));
        mv.xy += position.xy * r * vec2(1.15, 0.85);
        vUv = position.xy;
        vArt = vec3(art, da);
        vWeit = smoothstep(sicht * 0.25, sicht, weg);
        gl_Position = da < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 dunst;
      uniform float tag;
      varying vec2 vUv;
      varying vec3 vArt;
      varying float vWeit;
      void main() {
        float k = vArt.y;
        float zaus = sin(vUv.x * 5.3 + k) * sin(vUv.y * 6.1 - k * 1.7) + 0.5 * sin((vUv.x + vUv.y) * 11.0 + k * 2.3);
        float rand = length(vUv) + zaus * 0.13;
        float a = smoothstep(1.0, 0.3, rand) * 0.82 * vArt.z;
        if (a < 0.012) discard;
        float licht = clamp(vArt.x * 0.75 + vUv.y * 0.42 + 0.22, 0.0, 1.0);
        vec3 farbe = mix(vec3(0.66, 0.71, 0.8), vec3(1.0, 0.99, 0.97), licht) * tag;
        gl_FragColor = vec4(mix(farbe, dunst, vWeit * 0.7), a);
      }`
  });
  const netz = new THREE.Mesh(geo, mat);
  netz.frustumCulled = false;
  netz.renderOrder = 4;
  netz.userData.keinSchatten = true;
  scene.add(netz);

  let drift = 0, gebautBei = 0, uhr = 1, sichtbar = [];
  const zuletzt = new THREE.Vector3(1e9, 0, 0);

  function ordne(kam, sicht) {
    zuletzt.copy(kam);
    gebautBei = drift;
    uhr = 0;
    const liste = [];
    const x0 = um(drift, KACHEL);
    for (const b of ballen) {
      const bx = b.x + x0;
      const kx = Math.round((kam.x - bx) / KACHEL), kz = Math.round((kam.z - b.z) / KACHEL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const x = bx + (kx + i) * KACHEL, z = b.z + (kz + j) * KACHEL;
        const q = (x - kam.x) ** 2 + (b.y - kam.y) ** 2 + (z - kam.z) ** 2;
        if (q < (sicht + b.r) ** 2) liste.push({ x, y: b.y, z, r: b.r, hell: b.hell, korn: b.korn, q });
      }
    }
    liste.sort((a, b) => b.q - a.q);
    if (liste.length > MAX) liste.splice(0, liste.length - MAX);
    liste.forEach((p, n) => {
      ort.array.set([p.x, p.y, p.z, p.r], n * 4);
      art.array.set([p.hell, p.korn], n * 2);
    });
    geo.instanceCount = liste.length;
    ort.needsUpdate = art.needsUpdate = true;
    sichtbar = liste;
  }

  const loecher = [];
  const frontGeo = new THREE.SphereGeometry(1, 40, 24);

  function druckfront(punkt, kraft, ref) {
    const huelle = new THREE.Mesh(frontGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { stark: { value: 0 } },
      vertexShader: "varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }",
      fragmentShader: "varying vec3 vN; varying vec3 vV; uniform float stark; void main() { float saum = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 5.0); gl_FragColor = vec4(vec3(0.86, 0.92, 1.0) * saum * stark, 1.0); }"
    }));
    huelle.position.copy(punkt);
    huelle.frustumCulled = false;
    huelle.userData.keinSchatten = true;
    scene.add(huelle);
    loecher.push({ p: punkt.clone(), ref: Math.max(1, ref), klar: Math.min(40000, Math.max(1, ref) * Math.sqrt(Math.max(kraft, 1) / 0.02)), r: Math.max(1, ref), alter: 0, huelle });
    if (loecher.length > 4) scene.remove(loecher.shift().huelle);
  }

  function lochStand(dt) {
    for (let i = loecher.length - 1; i >= 0; i--) {
      const l = loecher[i];
      l.alter += dt;
      l.r += SCHALL * dt;
      l.p.x += DRIFT * dt;
      const stark = Math.sqrt((l.ref * 2.5) / l.r);
      l.huelle.visible = l.r < 7000 && stark > 0.03;
      l.huelle.scale.setScalar(l.r);
      l.huelle.material.uniforms.stark.value = Math.min(0.4, stark);
      if (l.alter > LOCH_BLEIBT + LOCH_HEILT && !l.huelle.visible) { scene.remove(l.huelle); l.huelle.material.dispose(); loecher.splice(i, 1); }
    }
    for (let i = 0; i < 4; i++) {
      const l = loecher[i];
      WOLKEN_U.wolkenLoch.value[i].set(l?.p.x || 0, l?.p.y || 0, l?.p.z || 0, l ? Math.min(l.r, l.klar) : 0);
      WOLKEN_U.wolkenHeil.value.setComponent(i, l ? 1 - weich(LOCH_BLEIBT, LOCH_BLEIBT + LOCH_HEILT, l.alter) : 0);
    }
  }

  function restBei(x, y, z) {
    let rest = 1;
    for (let i = 0; i < loecher.length; i++) {
      const l = loecher[i], r = Math.min(l.r, l.klar);
      const d = Math.hypot(x - l.p.x, y - l.p.y, z - l.p.z);
      rest *= 1 - (1 - weich(r * 0.85, r * 1.1, d)) * WOLKEN_U.wolkenHeil.value.getComponent(i);
    }
    return rest;
  }

  return {
    druckfront,
    takt(kamera, dt, { sonne, nebel, raum = 0, tag = 1 }) {
      drift += DRIFT * dt;
      uhr += dt;
      lochStand(dt);
      const hoch = kamera.position.y;
      netz.visible = hoch < 16000;
      WOLKEN_U.wolkenLage.value.set(um(drift, KACHEL), 0, KACHEL, 0.7);
      if (sonne.y > 0.05) WOLKEN_U.wolkenSonne.value.set(sonne.x / sonne.y, sonne.z / sonne.y);
      if (!netz.visible) return 0;
      const sicht = Math.min(kamera.far * 0.97, 6500);
      mat.uniforms.sicht.value = sicht;
      mat.uniforms.dunst.value.copy(nebel).convertLinearToSRGB();
      mat.uniforms.tag.value = (1 - raum * 0.4) * (0.045 + 0.955 * tag);
      if (uhr > 0.35 || zuletzt.distanceToSquared(kamera.position) > 120 * 120) ordne(kamera.position, sicht);
      mat.uniforms.versatz.value.set(drift - gebautBei, 0, 0);
      if (Math.abs(hoch - DECKE) > 420) return 0;
      let dick = 0;
      const k = kamera.position;
      for (let n = sichtbar.length - 1; n >= 0 && n > sichtbar.length - 400; n--) {
        const p = sichtbar[n];
        const d = Math.hypot(p.x + drift - gebautBei - k.x, (p.y - k.y) * 1.3, p.z - k.z);
        if (d < p.r) dick += (1 - d / p.r) * restBei(p.x, p.y, p.z);
      }
      return Math.min(1, dick * 0.9);
    }
  };
}
