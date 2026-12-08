const NACHHALL = 0.9;

export function erzeugeDeck(RAPIER) {
  let halt = null;

  function tempoBei(rb, t) {
    const v = rb.linvel(), w = rb.angvel(), c = rb.translation();
    const r = [t.x - c.x, t.y - c.y, t.z - c.z];
    return { x: v.x + w.y * r[2] - w.z * r[1], y: v.y + w.z * r[0] - w.x * r[2], z: v.z + w.x * r[1] - w.y * r[0] };
  }

  return {
    get tempo() { return halt?.v || null; },
    loese() { halt = null; },
    pflege(world, fussRb, fussCol, boeden, fussHoehe, dt) {
      const t = fussRb.translation();
      const strahl = new RAPIER.Ray({ x: t.x, y: t.y, z: t.z }, { x: 0, y: -1, z: 0 });
      const treffer = world.castRay(strahl, fussHoehe + 1.4, true, undefined, undefined, fussCol);
      const unten = treffer?.collider.parent();
      const drauf = unten && boeden.find(b => b.handle === unten.handle);
      let neu = null;
      if (drauf) neu = { rb: drauf, rest: NACHHALL };
      else if (halt && !treffer && halt.rest > 0 && boeden.some(b => b.handle === halt.rb.handle)) neu = { ...halt, rest: halt.rest - dt };
      if (!neu) { halt = null; return null; }
      neu.v = tempoBei(neu.rb, t);
      const vorher = halt?.v || { x: 0, y: 0, z: 0 };
      const f = fussRb.linvel();
      if (halt) fussRb.setLinvel({ x: f.x + neu.v.x - vorher.x, y: f.y + neu.v.y - vorher.y, z: f.z + neu.v.z - vorher.z }, true);
      else if (Math.hypot(neu.v.x, neu.v.y, neu.v.z) > 0.5) fussRb.setLinvel({ x: neu.v.x, y: neu.v.y, z: neu.v.z }, true);
      halt = neu;
      return halt;
    }
  };
}
