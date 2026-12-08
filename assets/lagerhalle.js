export default {
  de: "Wellblechhalle", en: "Tin hangar", fest: false,
  bau(b) {
    for (let i = 0; i <= 8; i++) {
      const w = (i / 8) * Math.PI;
      b.kasten(i % 2 ? "#8e9aa3" : "#a3aeb6", [Math.cos(w) * 5, Math.sin(w) * 5, 0], [0.18, 2.02, 12], [0, 0, w]);
    }
    b.kasten("#6e7880", [0, 2.35, -5.9], [8.6, 4.7, 0.2]);
    b.kasten("#b5522f", [0, 5.12, 6.04], [2.2, 0.34, 0.1]);
  }
};
