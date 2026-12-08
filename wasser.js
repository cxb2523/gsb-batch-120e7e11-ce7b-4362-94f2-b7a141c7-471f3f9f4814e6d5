import * as THREE from "three";
import { WASSER_Y, MEERBODEN, WELLEN, wellenZeit } from "./meerdaten.js";
import { WOLKEN_U, SCHATTEN_GLSL } from "./wolken.js";

const WEIT = 4500;
const zahl = v => v.toFixed(6);

function kraeusel() {
  const n = 256;
  const stoss = [];
  let saat = 31;
  const wurf = () => ((saat = (saat * 48271) % 2147483647) - 1) / 2147483646;
  while (stoss.length < 38) {
    const a = Math.round(wurf() * 26 - 13), b = Math.round(wurf() * 26 - 13);
    const lang = Math.hypot(a, b);
    if (lang < 2.5) continue;
    stoss.push([a, b, wurf() * Math.PI * 2, 1 / Math.pow(lang, 1.25)]);
  }
  const daten = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let gx = 0, gz = 0, h = 0;
      for (const [a, b, p, s] of stoss) {
        const ph = ((a * x + b * y) / n) * Math.PI * 2 + p;
        const c = Math.cos(ph) * s;
        gx += c * a; gz += c * b; h += Math.sin(ph) * s;
      }
      const i = (y * n + x) * 4;
      daten[i] = Math.max(0, Math.min(255, 128 + gx * 52));
      daten[i + 1] = Math.max(0, Math.min(255, 128 + gz * 52));
      daten[i + 2] = Math.max(0, Math.min(255, 128 + h * 170));
      daten[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(daten, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function tiefenBild(d) {
  const n = d?.n || 2;
  const daten = new Uint8Array(n * n).fill(255);
  if (d) {
    for (let ix = 0; ix < n; ix++) {
      for (let iz = 0; iz < n; iz++) {
        const tief = WASSER_Y - d.h[ix * n + iz];
        daten[iz * n + ix] = Math.round(Math.max(0, Math.min(1, tief / (WASSER_Y - MEERBODEN))) * 255);
      }
    }
  }
  const t = new THREE.DataTexture(daten, n, n, THREE.RedFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

function gitter(teile) {
  const g = new THREE.PlaneGeometry(2, 2, teile, teile);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const streck = u => Math.sign(u) * WEIT * (0.065 * Math.abs(u) + 0.935 * Math.abs(u) ** 3);
  for (let i = 0; i < p.count; i++) p.setXYZ(i, streck(p.getX(i)), 0, streck(p.getZ(i)));
  return g;
}

const WOGEN_GLSL = `
vec3 wogen(vec2 p, float t) {
  vec3 aus = vec3(0.0);
  float ph;
  ${WELLEN.map(([kx, kz, hub, tempo]) => `ph = ${zahl(kx)} * p.x + ${zahl(kz)} * p.y + ${zahl(tempo)} * t;
  aus += vec3(${zahl(hub)} * sin(ph), ${zahl(hub * kx)} * cos(ph), ${zahl(hub * kz)} * cos(ph));`).join("\n  ")}
  return aus;
}`;

export function erzeugeWasser(scene, d) {
  const grob = matchMedia("(pointer: coarse)").matches;
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    fog: true,
    transparent: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      zeit: { value: 0 },
      helle: { value: 1 },
      sonne: { value: new THREE.Vector3(-0.42, 0.8, 0.33).normalize() },
      horizont: { value: new THREE.Color("#cdebf5") },
      zenit: { value: new THREE.Color("#3f8fd8") },
      seicht: { value: new THREE.Color("#3fc2b4") },
      mitteltief: { value: new THREE.Color("#12708c") },
      tief: { value: new THREE.Color("#062c4e") },
      karte: { value: new THREE.Vector4(d?.mitte[0] || 0, d?.mitte[1] || 0, d?.groesse || 1, d ? 1 : 0) }
    }]),
    vertexShader: `
      uniform float zeit;
      varying vec3 vW;
      varying float vNah;
      #include <fog_pars_vertex>
      ${WOGEN_GLSL}
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNah = 1.0 - smoothstep(140.0, 520.0, distance(wp.xz, cameraPosition.xz));
        wp.y += wogen(wp.xz, zeit).x * vNah;
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float zeit, helle;
      uniform vec3 sonne, horizont, zenit, seicht, mitteltief, tief;
      uniform vec4 karte;
      uniform sampler2D rippel, grund;
      varying vec3 vW;
      varying float vNah;
      #include <common>
      #include <fog_pars_fragment>
      ${SCHATTEN_GLSL}
      ${WOGEN_GLSL}
      void main() {
        vec2 p = vW.xz;
        float t = zeit / 600.0;
        vec4 a = texture2D(rippel, p / 23.0 + vec2(11.0, 7.0) * t);
        vec4 b = texture2D(rippel, vec2(p.y, -p.x) / 8.7 + vec2(-17.0, 23.0) * t);
        vec4 c = texture2D(rippel, p / 131.0 + vec2(3.0, -2.0) * t);
        float weg = distance(cameraPosition, vW);
        vec2 gross = wogen(p, zeit).yz * mix(0.25, 1.0, vNah);
        vec2 klein = (a.rg - 0.5) * 0.34 + (b.rg - 0.5) * 0.2 * (1.0 - smoothstep(60.0, 300.0, weg)) + (c.rg - 0.5) * 0.2;
        vec2 steig = gross + klein;
        vec3 n = normalize(vec3(-steig.x, 1.0, -steig.y));
        vec3 v = normalize(cameraPosition - vW);
        bool unten = !gl_FrontFacing;
        if (unten) n.y = -n.y;

        vec2 u = (p - karte.xy) / karte.z + 0.5;
        float tiefe = 1.0;
        if (karte.w > 0.5 && abs(u.x - 0.5) < 0.499 && abs(u.y - 0.5) < 0.499) tiefe = texture2D(grund, u).r;
        float meter = tiefe * ${zahl(WASSER_Y - MEERBODEN)};

        float blick = max(dot(n, v), 0.0);
        float spiegel = unten ? 0.15 : 0.025 + 0.975 * pow(1.0 - blick, 5.0);
        vec3 r = reflect(-v, n);
        vec3 himmel = mix(horizont, zenit, pow(clamp(abs(r.y), 0.0, 1.0), 0.55));

        vec3 koerper = mix(seicht, mitteltief, smoothstep(0.3, 4.5, meter));
        koerper = mix(koerper, tief, smoothstep(3.0, 13.0, meter));
        float kamm = clamp(wogen(p, zeit).x * 2.2 + 0.35, 0.0, 1.0) * vNah;
        float durch = pow(max(dot(v, -normalize(vec3(sonne.x, 0.0, sonne.z))), 0.0), 3.0);
        koerper += seicht * kamm * (0.1 + 0.35 * durch);
        float schatten = wolkenSchatten(vW);
        koerper *= (0.55 + 0.45 * max(dot(n, sonne), 0.0)) * (0.55 + 0.45 * schatten);

        vec3 farbe = mix(koerper, himmel * (0.8 + 0.2 * schatten), spiegel);
        float rau = mix(260.0, 60.0, smoothstep(50.0, 900.0, weg));
        float glanz = pow(max(dot(r, sonne), 0.0), rau) * schatten;
        farbe += vec3(1.0, 0.93, 0.76) * glanz * mix(3.2, 0.8, smoothstep(50.0, 900.0, weg));

        float ufer = (1.0 - smoothstep(0.05, 0.9, meter)) * step(0.001, karte.w);
        float saum = 0.5 + 0.5 * sin(meter * 11.0 - zeit * 2.3 + c.b * 9.0);
        float schaum = ufer * smoothstep(0.35, 0.95, saum * 0.65 + b.b * 0.6);
        schaum = max(schaum, smoothstep(0.8, 0.97, kamm * 0.5 + b.b * 0.35 + a.b * 0.2) * 0.22 * vNah);
        farbe = mix(farbe, vec3(0.9, 0.96, 0.98) * (0.6 + 0.4 * schatten), clamp(schaum, 0.0, 0.85));

        float deckt = unten ? 0.72 : clamp(0.5 + meter * 0.14 + spiegel * 0.6 + schaum, 0.0, 0.97);
        gl_FragColor = vec4(farbe * helle, deckt);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  Object.assign(material.uniforms, WOLKEN_U, { rippel: { value: kraeusel() }, grund: { value: tiefenBild(d) } });

  const netz = new THREE.Mesh(gitter(grob ? 150 : 240), material);
  netz.position.y = WASSER_Y;
  netz.frustumCulled = false;
  netz.renderOrder = 1;
  scene.add(netz);

  return {
    folge(x, z) {
      netz.position.x = Math.round(x / 3) * 3;
      netz.position.z = Math.round(z / 3) * 3;
      material.uniforms.zeit.value = wellenZeit();
    },
    licht(richtung, dunst, helle = 1) {
      material.uniforms.helle.value = helle;
      if (richtung) material.uniforms.sonne.value.copy(richtung).normalize();
      material.uniforms.horizont.value.copy(dunst);
    }
  };
}
