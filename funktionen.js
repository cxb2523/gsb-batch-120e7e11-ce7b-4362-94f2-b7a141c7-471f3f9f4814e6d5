const ROLLEN = {
  servo: [["regler", "minus", "plus"]],
  mikro: [["regler", "minus", "plus"], ["neigung", "runter", "hoch"]],
  propeller: [["regler", "minus", "plus"]],
  duese: [["halten", "taste"]],
  steuerflaeche: [["regler", "minus", "plus"]],
  bruch: [["ausloeser", "taste"]]
};
for (const t of ["scheinwerfer", "unterboden", "strahler", "blinker", "blaulicht", "laser", "stoersender", "nebel"]) ROLLEN[t] = [["schalter", "taste"]];
for (const t of ["konfetti", "rauchwerfer", "fackel", "feuerloescher"]) ROLLEN[t] = [["ausloeser", "taste"]];

export function funktionen(plan) {
  const bund = new Map();
  plan.parts.forEach((p, i) => {
    for (const [art, ...felder] of ROLLEN[p.t] || []) {
      const tasten = felder.map(f => p.k?.[f]);
      if (!tasten.some(Boolean)) continue;
      const id = `${art} ${p.t} ${tasten.join(" ")}`;
      let f = bund.get(id);
      if (!f) bund.set(id, (f = { id, art, typ: p.t, tasten, teile: [], namen: [] }));
      f.teile.push(i);
      if (p.k.name && !f.namen.includes(p.k.name)) f.namen.push(p.k.name);
    }
  });
  return [...bund.values()];
}

const rund = v => Math.round(v * 1000) / 1000;

export function merke(veh, halten) {
  const an = [...new Set([...veh.licht, ...veh.nebelAn].filter(([, v]) => v).map(([i]) => i))];
  const ziel = {}, hebel = {};
  for (const g of veh.gelenke) if (g.aktiv && g.ziel) ziel[g.teil] = rund(g.ziel);
  for (const [i, h] of veh.hebel) if (h > 0.005) hebel[i] = rund(h);
  return { halten: [...halten], an, ziel, hebel };
}

export function lies(roh) {
  let z = roh;
  if (typeof roh === "string") try { z = JSON.parse(roh); } catch { z = null; }
  return { halten: Array.isArray(z?.halten) ? z.halten : [], an: Array.isArray(z?.an) ? z.an : [], ziel: z?.ziel || {}, hebel: z?.hebel || {} };
}

export function stelleHer(veh, z) {
  veh.licht.clear();
  veh.nebelAn.clear();
  veh.hebel.clear();
  for (const i of z.an) {
    const t = veh.plan.parts[i]?.t;
    if (t && ROLLEN[t]?.[0][0] === "schalter") (t === "nebel" ? veh.nebelAn : veh.licht).set(i, true);
  }
  for (const g of veh.gelenke) if (g.art === "servo" || g.art === "mikro") g.ziel = Number(z.ziel[g.teil]) || 0;
  for (const [i, h] of Object.entries(z.hebel)) veh.hebel.set(Number(i), Math.max(0, Math.min(1, Number(h) || 0)));
}
