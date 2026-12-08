import * as THREE from "three";

const WUERFEL = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
const rohlinge = new Map();
function rohling(art, ecken, kopf = 1) {
  const name = art + ecken + ":" + kopf;
  if (!rohlinge.has(name)) rohlinge.set(name, (art === "walze" ? new THREE.CylinderGeometry(kopf, 1, 1, ecken) : new THREE.IcosahedronGeometry(1, ecken)).toNonIndexed());
  return rohlinge.get(name);
}

function werkbank() {
  const orte = [], toene = [];
  const matrix = new THREE.Matrix4(), dreh = new THREE.Quaternion(), winkel = new THREE.Euler(), punkt = new THREE.Vector3(), farbe = new THREE.Color();
  const leim = (geo, ton, wo, mass, neig = [0, 0, 0]) => {
    matrix.compose(new THREE.Vector3(...wo), dreh.setFromEuler(winkel.set(...neig)), new THREE.Vector3(...mass));
    farbe.set(ton);
    const feld = geo.attributes.position;
    for (let i = 0; i < feld.count; i++) {
      punkt.fromBufferAttribute(feld, i).applyMatrix4(matrix);
      orte.push(punkt.x, punkt.y, punkt.z);
      toene.push(farbe.r, farbe.g, farbe.b);
    }
  };
  return {
    kasten: (ton, wo, mass, neig) => leim(WUERFEL, ton, wo, mass, neig),
    walze: (ton, wo, r, h, neig, kopf = 1, ecken = 8) => leim(rohling("walze", ecken, kopf), ton, wo, [r, h, r], neig),
    knolle: (ton, wo, mass, neig, fein = 0) => leim(rohling("knolle", fein), ton, wo, mass, neig),
    guss() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(orte, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(toene, 3));
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.userData.geteilt = true;
      return geo;
    }
  };
}

export const fundus = new Map();
export const stoff = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });

async function hole(name) {
  if (fundus.has(name)) return;
  try {
    const { default: stueck } = await import(`./${name}.js`);
    const bank = werkbank();
    stueck.bau(bank);
    fundus.set(name, { id: name, de: stueck.de, en: stueck.en, fest: !!stueck.fest, geo: bank.guss() });
  } catch (fehler) {
    console.warn("asset fehlt", name, fehler);
  }
}

export async function ladeFundus(namen) {
  if (!namen) {
    try { namen = await (await fetch(new URL("index.json", import.meta.url))).json(); } catch { namen = []; }
  }
  await Promise.all([...new Set(namen)].filter(n => /^[a-z0-9_-]{1,32}$/.test(n) && n !== "satz").map(hole));
  return fundus;
}
