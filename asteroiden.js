// test
const ZELLE_W = 700, UMLAUF = 120, NAH = 1400, FERN = 2200, UMKREIS = 2, BLEIBT = 450;
export const AB_HOEHE = 100000, AB_HOEHE_FREMD = 15000;

const streu = (...n) => {
  let h = 2166136261;
  for (const v of n) h = Math.imul(h ^ (v | 0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

export function brockenIn(i, j, k, sek) {
  const anzahl = Math.floor(streu(i, j, k, 1) * 1.25);
  const aus = [];
  for (let n = 0; n < anzahl; n++) {
    const z = s => streu(i, j, k, n, s);
    const versatz = z(2) * UMLAUF, runde = Math.floor((sek + versatz) / UMLAUF);
    const t = sek + versatz - runde * UMLAUF - UMLAUF / 2;
    const hoch = z(3) * 2 - 1, um = z(4) * Math.PI * 2, flach = Math.sqrt(1 - hoch * hoch), eile = 3 + z(5) ** 2 * 24;
    const v = [flach * Math.cos(um) * eile, hoch * eile, flach * Math.sin(um) * eile];
    const ort = [(i + z(6)) * ZELLE_W + v[0] * t, (j + z(7)) * ZELLE_W + v[1] * t, (k + z(8)) * ZELLE_W + v[2] * t];
    aus.push({ id: `${i},${j},${k},${n}`, runde, ort, v, r: 2 + z(9) ** 3 * 30, form: Math.floor(z(10) * 6), dreh: [z(11) - 0.5, z(12) - 0.5, z(13) - 0.5] });
  }
  return aus;
}

export function formPunkte(form) {
  const g = (1 + Math.sqrt(5)) / 2, roh = [];
  for (const a of [-1, 1]) for (const b of [-g, g]) roh.push([0, a, b], [a, b, 0], [b, 0, a]);
  const kante = [];
  for (let i = 0; i < roh.length; i++) for (let j = i + 1; j < roh.length; j++) {
    if (Math.hypot(...roh[i].map((v, n) => v - roh[j][n])) < 2.01) kante.push(roh[i].map((v, n) => (v + roh[j][n]) / 2));
  }
  return [...roh, ...kante].map((p, n) => {
    const l = Math.hypot(...p), f = 0.68 + streu(form, n, 99) * 0.55;
    return p.map(v => (v / l) * f);
  });
}

const frei = (ort, sperren) => sperren.every(s => Math.hypot(ort[0] - s.x, ort[1] - s.y, ort[2] - s.z) > 700);

export function erzeugeAsteroiden({ RAPIER, world, dazu = () => null, weg = () => {} }) {
  const da = new Map();
  let uhr = 1;

  function entferne(id) {
    const e = da.get(id);
    world.removeRigidBody(e.rb);
    weg(e.bild);
    da.delete(id);
  }

  function setze(b) {
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...b.ort).setLinvel(...b.v)
      .setAngvel({ x: b.dreh[0], y: b.dreh[1], z: b.dreh[2] }).setGravityScale(0).setCcdEnabled(true).setCanSleep(false));
    const huelle = new Float32Array(formPunkte(b.form).flatMap(p => p.map(v => v * b.r)));
    world.createCollider(RAPIER.ColliderDesc.convexHull(huelle).setDensity(9).setFriction(0.8).setRestitution(0.25), rb);
    da.set(b.id, { rb, runde: b.runde, v: b.v, getroffen: false, bild: dazu(b) });
  }

  return {
    liste: () => da,
    takt(dt, sek, wo, sperren = [], { versatz = [0, 0, 0], ab = AB_HOEHE } = {}) {
      for (const e of da.values()) {
        if (e.getroffen) continue;
        const v = e.rb.linvel();
        if (Math.hypot(v.x - e.v[0], v.y - e.v[1], v.z - e.v[2]) > 0.6) e.getroffen = true;
      }
      uhr += dt;
      if (uhr < 0.5) return;
      uhr = 0;
      const oben = !!wo && wo.y + versatz[1] > ab;
      for (const [id, e] of da) {
        const t = e.rb.translation();
        if (!oben || Math.hypot(t.x - wo.x, t.y - wo.y, t.z - wo.z) > FERN) entferne(id);
      }
      if (!oben) return;
      const mitte = [wo.x, wo.y, wo.z].map((v, n) => Math.floor((v + versatz[n]) / ZELLE_W));
      for (let a = -UMKREIS; a <= UMKREIS; a++) for (let b = -UMKREIS; b <= UMKREIS; b++) for (let c = -UMKREIS; c <= UMKREIS; c++) {
        for (const s of brockenIn(mitte[0] + a, mitte[1] + b, mitte[2] + c, sek)) {
          const alt = da.get(s.id);
          if (alt && (alt.getroffen || alt.runde === s.runde)) continue;
          if (alt) {
            const t = alt.rb.translation();
            if (Math.hypot(t.x - wo.x, t.y - wo.y, t.z - wo.z) < BLEIBT) continue;
            entferne(s.id);
          }
          const ort = s.ort.map((v, n) => v - versatz[n]);
          const d = Math.hypot(ort[0] - wo.x, ort[1] - wo.y, ort[2] - wo.z);
          if (d < NAH && d > s.r + 60 && s.ort[1] > ab && frei(ort, sperren)) setze({ ...s, ort });
        }
      }
    },
    leere() { for (const id of [...da.keys()]) entferne(id); },
    verschiebe([dx, dy, dz]) {
      for (const { rb } of da.values()) { const t = rb.translation(); rb.setTranslation({ x: t.x + dx, y: t.y + dy, z: t.z + dz }, true); }
    }
  };
}
