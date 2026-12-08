import * as THREE from "three";

const MAST = 4.6;
const LICHTER = 4;
const REICHT = 60;

const glatt = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function erzeugeGrundlicht({ gruppe }) {
  const mastGeo = new THREE.CylinderGeometry(0.07, 0.1, MAST, 6).translate(0, MAST / 2, 0);
  const kopfGeo = new THREE.SphereGeometry(0.28, 10, 8);
  const mastMat = new THREE.MeshStandardMaterial({ color: "#2d3138", roughness: 0.7 });
  const kopfMat = new THREE.MeshStandardMaterial({ color: "#6b6350", emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0, roughness: 0.4 });
  const lichter = Array.from({ length: LICHTER }, () => {
    const l = new THREE.PointLight("#ffd9a0", 0, 34, 2);
    gruppe.add(l);
    return l;
  });
  let masten = null, koepfe = null, koepfeOrt = [];

  function weg() {
    for (const m of [masten, koepfe]) m?.removeFromParent();
    masten?.dispose();
    koepfe?.dispose();
    masten = koepfe = null;
    koepfeOrt = [];
  }

  function aufbauen(fuesse) {
    weg();
    if (!fuesse.length) return;
    masten = new THREE.InstancedMesh(mastGeo, mastMat, fuesse.length);
    koepfe = new THREE.InstancedMesh(kopfGeo, kopfMat, fuesse.length);
    const m = new THREE.Matrix4();
    fuesse.forEach((f, i) => {
      masten.setMatrixAt(i, m.makeTranslation(f.x, f.y, f.z));
      koepfe.setMatrixAt(i, m.makeTranslation(f.x, f.y + MAST, f.z));
      koepfeOrt.push(new THREE.Vector3(f.x, f.y + MAST - 0.3, f.z));
    });
    for (const x of [masten, koepfe]) { x.frustumCulled = false; gruppe.add(x); }
  }

  function takt(kamera, tagAnteil) {
    const an = 1 - glatt(0.2, 0.6, tagAnteil);
    kopfMat.emissiveIntensity = 2.4 * an;
    const nah = [];
    if (an > 0.01) {
      for (const o of koepfeOrt) {
        const d = o.distanceToSquared(kamera);
        if (d > REICHT * REICHT) continue;
        if (nah.length < LICHTER) nah.push([d, o]);
        else {
          let w = 0;
          for (let i = 1; i < LICHTER; i++) if (nah[i][0] > nah[w][0]) w = i;
          if (d < nah[w][0]) nah[w] = [d, o];
        }
      }
    }
    lichter.forEach((l, i) => {
      if (nah[i]) l.position.copy(nah[i][1]);
      l.intensity = nah[i] ? 520 * an : 0;
    });
  }

  return { aufbauen, takt, anzahl: () => koepfeOrt.length };
}
