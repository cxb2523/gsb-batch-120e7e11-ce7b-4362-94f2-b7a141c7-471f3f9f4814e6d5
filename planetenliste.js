const KM = 1000, MIO = 1e9, LJ = 9.4607e15;

export const ERDE = { r: 6371 * KM };

export const PLANETENLISTE = [
  { id: "mond", name: "Mond", en: "Moon", durchmesser: 3474.8 * KM, abstand: 384400 * KM, richtung: [0.42, 0.13, -0.9], art: "fest", oberflaeche: "krater", wasser: 0, temperatur: -20, farben: ["#9e9c97", "#5b5b61"], schwere: 0.165, saat: 1969 },
  { id: "glut", name: "Venus", en: "Venus", durchmesser: 12104 * KM, abstand: 41.4 * MIO, richtung: [-0.7, 0.2, 0.69], art: "fest", oberflaeche: "gebirge", wasser: 0.3, temperatur: 737, farben: ["#2d2522", "#614238"], schwere: 0.9, saat: 666, atmosphaere: { farbe: "#e0a255", dichte: 1 }, wolken: 0.85 },
  { id: "rost", name: "Mars", en: "Mars", durchmesser: 6779 * KM, abstand: 78.3 * MIO, richtung: [0.8, 0.25, 0.54], art: "fest", oberflaeche: "duenen", wasser: 0, temperatur: -60, farben: ["#c4673a", "#7c3822"], schwere: 0.38, saat: 41, atmosphaere: { farbe: "#d9a183", dichte: 0.42 }, wolken: 0.08 },
  { id: "frostin", name: "Europa", en: "Europa", durchmesser: 3121.6 * KM, abstand: 628.4 * MIO, richtung: [-0.31, 0.42, -0.85], art: "fest", oberflaeche: "glatt", wasser: 0.55, temperatur: -160, farben: ["#dde9f2", "#a8998a"], schwere: 0.134, saat: 113 },
  { id: "koloss", name: "Jupiter", en: "Jupiter", durchmesser: 139820 * KM, abstand: 629 * MIO, richtung: [-0.3, 0.41, -0.86], art: "gas", temperatur: -110, farben: ["#dab583", "#a06b45", "#f0dfba"], saat: 5, atmosphaere: { farbe: "#e8cfa4", dichte: 0.6 } },
  { id: "pelagia", name: "Pelagia", en: "Pelagia", durchmesser: 14600 * KM, abstand: 4.24 * LJ, richtung: [0.1, 0.7, 0.71], art: "fest", oberflaeche: "huegel", wasser: 0.68, temperatur: 14, farben: ["#4f9046", "#a9945f"], schwere: 1.05, saat: 7, atmosphaere: { farbe: "#79b2f2", dichte: 0.72 }, wolken: 0.5 }
];
