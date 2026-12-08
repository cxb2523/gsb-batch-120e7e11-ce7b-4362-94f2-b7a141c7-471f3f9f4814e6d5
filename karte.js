const L = (de, en) => (window.WG ? WG.L(de, en) : de);
export const MAX_PUNKTE = 30;
const STUFEN = [150, 300, 600, 1200, 2500, 6000, 12000, 26000];

function knoten(tag, klasse = "", text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function erzeugeKarte({ wurzel, quelle, punkte, aendern, ich, andere, stationen }) {
  const mini = knoten("canvas", "miniKarte");
  mini.width = mini.height = 220;
  mini.title = L("Karte öffnen", "Open map");
  mini.tabIndex = 0;
  wurzel.append(mini);
  let nahStufe = 3, gross = null, mitte = null, uhr = 1;

  function male(c, zentrum, halb, voll) {
    const g = c.getContext("2d");
    const b = c.width, h = c.height, f = Math.min(b, h) / (2 * halb);
    const px = x => b / 2 + (x - zentrum.x) * f, py = z => h / 2 + (z - zentrum.z) * f;
    g.fillStyle = "#16507f";
    g.fillRect(0, 0, b, h);
    const q = quelle();
    if (q) for (const k of [q.weit, q.nah]) {
      if (k?.bild) g.drawImage(k.bild, px(k.x - k.groesse / 2), py(k.z - k.groesse / 2), k.groesse * f, k.groesse * f);
    }
    g.font = `${voll ? 14 : 12}px system-ui, sans-serif`;
    g.textAlign = "center";
    const liste = punkte();
    if (liste.length) {
      g.strokeStyle = "#ffd43bcc";
      g.lineWidth = 2;
      g.setLineDash([6, 5]);
      g.beginPath();
      liste.forEach((p, i) => g[i ? "lineTo" : "moveTo"](px(p.x), py(p.z)));
      g.stroke();
      g.setLineDash([]);
    }
    liste.forEach((p, i) => {
      g.fillStyle = "#ffd43b";
      g.beginPath();
      g.arc(px(p.x), py(p.z), voll ? 11 : 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#201600";
      g.fillText(String(i + 1), px(p.x), py(p.z) + (voll ? 5 : 4));
    });
    for (const s of stationen()) {
      g.fillStyle = s.meine ? "#46e0a0" : "#c9d6ff";
      g.fillRect(px(s.x) - 5, py(s.z) - 5, 10, 10);
      if (voll) g.fillText(s.name, px(s.x), py(s.z) - 10);
    }
    for (const a of andere()) {
      g.fillStyle = a.farbe || "#ff7ab6";
      g.beginPath();
      g.arc(px(a.x), py(a.z), 4, 0, Math.PI * 2);
      g.fill();
      if (voll) g.fillText(a.name || "", px(a.x), py(a.z) - 8);
    }
    const i = ich();
    if (i) {
      g.save();
      g.translate(px(i.x), py(i.z));
      g.rotate(Math.atan2(i.rx, -i.rz));
      g.fillStyle = "#ff5a4f";
      g.strokeStyle = "#fff";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8);
      g.closePath();
      g.fill(); g.stroke();
      g.restore();
    }
    return { px, py, f };
  }

  function listeNeu() {
    if (!gross) return;
    const box = gross.liste;
    box.replaceChildren();
    const alle = punkte();
    if (!alle.length) box.append(knoten("p", "karteLeer", L("Tippe auf die Karte, um einen Wegpunkt zu setzen.", "Tap the map to place a waypoint.")));
    alle.forEach((p, i) => {
      const zeile = knoten("div", "karteZeile");
      const name = knoten("input");
      name.value = p.name || "";
      name.maxLength = 24;
      name.placeholder = `${L("Punkt", "Point")} ${i + 1}`;
      name.onchange = () => aendern(l => { l[i].name = name.value.trim(); });
      const hoch = knoten("input", "karteHoehe");
      hoch.type = "number";
      hoch.value = Math.round(p.h);
      hoch.title = L("Höhe in Metern", "Altitude in metres");
      hoch.onchange = () => aendern(l => { l[i].h = Number(hoch.value) || 0; });
      const rauf = knoten("button", "", "↑");
      rauf.disabled = !i;
      rauf.title = L("früher", "earlier");
      rauf.onclick = () => aendern(l => { [l[i - 1], l[i]] = [l[i], l[i - 1]]; });
      const weg = knoten("button", "", "✕");
      weg.title = L("löschen", "delete");
      weg.onclick = () => aendern(l => l.splice(i, 1));
      zeile.append(knoten("b", "", String(i + 1)), name, hoch, knoten("i", "", "m"), rauf, weg);
      box.append(zeile);
    });
  }

  function oeffne() {
    if (gross) return;
    const huelle = knoten("div", "karteGross");
    const flaeche = knoten("canvas");
    const seite = knoten("aside");
    const kopf = knoten("header");
    const zu = knoten("button", "", "✕");
    zu.ariaLabel = L("Schliessen", "Close");
    zu.onclick = schliesse;
    kopf.append(knoten("strong", "", L("Karte und Wegpunkte", "Map and waypoints")), zu);
    const leiste = knoten("div", "karteLeiste");
    const knopf = (text, tun) => { const b = knoten("button", "", text); b.onclick = tun; leiste.append(b); return b; };
    let stufe = 5;
    knopf("+", () => { stufe = Math.max(0, stufe - 1); gross.halb = STUFEN[stufe]; });
    knopf("−", () => { stufe = Math.min(STUFEN.length - 1, stufe + 1); gross.halb = STUFEN[stufe]; });
    knopf(L("Zu mir", "Find me"), () => { const i = ich(); if (i) mitte = { x: i.x, z: i.z }; });
    knopf(L("Route leeren", "Clear route"), () => aendern(l => l.splice(0)));
    const liste = knoten("div", "karteListe");
    seite.append(kopf, leiste, liste);
    huelle.append(flaeche, seite);
    wurzel.append(huelle);
    const i = ich();
    mitte = i ? { x: i.x, z: i.z } : { x: 0, z: 0 };
    gross = { huelle, flaeche, liste, halb: STUFEN[stufe], abb: null };
    let griff = null;
    flaeche.onpointerdown = e => { griff = { x: e.clientX, y: e.clientY, mx: mitte.x, mz: mitte.z, weit: false }; flaeche.setPointerCapture(e.pointerId); };
    flaeche.onpointermove = e => {
      if (!griff || !gross.abb) return;
      const dx = e.clientX - griff.x, dy = e.clientY - griff.y;
      if (Math.hypot(dx, dy) > 6) griff.weit = true;
      if (!griff.weit) return;
      const r = flaeche.width / flaeche.clientWidth;
      mitte = { x: griff.mx - (dx * r) / gross.abb.f, z: griff.mz - (dy * r) / gross.abb.f };
    };
    flaeche.onpointerup = e => {
      const war = griff;
      griff = null;
      if (!war || war.weit || !gross.abb) return;
      const kasten = flaeche.getBoundingClientRect(), r = flaeche.width / kasten.width;
      const x = mitte.x + ((e.clientX - kasten.left) * r - flaeche.width / 2) / gross.abb.f;
      const z = mitte.z + ((e.clientY - kasten.top) * r - flaeche.height / 2) / gross.abb.f;
      if (punkte().length >= MAX_PUNKTE) return;
      aendern(l => l.push({ x: Math.round(x), z: Math.round(z), h: Math.round(Math.max(0, ich()?.y ?? 100)), name: "" }));
    };
    flaeche.onwheel = e => { e.preventDefault(); stufe = Math.max(0, Math.min(STUFEN.length - 1, stufe + Math.sign(e.deltaY))); gross.halb = STUFEN[stufe]; };
    listeNeu();
    uhr = 1;
  }

  function schliesse() {
    gross?.huelle.remove();
    gross = null;
  }

  addEventListener("keydown", e => { if (e.key === "Escape" && gross) { e.stopImmediatePropagation(); schliesse(); } }, true);
  mini.onclick = () => oeffne();
  mini.onkeydown = e => { if (e.key === "Enter") oeffne(); };
  mini.oncontextmenu = e => { e.preventDefault(); nahStufe = (nahStufe + 1) % STUFEN.length; uhr = 1; };
  mini.onwheel = e => { e.preventDefault(); nahStufe = Math.max(0, Math.min(STUFEN.length - 1, nahStufe + Math.sign(e.deltaY))); uhr = 1; };

  return {
    oeffne,
    schliesse,
    offen: () => !!gross,
    listeNeu,
    takt(dt, sichtbar) {
      mini.hidden = !sichtbar;
      if (!sichtbar && gross) schliesse();
      uhr += dt;
      if (uhr < 0.12) return;
      uhr = 0;
      const i = ich();
      if (!mini.hidden && i) male(mini, i, STUFEN[nahStufe], false);
      if (!gross) return;
      const c = gross.flaeche;
      if (c.width !== c.clientWidth || c.height !== c.clientHeight) { c.width = c.clientWidth; c.height = c.clientHeight; }
      if (c.width && c.height) gross.abb = male(c, mitte, gross.halb, true);
    }
  };
}
