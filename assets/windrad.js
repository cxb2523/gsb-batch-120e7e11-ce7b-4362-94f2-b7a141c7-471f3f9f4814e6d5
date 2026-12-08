export default {
  de: "Windrad", en: "Wind turbine", fest: true,
  bau(b) {
    b.walze("#e4e7ea", [0, 11, 0], 0.75, 22, undefined, 0.45, 10);
    b.kasten("#d3d8dd", [0, 22.3, 0.2], [1.1, 1, 2]);
    b.knolle("#c9453d", [0, 22.3, 1.35], [0.45, 0.45, 0.55]);
    for (let i = 0; i < 3; i++) {
      const w = (i / 3) * Math.PI * 2 + 0.4;
      b.kasten("#f2f4f6", [Math.sin(w) * 4.4, 22.3 + Math.cos(w) * 4.4, 1.3], [0.6, 8.4, 0.12], [0, 0.18, -w]);
    }
  }
};
