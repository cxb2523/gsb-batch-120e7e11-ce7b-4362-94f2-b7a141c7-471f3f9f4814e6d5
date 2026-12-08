import * as THREE from "three";
import { anlage, effekt, setzeLuft } from "./ton.js";
import { stimme, REICHWEITE } from "./klangbank.js";
import { GAENGE, ACHSE, LEERLAUF, ROTBEREICH, ladeZiel, traegeNach } from "./motorwerk.js";

const HOECHSTENS = 26;
const AUS_TEIL = {
  duese: "duese", rakete: "rakete", propeller: "propeller", nebel: "nebel", rauchwerfer: "zischen", feuerloescher: "zischen",
  fackel: "fackel", funken: "funken", plasma: "plasma", nox: "nox", laser: "laser", schild: "schild", stoersender: "stoer"
};
const BEIM_START = { konfetti: "konfetti", rakete: "zuendung", fallschirm: "schirm" };
const MIT_DOPPLER = ["motor", "lader", "propeller", "duese", "rakete"];

const klemm = x => Math.max(0, Math.min(1, x));

export function erzeugeKlangwerk(camera) {
  const spieler = new Map();
  const stimmen = new Map();
  const wunsch = new Map();
  const ort = new THREE.Vector3(), blick = new THREE.Vector3();
  const qBasis = new THREE.Quaternion(), qTeil = new THREE.Quaternion();
  let luft = 1;
  let naturPause = 3;
  const ich = { v: null, nass: 0 };
  let anschluss = null;
  const fuss = { weg: 0, vy: 0, nass: false, sprosse: 0 };

  function merke(wer) {
    let m = spieler.get(wer);
    if (!m) {
      m = { an: null, ruder: new Map(), feder: new Map(), dreh: [], pos: null, v: 0, rpm: LEERLAUF, gang: 0, spool: 0, vorGas: 0, stell: 0, blink: 0, knall: 0, frisch: 0 };
      spieler.set(wer, m);
    }
    m.frisch = 2;
    return m;
  }

  function wuensche(wer, art, s, h, pos, mehr) {
    if (!(s > 0.005)) return;
    const id = wer + "|" + art;
    wunsch.set(id, { id, art, s: Math.min(1.4, s), h, pos: pos && pos.clone(), eigen: wer === "ich" || wer === "stand" || !pos, mehr });
  }

  function beweglichkeit(m, plan, grafik, fx, dt) {
    let roh = 0;
    for (const [i, s] of fx) {
      if (plan.parts[i]?.t !== "steuerflaeche") continue;
      const alt = m.ruder.get(i) ?? s;
      roh = Math.max(roh, Math.abs(s - alt) / dt / 1.6);
      m.ruder.set(i, s);
    }
    if (m.plan !== plan) {
      m.plan = plan;
      m.gelenkig = plan.parts.some(p => p.t === "servo" || p.t === "mikro");
      m.dreh = [];
    }
    if (m.gelenkig && grafik.groups.length > 1) {
      grafik.groups[0].getWorldQuaternion(qBasis).invert();
      for (let g = 1; g < grafik.groups.length; g++) {
        grafik.groups[g].getWorldQuaternion(qTeil).premultiply(qBasis);
        const alt = m.dreh[g];
        if (!alt) { m.dreh[g] = qTeil.clone(); continue; }
        const tempo = alt.angleTo(qTeil) / dt;
        if (tempo > 0.06 && tempo < 7) roh = Math.max(roh, tempo / 1.1);
        alt.copy(qTeil);
      }
    }
    m.stell += (klemm(roh) - m.stell) * Math.min(1, dt * 14);
    return m.stell;
  }

  function getriebe(m, v, gas, frei, dt) {
    const rps = Math.abs(v) / 2.2;
    const bei = g => rps * GAENGE[g] * ACHSE * 60;
    const vorher = m.gang;
    if (bei(m.gang) > 5900 && m.gang < GAENGE.length - 1) m.gang++;
    else if (bei(m.gang) < 2300 && m.gang > 0) m.gang--;
    let soll = Math.max(LEERLAUF + gas * 1900 * klemm(1 - Math.abs(v) / 12), bei(m.gang));
    if (frei) soll = LEERLAUF + gas * (ROTBEREICH - 1500);
    soll = Math.min(ROTBEREICH, soll);
    m.rpm += (soll - m.rpm) * Math.min(1, dt * (soll > m.rpm ? 6 : 3.5));
    return !frei && m.gang > vorher;
  }

  function antriebston(wer, m, plan, pos, dt, { gas, v, frei = false }) {
    let ps = 0, turbo = false, lader = false;
    for (const p of plan.parts) {
      if (p.t === "motor") ps += p.k?.ps ?? 100;
      else if (p.t === "turbo") turbo = true;
      else if (p.t === "lader") lader = true;
    }
    if (!ps && plan.parts.some(p => (p.t === "rad_lenk" || p.t === "rad_fest") && p.k?.antrieb !== false)) ps = 100;
    if (!ps) return;
    const hoch = getriebe(m, v, gas, frei, dt);
    if (hoch && wer === "ich") effekt("schaltung", { staerke: 0.4 + 0.6 * gas });
    const u = m.rpm / ROTBEREICH;
    const altSpool = m.spool;
    m.spool = traegeNach(m.spool, gas > 0.1 ? ladeZiel(u) : 0, dt);
    wuensche(wer, "motor", 0.75 + 0.25 * klemm(ps / 600), m.rpm, pos, { zylinder: ps > 650 ? 8 : ps > 280 ? 6 : 4, last: hoch ? 0.1 : gas });
    if (turbo) {
      wuensche(wer, "turbo", m.spool, m.spool, pos);
      if (altSpool > 0.55 && gas < 0.1 && m.vorGas > 0.5) effekt("schaltung", { abstand: pos ? camera.position.distanceTo(pos) : 0, staerke: 1.3 });
    }
    if (lader) wuensche(wer, "lader", klemm(0.25 + u * gas), m.rpm / 60 * 9.4, pos);
    m.vorGas = gas;
  }

  function melde(wer, plan, grafik, fx, dt) {
    if (!anlage() || !(dt > 0) || !grafik?.groups[0]) return;
    const m = merke(wer);
    grafik.groups[0].getWorldPosition(ort);
    if (m.pos) {
      const weg = m.pos.distanceTo(ort);
      if (weg < 40 + m.v * dt * 3) m.v += (weg / dt - m.v) * Math.min(1, dt * 5);
      m.pos.copy(ort);
    } else m.pos = ort.clone();
    const abstand = camera.position.distanceTo(m.pos);

    const summe = new Map();
    const jetzt = new Set();
    let auspuff = null, blinkt = null, feuert = false;
    for (const [i, s] of fx) {
      const t = plan.parts[i]?.t;
      if (!t || !(s > 0)) continue;
      jetzt.add(i);
      if (BEIM_START[t] && m.an && !m.an.has(i)) effekt(BEIM_START[t], { abstand });
      if (t === "auspuff") auspuff = Math.max(auspuff ?? 0, s);
      else if (t === "blinker" || t === "blaulicht") blinkt = t;
      else if (t === "turbo" || t === "lader") feuert = true;
      else if (t === "fallschirm") wuensche(wer, "flattern", s * klemm(m.v / 30), klemm(m.v / 60), m.pos);
      else if (AUS_TEIL[t]) {
        const art = AUS_TEIL[t];
        const alt = summe.get(art) || { q: 0, n: 0 };
        alt.q += s * s;
        alt.n++;
        summe.set(art, alt);
      }
    }
    m.an = jetzt;
    for (const [art, { q, n }] of summe) {
      const hoehe = art === "propeller" ? Math.pow(Math.min(n, 6), -0.08) : 1;
      wuensche(wer, art, Math.sqrt(q / n) * Math.min(1.35, 0.88 + 0.12 * n), hoehe, m.pos);
    }

    if (blinkt && (m.blink -= dt) <= 0) {
      m.blink = blinkt === "blinker" ? 0.42 : 0.9;
      effekt("blink", { abstand, staerke: blinkt === "blinker" ? 1 : 0.4 });
    }
    if (feuert && (m.knall -= dt) <= 0) {
      m.knall = 0.12 + Math.random() * 0.7;
      if (auspuff !== null && auspuff < 0.5) effekt("knallen", { abstand });
    }

    const stell = beweglichkeit(m, plan, grafik, fx, dt);
    wuensche(wer, "servo", stell, 0.75 + 0.35 * stell, m.pos);

    if (wer === "ich") return;
    const steht = wer === "stand";
    if (auspuff !== null) antriebston(wer, m, plan, m.pos, dt, { gas: klemm((auspuff - 0.25) / 0.75), v: steht ? 0 : m.v, frei: steht });
    else if (m.v > 1.2 && !String(wer).startsWith("st:")) antriebston(wer, m, plan, m.pos, dt, { gas: 0.35, v: m.v });
    if (m.v > 1.5 && plan.parts.some(p => p.t.startsWith("rad_"))) wuensche(wer, "rollen", klemm(m.v / 28) * 0.8, klemm(m.v / 60), m.pos);
  }

  function eigen({ veh, plan, gas, bremse, radstand, ruhig, sitzt }, dt) {
    if (!anlage() || !(dt > 0)) return;
    const sitz = veh.bodies[veh.ana.sitzBody] || veh.bodies[0];
    if (!sitz) return;
    const m = merke("ich");
    const wo = sitzt ? null : m.pos;
    let raeder = 0, kontakt = 0, nass = 0;
    for (const b of veh.bodies) {
      nass = Math.max(nass, b.nass || 0);
      if (!b.vc) continue;
      for (const r of b.raeder) {
        raeder++;
        if (veh.serverModus || b.vc.wheelIsInContact(r.w)) kontakt++;
      }
    }
    const boden = raeder ? kontakt / raeder : 0;
    const lv = sitz.rb.linvel();
    const fern = veh.serverModus || veh.serverTempo !== undefined;
    const v = fern ? m.v : Math.hypot(lv.x, lv.y, lv.z);
    const dreh = sitz.rb.rotation();
    blick.set(...veh.vorwaerts).applyQuaternion(qTeil.set(dreh.x, dreh.y, dreh.z, dreh.w));
    const laengs = fern ? m.v : lv.x * blick.x + lv.y * blick.y + lv.z * blick.z;
    const quer = fern ? 0 : Math.hypot(lv.x - blick.x * laengs, lv.z - blick.z * laengs);

    if (veh.motorAn) antriebston("ich", m, plan, wo, dt, { gas: Math.min(1, Math.abs(gas)), v: laengs, frei: raeder > 0 && boden < 0.25 });
    if (raeder) {
      wuensche("ich", "rollen", klemm(Math.abs(laengs) / 24) * boden, klemm(Math.abs(laengs) / 60), wo);
      const zieht = klemm((quer - 3.2) / 7) + (bremse && Math.abs(laengs) > 8 ? 0.55 : 0);
      wuensche("ich", "quietschen", klemm(zieht) * boden, 0.85 + klemm(quer / 30) * 0.35, wo);
    }

    let hub = 0;
    for (const z of radstand || []) {
      const alt = m.feder.get(z.teil) ?? z.feder;
      hub = Math.max(hub, Math.abs(z.feder - alt) / dt);
      m.feder.set(z.teil, z.feder);
    }
    if (hub > 2.4 && boden > 0) effekt("landung", { staerke: klemm(hub / 7) * 0.6 });

    if (nass > 0.04) {
      if (ich.nass <= 0.04 && v > 2.5) effekt("platsch", { staerke: klemm(v / 18) });
      wuensche("ich", "wasser", klemm(nass * (0.12 + v / 22)), klemm(v / 40), wo);
    }
    ich.nass = nass;

    if (ich.v && ich.wem === veh && !ruhig && !fern) {
      const verlust = Math.hypot(ich.v.x, ich.v.y, ich.v.z) - Math.hypot(lv.x, lv.y, lv.z);
      const prall = ich.v.y < -3.5 ? lv.y - ich.v.y : 0;
      const schlag = Math.max(verlust, prall);
      if (schlag > 9 && schlag < 120) effekt("absturz", { staerke: klemm(0.45 + schlag / 40) });
      else if (schlag > 4 && schlag <= 9) effekt("krach", { staerke: klemm(0.15 + schlag / 14) });
    }
    ich.wem = veh;
    ich.v = { x: lv.x, y: lv.y, z: lv.z };
  }

  function gehen({ rb, grund, klettert, see }, dt) {
    if (!anlage() || !(dt > 0)) return;
    const v = rb.linvel(), t = rb.translation();
    const vy = v.y - (grund?.y || 0);
    const tempo = Math.hypot(v.x - (grund?.x || 0), v.z - (grund?.z || 0));
    const nass = see !== null && t.y - 0.4 < see;
    if (nass && !fuss.nass && fuss.vy < -1.5) effekt("platsch", { staerke: klemm(-fuss.vy / 10) });
    fuss.nass = nass;
    if (klettert) {
      if (Math.abs(v.y) > 0.5 && (fuss.sprosse -= dt) <= 0) {
        fuss.sprosse = 0.34;
        effekt("leiter", { staerke: 0.7 });
      }
    } else if (nass) wuensche("fuss", "wasser", klemm(tempo / 9), 0.1, null);
    else {
      if (fuss.vy < -3.4 && vy > -1) effekt("landung", { staerke: klemm(-fuss.vy / 10) });
      else if (vy > 3.4 && Math.abs(fuss.vy) < 0.8) effekt("sprung");
      if (Math.abs(vy) < 0.7 && tempo > 0.6) {
        fuss.weg += tempo * dt;
        if (fuss.weg > (tempo > 5.5 ? 1.75 : 1.2)) {
          fuss.weg = 0;
          effekt("schritt", { staerke: 0.6 + klemm(tempo / 12) });
        }
      }
    }
    fuss.vy = vy;
  }

  function umgebung({ dichte, tempo, hoehe, ueberSee, tag, erde, warp, feuer }, dt) {
    luft = klemm(dichte);
    setzeLuft(0.04 + 0.96 * Math.sqrt(luft));
    const fahrt = klemm((tempo - 5) / 75);
    const grundWind = erde ? klemm(hoehe / 900) * 0.13 : 0.14;
    wuensche("welt", "wind", (fahrt + grundWind) * Math.sqrt(luft), klemm(tempo / 220), null);
    wuensche("welt", "brandung", ueberSee * klemm(1 - hoehe / 60), 1, null);
    if (warp) wuensche("welt", "warp", 1, 1, null);
    if (feuer) wuensche("feuer", "brand", klemm(0.45 + feuer.anzahl * 0.1), 1, feuer.ort);
    if ((naturPause -= dt) > 0) return;
    const dunkel = tag < 0.2;
    naturPause = 0.5 + Math.random() * 1.8;
    if (erde && hoehe < 40 && tempo < 14 && dunkel) effekt("grille", { pan: Math.random() * 1.6 - 0.8, staerke: 0.5 + Math.random() * 0.5 });
  }

  function weg(id, t) {
    const x = stimmen.get(id);
    stimmen.delete(id);
    x.laut.gain.setTargetAtTime(0, t, 0.05);
    x.ton.ende(t + 0.4);
    setTimeout(() => x.aus.disconnect(), 600);
  }

  function neueStimme(ctx, ziel, w) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 18000;
    const laut = ctx.createGain();
    laut.gain.value = 0;
    const aus = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    filter.connect(laut).connect(aus).connect(ziel);
    return { filter, laut, aus, ton: stimme(ctx, w.art, filter), abstand: w.abstand, naht: 0 };
  }

  function ruhe() {
    for (const id of [...stimmen.keys()]) weg(id, anschluss.currentTime);
    wunsch.clear();
    spieler.clear();
    ich.v = null;
  }

  function takt(dt, daempfung = 1) {
    const a = anlage();
    if (!a) return ruhe();
    const { ctx, ziel } = a;
    anschluss = ctx;
    const t = ctx.currentTime;
    camera.updateMatrixWorld();
    const liste = [];
    for (const w of wunsch.values()) {
      w.abstand = w.pos ? camera.position.distanceTo(w.pos) : 0;
      const nah = w.pos ? 1 / (1 + Math.pow(w.abstand / (REICHWEITE[w.art] ?? 14), w.eigen ? 0.9 : 1.35)) : 1;
      const medium = w.eigen ? 0.4 + 0.6 * luft : Math.sqrt(luft);
      w.laut = Math.min(1, nah * (w.eigen ? 1.15 : 1)) * medium * daempfung;
      w.rang = w.laut * w.s + (w.eigen ? 0.2 : 0);
      if (w.laut * w.s > 0.004) liste.push(w);
    }
    wunsch.clear();
    liste.sort((p, q) => q.rang - p.rang);
    const bleibt = new Set();
    for (const w of liste.slice(0, HOECHSTENS)) {
      bleibt.add(w.id);
      let x = stimmen.get(w.id);
      if (!x) stimmen.set(w.id, x = neueStimme(ctx, ziel, w));
      let doppler = 1;
      if (!w.eigen && dt > 0) {
        const diff = w.abstand - x.abstand;
        if (Math.abs(diff) < 60) x.naht += (diff / dt - x.naht) * Math.min(1, dt * 6);
        doppler = Math.max(0.62, Math.min(1.55, 343 / Math.max(100, 343 + x.naht)));
      }
      x.abstand = w.abstand;
      let pan = 0;
      if (w.pos) {
        blick.copy(w.pos).applyMatrix4(camera.matrixWorldInverse);
        pan = blick.x / (blick.length() + 3) * (w.eigen ? 0.35 : 0.85);
      }
      const dumpf = Math.min(18000 / (1 + w.abstand / 70), w.eigen ? 350 + 17650 * luft : 18000);
      x.filter.frequency.setTargetAtTime(Math.max(220, dumpf), t, 0.08);
      x.laut.gain.setTargetAtTime(w.laut, t, 0.05);
      x.aus.pan?.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.07);
      x.ton.setze(w.s, MIT_DOPPLER.includes(w.art) ? w.h * doppler : w.h, t, w.mehr);
    }
    for (const id of [...stimmen.keys()]) if (!bleibt.has(id)) weg(id, t);
    for (const [wer, m] of spieler) if (--m.frisch < 0) spieler.delete(wer);
  }

  return { melde, eigen, gehen, umgebung, takt, ruhe };
}
