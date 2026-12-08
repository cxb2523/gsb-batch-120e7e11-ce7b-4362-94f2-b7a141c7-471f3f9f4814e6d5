export default {
  de: "Brunnen", en: "Fountain", fest: true,
  bau(b) {
    for (let i = 0; i < 10; i++) {
      const w = (i / 10) * Math.PI * 2;
      b.kasten(i % 2 ? "#b9b4a8" : "#a8a296", [Math.cos(w) * 1.7, 0.33, Math.sin(w) * 1.7], [0.34, 0.66, 1.1], [0, -w, 0]);
    }
    b.walze("#3f9ab8", [0, 0.42, 0], 1.62, 0.08, undefined, 1, 10);
    b.walze("#b9b4a8", [0, 0.85, 0], 0.26, 1.5, undefined, 0.7);
    b.walze("#a8a296", [0, 1.65, 0], 0.4, 0.2, undefined, 1.8);
    b.knolle("#8fd4e8", [0, 1.95, 0], [0.18, 0.3, 0.18]);
  }
};
