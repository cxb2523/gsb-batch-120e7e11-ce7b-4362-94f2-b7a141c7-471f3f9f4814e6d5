export default {
  de: "Straßenlaterne", en: "Street lamp", fest: true,
  bau(b) {
    b.walze("#3a3f47", [0, 0.2, 0], 0.2, 0.4, undefined, 0.7);
    b.walze("#4a505a", [0, 2.4, 0], 0.08, 4.4, undefined, 0.75, 6);
    b.kasten("#4a505a", [0.42, 4.58, 0], [0.95, 0.08, 0.08]);
    b.kasten("#3a3f47", [0.9, 4.52, 0], [0.46, 0.14, 0.28]);
    b.kasten("#ffe9a8", [0.9, 4.43, 0], [0.34, 0.05, 0.2]);
  }
};
