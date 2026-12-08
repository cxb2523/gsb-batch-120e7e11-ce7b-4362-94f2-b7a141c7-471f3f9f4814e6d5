import * as THREE from "three";
import { hoeheBei } from "./weltdaten.js";
import { WASSER_Y, WELT_HALB, WELT_MITTE } from "./meerdaten.js";
import { WOLKEN_U } from "./wolken.js";

const leinwand = n => {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  return c;
};

function bodenFarbe(y, neigung) {
  if (y < WASSER_Y) return y < -8 ? [22, 78, 130] : [45, 125, 160];
  if (y < 0.4 && neigung < 0.05 && y < -0.4) return [196, 180, 128];
  const t = Math.min(1, Math.max(0, (y - 20) / 220));
  let f = [95 - 32 * t, 159 - 34 * t, 80 - 12 * t];
  const fels = Math.min(1, Math.max(0, (neigung - 0.28) / 0.25) + Math.max(0, (y - 300) / 200) * 0.7);
  f = f.map((v, i) => v + ([141, 138, 132][i] - v) * fels);
  const schnee = Math.min(1, Math.max(0, (y - 520) / 160));
  return f.map((v, i) => v + ([238, 242, 247][i] - v) * schnee);
}

function landKarte(d, flaechen) {
  const n = 1024, c = leinwand(n), g = c.getContext("2d");
  const roh = g.createImageData(n, n), s = d.groesse / n;
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      const x = d.x0 + (px + 0.5) * s, z = d.z0 + (py + 0.5) * s;
      const y = hoeheBei(d, x, z);
      const hang = hoeheBei(d, x + 12, z) - y, quer = hoeheBei(d, x, z + 12) - y;
      const schatten = Math.max(0.65, Math.min(1.25, 1 + (hang * 0.5 - quer * 0.35) / 12));
      const f = bodenFarbe(y, Math.hypot(hang, quer) / 12);
      const i = (py * n + px) * 4;
      roh.data[i] = f[0] * schatten; roh.data[i + 1] = f[1] * schatten; roh.data[i + 2] = f[2] * schatten; roh.data[i + 3] = 255;
    }
  }
  g.putImageData(roh, 0, 0);
  const px = x => (x - d.x0) / s, py = z => (z - d.z0) / s;
  g.fillStyle = "#2f6b36";
  for (let k = 0; k < d.baeume.length; k += 3) g.fillRect(px(d.baeume[k]) - 1, py(d.baeume[k + 1]) - 1, 2.4, 2.4);
  g.strokeStyle = "#55595f";
  g.lineCap = g.lineJoin = "round";
  for (const weg of d.wege) {
    const p = Array.isArray(weg) ? weg : weg.p;
    g.lineWidth = Math.max(1.8, (Array.isArray(weg) ? 11 : weg.b) / s);
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g[i ? "lineTo" : "moveTo"](px(p[i]), py(p[i + 1]));
    g.stroke();
  }
  for (const [x, z, bw, bd, , rot] of d.gebaeude) {
    g.save();
    g.translate(px(x), py(z));
    g.rotate(rot);
    g.fillStyle = "#c97b63";
    g.fillRect(-bw / s, -bd / s, (bw * 2) / s, (bd * 2) / s);
    g.restore();
  }
  for (const [x, z, b, t, farbe] of flaechen) {
    g.fillStyle = farbe;
    g.fillRect(px(x - b / 2), py(z - t / 2), Math.max(1, b / s), Math.max(1, t / s));
  }
  return c;
}

function meerKarte(inseln) {
  const n = 1024, c = leinwand(n), g = c.getContext("2d");
  g.fillStyle = "#16507f";
  g.fillRect(0, 0, n, n);
  const f = n / (2 * WELT_HALB);
  for (const [x, z] of inseln) {
    for (const [r, farbe] of [[95, "#2d7da0"], [60, "#d9c58b"], [45, "#5fa050"]]) {
      g.fillStyle = farbe;
      g.beginPath();
      g.arc((x - WELT_MITTE[0] + WELT_HALB) * f, (z - WELT_MITTE[1] + WELT_HALB) * f, Math.max(1.2, r * f), 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

function alsTextur(c) {
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.anisotropy = 8;
  return t;
}

export function erzeugeHimmel() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      raum: { value: 0 }, hoehe: { value: 0 }, innen: { value: 0 }, kam: { value: new THREE.Vector2() },
      sonne: { value: new THREE.Vector3(0, 1, 0) }, tag: { value: 1 }, gas: { value: new THREE.Vector4(0, 0, 0, 0) },
      luft: { value: new THREE.Vector4(0, 0, 0, 0) },
      fremd: { value: new THREE.Vector4(0, 6371000, 0, 0) }, tonA: { value: new THREE.Color() }, tonB: { value: new THREE.Color() },
      nah: { value: null }, nahLage: { value: new THREE.Vector4(0, 0, 1, 0) },
      weit: { value: null }, weitLage: { value: new THREE.Vector4(WELT_MITTE[0], WELT_MITTE[1], 2 * WELT_HALB, 0) },
      wolkenKarte: WOLKEN_U.wolkenKarte, wolkenLage: WOLKEN_U.wolkenLage, wolkenLoch: WOLKEN_U.wolkenLoch, wolkenHeil: WOLKEN_U.wolkenHeil
    },
    vertexShader: "varying vec3 vR; void main() { vR = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec3 vR;
      uniform float raum, hoehe, innen, tag;
      uniform vec3 sonne;
      uniform vec4 gas, fremd, luft;
      uniform vec3 tonA, tonB;
      uniform vec2 kam;
      uniform sampler2D nah, weit, wolkenKarte;
      uniform vec4 nahLage, weitLage, wolkenLage;
      uniform vec4 wolkenLoch[4];
      uniform vec4 wolkenHeil;
      const float ERDE = 6371000.0;
      float streu(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float rauschen(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(streu(i), streu(i + vec2(1.0, 0.0)), f.x), mix(streu(i + vec2(0.0, 1.0)), streu(i + 1.0), f.x), f.y);
      }
      float berg(vec2 p) { return rauschen(p) * 0.55 + rauschen(p * 2.7) * 0.28 + rauschen(p * 7.1) * 0.17; }
      void main() {
        vec3 d = normalize(vR);
        float steig = max(d.y, 0.0);
        vec3 himmel = mix(vec3(0.847, 0.941, 0.969), vec3(0.373, 0.706, 0.941), smoothstep(0.0, 0.75, steig));
        float abend = exp(-abs(sonne.y) * 7.0) * pow(max(dot(normalize(d.xz + 1e-5), normalize(sonne.xz + 1e-5)), 0.0), 3.0) * exp(-steig * 6.0);
        himmel = mix(vec3(0.003, 0.006, 0.016) * (1.0 + 2.0 * exp(-steig * 5.0)), himmel, tag);
        himmel += vec3(0.75, 0.3, 0.07) * abend * (1.0 - raum);
        himmel = mix(himmel, vec3(0.0, 0.0, 0.012), raum);
        float kimm = d.y + sqrt(2.0 * max(hoehe, 0.0) / ERDE);
        himmel += vec3(0.25, 0.5, 0.95) * exp(-max(kimm, 0.0) * 38.0) * raum;
        float finster = max(raum, (1.0 - tag) * step(0.0, d.y));
        if (finster > 0.3) {
          vec3 zelle = floor(d * 380.0);
          float funke = fract(sin(dot(zelle, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          himmel += vec3(step(0.9972, funke) * smoothstep(0.35, 0.9, finster) * (0.35 + 0.65 * fract(funke * 91.0)));
        }
        float scheibe = dot(d, sonne);
        himmel += vec3(1.0, 0.9, 0.68) * (smoothstep(0.99984, 0.99993, scheibe) * 1.4 + pow(max(scheibe, 0.0), 600.0) * 0.45) * smoothstep(-0.015, 0.01, d.y + raum);
        float an = smoothstep(250.0, 1700.0, hoehe);
        float b = (ERDE + hoehe) * d.y;
        float c = hoehe * (2.0 * ERDE + hoehe);
        float disk = b * b - c;
        if (an > 0.0 && d.y < 0.0 && disk > 0.0) {
          float t = c / (-b + sqrt(disk));
          vec2 p = kam + d.xz * t;
          float kueste = berg(p / 210000.0);
          vec3 fern = mix(vec3(0.075, 0.28, 0.47), mix(vec3(0.27, 0.46, 0.24), vec3(0.64, 0.55, 0.36), berg(p / 52000.0 + 9.0)), smoothstep(0.5, 0.53, kueste));
          vec3 boden = fern;
          vec2 w = (p - weitLage.xy) / weitLage.z + 0.5;
          float imMeer = (1.0 - smoothstep(0.42, 0.5, max(abs(w.x - 0.5), abs(w.y - 0.5)))) * weitLage.w;
          boden = mix(boden, texture2D(weit, w).rgb, imMeer);
          vec2 u = (p - nahLage.xy) / nahLage.z + 0.5;
          if (nahLage.w > 0.0 && abs(u.x - 0.5) < 0.5 && abs(u.y - 0.5) < 0.5) boden = texture2D(nah, u).rgb;
          float dick = texture2D(wolkenKarte, (p - wolkenLage.xy) / wolkenLage.z).r;
          float zug = smoothstep(0.32, 0.72, berg(p / 17000.0 + 3.0));
          vec3 q = vec3(p.x, 950.0, p.y);
          for (int i = 0; i < 4; i++) {
            float r = wolkenLoch[i].w;
            if (r > 0.0) zug *= 1.0 - (1.0 - smoothstep(r * 0.85, r * 1.1, distance(q, wolkenLoch[i].xyz))) * wolkenHeil[i];
          }
          float decke = min(1.0, dick * 1.3) * zug * smoothstep(1600.0, 5000.0, hoehe);
          boden = mix(boden, vec3(0.95, 0.97, 1.0), decke * 0.85);
          float dunst = (1.0 - exp(-t / (60000.0 + hoehe * 5.0))) * (1.0 - 0.45 * raum);
          boden = mix(boden, mix(vec3(0.82, 0.92, 0.97), vec3(0.3, 0.55, 0.92), raum), min(dunst + (1.0 - an) * 0.4, 0.93));
          himmel = mix(himmel, boden * (0.03 + 0.97 * tag), an);
        }
        gl_FragColor = vec4(mix(himmel, vec3(0.874, 0.902, 0.937) * (0.04 + 0.96 * tag), innen), 1.0);
        if (fremd.x > 0.5) {
          vec3 leer = vec3(0.0, 0.0, 0.008);
          vec3 zellen = floor(d * 380.0);
          float glitz = fract(sin(dot(zellen, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          leer += vec3(step(0.9972, glitz) * (0.35 + 0.65 * fract(glitz * 91.0))) * (fremd.x > 1.5 ? 1.0 - fremd.w : 1.0);
          leer += vec3(0.05, 0.06, 0.1) * smoothstep(0.45, 0.9, berg(d.xz * 4.0 + d.y * 3.0)) * exp(-abs(d.y - d.x * 0.5) * 3.0) * (fremd.x > 1.5 ? 1.0 - fremd.w : 1.0);
          float sch = dot(d, sonne);
          leer += vec3(1.0, 0.9, 0.68) * (smoothstep(0.99984, 0.99993, sch) * 1.4 + pow(max(sch, 0.0), 600.0) * 0.45);
          float R = fremd.y;
          float bb = (R + hoehe) * d.y, cc = hoehe * (2.0 * R + hoehe), diskr = bb * bb - cc;
          if (fremd.x < 1.5 && d.y < 0.0 && diskr > 0.0) {
            vec2 p = kam + d.xz * (cc / (-bb + sqrt(diskr)));
            float fleck = berg(p / 60000.0 + fremd.w);
            vec3 land = mix(tonA, tonB, smoothstep(0.35, 0.65, fleck)) * (0.75 + 0.5 * berg(p / 4000.0));
            if (fremd.z > 0.5) land = mix(land, vec3(sin(p.y / 90000.0 + berg(p / 200000.0) * 4.0) * 0.12 + 1.0) * tonA, 0.8);
            leer = land * (0.04 + 0.96 * max(sonne.y, 0.0));
          }
          if (fremd.x < 1.5 && luft.a > 0.0) {
            float tagHier = smoothstep(-0.15, 0.25, sonne.y);
            vec3 oben = luft.rgb * 0.42, rand = mix(luft.rgb, vec3(1.0), 0.28);
            vec3 dunstHier = mix(rand, oben, smoothstep(0.0, 0.55, max(d.y, 0.0)));
            dunstHier = mix(dunstHier, vec3(1.0, 0.55, 0.3), exp(-abs(sonne.y) * 6.0) * pow(max(sch, 0.0), 3.0) * 0.6);
            dunstHier = dunstHier * tagHier + vec3(1.0, 0.92, 0.75) * pow(max(sch, 0.0), 90.0) * 0.6 * tagHier;
            float dick = luft.a * exp(-max(hoehe, 0.0) / 14000.0) * (d.y < 0.0 ? 0.92 : 0.55 + 0.45 * exp(-d.y * 2.5));
            leer = mix(leer, dunstHier, clamp(dick, 0.0, 0.97));
          }
          gl_FragColor = vec4(leer, 1.0);
        }
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gas.rgb * (0.82 + 0.22 * d.y + 0.12 * berg(d.xz * 3.0 + d.y * 5.0)), gas.a);
      }`
  });
  const kugel = new THREE.Mesh(new THREE.SphereGeometry(2300, 48, 32), material);
  kugel.renderOrder = -10;
  kugel.frustumCulled = false;

  let bilder = null;
  return {
    mesh: kugel,
    karten: () => bilder,
    setzeKarte(d, { flaechen = [], inseln = [] } = {}) {
      const u = material.uniforms;
      const land = landKarte(d, flaechen), see = meerKarte(inseln);
      bilder = { nah: { bild: land, x: d.mitte[0], z: d.mitte[1], groesse: d.groesse }, weit: { bild: see, x: WELT_MITTE[0], z: WELT_MITTE[1], groesse: 2 * WELT_HALB } };
      u.nah.value = alsTextur(land);
      u.nahLage.value.set(d.mitte[0], d.mitte[1], d.groesse, 1);
      u.weit.value = alsTextur(see);
      u.weitLage.value.w = 1;
    },
    folge(kamera, raum, innen = 0, sonne, tag = 1, dunstGas = null, anders = null) {
      const u = material.uniforms;
      u.fremd.value.set(anders?.art || 0, anders?.r || 6371000, anders?.gas ? 1 : 0, anders?.saat || 0);
      if (anders?.luft) { u.luft.value.set(0, 0, 0, anders.luft.dichte); const c = new THREE.Color(anders.luft.farbe).convertLinearToSRGB(); u.luft.value.x = c.r; u.luft.value.y = c.g; u.luft.value.z = c.b; }
      else u.luft.value.w = 0;
      if (anders?.farben) { u.tonA.value.set(anders.farben[0]).convertLinearToSRGB(); u.tonB.value.set(anders.farben[1]).convertLinearToSRGB(); }
      if (dunstGas) material.uniforms.gas.value.set(dunstGas.r, dunstGas.g, dunstGas.b, 1);
      else material.uniforms.gas.value.w = 0;
      if (sonne) material.uniforms.sonne.value.copy(sonne);
      material.uniforms.tag.value = tag;
      material.uniforms.innen.value = innen;
      kugel.position.copy(kamera.position);
      material.uniforms.raum.value = raum;
      material.uniforms.hoehe.value = Math.max(1, anders ? anders.hoehe : kamera.position.y);
      material.uniforms.kam.value.set(anders ? anders.X : kamera.position.x, anders ? anders.Z : kamera.position.z);
    }
  };
}
