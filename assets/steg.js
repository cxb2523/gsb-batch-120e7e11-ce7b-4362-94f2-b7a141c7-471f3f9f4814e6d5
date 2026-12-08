export default {
  de: "Holzsteg", en: "Jetty", fest: true,
  bau(b) {
    for (let i = 0; i < 16; i++) b.kasten(i % 3 ? "#9c7449" : "#85603b", [0, 0.5 + (i % 5 === 2 ? 0.012 : 0), -3.75 + i * 0.5], [2.2, 0.1, 0.44]);
    for (const z of [-3.6, -1.2, 1.2, 3.6]) for (const x of [-1.02, 1.02]) b.walze("#5d422a", [x, -0.55, z], 0.13, 2.6, undefined, 0.9, 6);
  }
};
