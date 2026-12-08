export default {
  de: "Verkehrskegel", en: "Cone", fest: false,
  bau(b) {
    b.kasten("#33363b", [0, 0.03, 0], [0.46, 0.06, 0.46]);
    b.walze("#f06a1d", [0, 0.2, 0], 0.17, 0.28, undefined, 0.72);
    b.walze("#f3f1ea", [0, 0.4, 0], 0.123, 0.13, undefined, 0.76);
    b.walze("#f06a1d", [0, 0.57, 0], 0.093, 0.21, undefined, 0.35);
  }
};
