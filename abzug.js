import * as THREE from "three";

const REGLER = { satt: 1.06, biss: 0.34, hell: 0.965, rand: 0.5, glut: 0.3 };

export function erzeugeAbzug(renderer) {
  const mass = new THREE.Vector2();
  const stoff = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { roh: { value: null }, ...Object.fromEntries(Object.entries(REGLER).map(([n, v]) => [n, { value: v }])) },
    vertexShader: "varying vec2 ort; void main() { ort = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `
      uniform sampler2D roh;
      uniform float satt, biss, hell, rand, glut;
      varying vec2 ort;
      const vec3 gewicht = vec3(0.2126, 0.7152, 0.0722);
      void main() {
        vec3 c = texture2D(roh, ort).rgb * hell;
        c = mix(c, c * c * (3.0 - 2.0 * c), biss);
        c = clamp(mix(vec3(dot(c, gewicht)), c, satt), 0.0, 1.0);
        float weit = c.r - min(c.g, c.b);
        if (c.r > c.g && weit > 0.001) {
          float hang = (c.g - c.b) / weit;
          float zug = smoothstep(0.05, 0.4, hang) * (1.0 - smoothstep(0.65, 0.98, hang)) * clamp(weit / c.r, 0.0, 1.0) * glut;
          float grau = dot(c, gewicht);
          vec3 warm = mix(vec3(grau), c, 1.0 + 0.5 * zug) * mix(vec3(1.0), vec3(1.07, 1.0, 0.88), zug);
          c = warm * grau / max(dot(warm, gewicht), 0.001);
        }
        vec2 q = ort * 2.0 - 1.0;
        float kante = clamp(1.0 - dot(q, q) * 0.25, 0.0, 1.0);
        c *= mix(1.0, kante * kante, rand);
        float korn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        gl_FragColor = vec4(clamp(c + (korn - 0.5) / 255.0, 0.0, 1.0), 1.0);
      }`
  });
  const blatt = new THREE.Scene();
  const flaeche = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), stoff);
  flaeche.frustumCulled = false;
  blatt.add(flaeche);
  const auge = new THREE.Camera();
  let bild = null;

  return function entwickle() {
    renderer.getDrawingBufferSize(mass);
    if (!bild || bild.image.width !== mass.x || bild.image.height !== mass.y) {
      bild?.dispose();
      bild = new THREE.FramebufferTexture(mass.x, mass.y);
      stoff.uniforms.roh.value = bild;
    }
    renderer.copyFramebufferToTexture(bild);
    const vorher = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(blatt, auge);
    renderer.autoClear = vorher;
  };
}
