import * as THREE from "three";
import { imUmriss } from "./weltplatz.js";

const uhr = { value: 0 };

function haut(see) {
  const stoff = new THREE.MeshStandardMaterial({ color: see.farbe, roughness: 0.16, metalness: 0.25, transparent: true, opacity: see.deckung, side: THREE.DoubleSide, depthWrite: false });
  stoff.onBeforeCompile = sh => {
    sh.uniforms.uhr = uhr;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFlut;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFlut = (modelMatrix * vec4(position, 1.0)).xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uhr;\nvarying vec2 vFlut;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec2 kippe = vec2(
          cos(vFlut.x * 0.71 + vFlut.y * 0.23 + uhr * 1.3) + 0.6 * cos(vFlut.x * -0.37 + vFlut.y * 1.19 - uhr * 1.9),
          cos(vFlut.y * 0.57 - vFlut.x * 0.31 + uhr * 1.1) + 0.6 * cos(vFlut.y * 1.43 + vFlut.x * 0.83 + uhr * 2.2)) * 0.055;
        normal = normalize(normal + (viewMatrix * vec4(kippe.x, 0.0, kippe.y, 0.0)).xyz);`);
  };
  return stoff;
}

export function baueGewaesser(ziel, seen) {
  const gruppe = new THREE.Group();
  for (const see of seen || []) {
    const umriss = new THREE.Shape(see.p.map(([x, z]) => new THREE.Vector2(x, -z)));
    const flaeche = new THREE.Mesh(new THREE.ShapeGeometry(umriss).rotateX(-Math.PI / 2), haut(see));
    flaeche.position.y = see.y;
    flaeche.renderOrder = 1;
    flaeche.receiveShadow = true;
    gruppe.add(flaeche);
  }
  ziel.add(gruppe);
  return {
    weg() {
      gruppe.removeFromParent();
      for (const m of gruppe.children) { m.geometry.dispose(); m.material.dispose(); }
    }
  };
}

export function gewaesserTakt(sekunden) {
  uhr.value = sekunden % 600;
}

export function tauchDunst(seen, kamera, nebel) {
  const { x, y, z } = kamera.position;
  const see = (seen || []).find(s => y < s.y && y > s.y - 40 && imUmriss(s.p, x, z));
  if (!see) return;
  nebel.color.set(see.farbe).multiplyScalar(0.55);
  nebel.near = 1;
  nebel.far = 25 + 70 * (1 - see.deckung);
}
