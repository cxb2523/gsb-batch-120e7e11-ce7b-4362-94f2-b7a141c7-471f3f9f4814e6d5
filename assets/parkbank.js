export default {
  de: "Parkbank", en: "Bench", fest: true,
  bau(b) {
    for (const z of [-0.18, 0.02, 0.22]) b.kasten("#9a6b3f", [0, 0.46, z], [1.9, 0.06, 0.16]);
    for (const y of [0.72, 0.94]) b.kasten("#9a6b3f", [0, y, -0.36], [1.9, 0.15, 0.05], [-0.16, 0, 0]);
    for (const x of [-0.82, 0.82]) {
      b.kasten("#2f333a", [x, 0.22, 0.2], [0.08, 0.44, 0.08]);
      b.kasten("#2f333a", [x, 0.52, -0.33], [0.08, 1.04, 0.08], [-0.16, 0, 0]);
      b.kasten("#2f333a", [x, 0.42, -0.04], [0.08, 0.06, 0.6]);
    }
  }
};
