const NAMEN = {
  servo: ["Stellmotor", "Servo"], mikro: ["Micro Drive", "Micro drive"], propeller: ["Propeller", "Propeller"], duese: ["Düse", "Thruster"], bruch: ["Sollbruchstelle", "Breakaway"],
  scheinwerfer: ["Scheinwerfer", "Headlight"], unterboden: ["Unterbodenlicht", "Underglow"], strahler: ["Strahler", "Spotlight"], blinker: ["Blinker", "Indicator"], blaulicht: ["Blaulicht", "Beacon"],
  laser: ["Laser", "Laser"], stoersender: ["Störsender", "Jammer"], nebel: ["Nebel", "Smoke"], konfetti: ["Konfetti", "Confetti"], rauchwerfer: ["Rauchwerfer", "Smoke launcher"],
  fackel: ["Fackel", "Flare"], feuerloescher: ["Feuerlöscher", "Extinguisher"], steuerflaeche: ["Steuerfläche", "Control surface"]
};
const REICHT = 300;

const titelVon = (f, L) => `${L(...NAMEN[f.typ])}${f.art === "neigung" ? L(" neigen", " tilt") : ""}${f.namen.length ? ` ${f.namen.join(", ")}` : ""}`;

export function belegung(liste, darf, L) {
  return liste.flatMap(f => {
    const frei = f.tasten.filter(t => t && darf(t));
    return frei.length ? [`${titelVon(f, L)} [${frei.map(t => t.toUpperCase()).join(" / ")}]`] : [];
  }).join(" · ");
}

export function pultBauen({ wurzel, knoten, stationen, L }) {
  const kasten = knoten("section", { class: "funkPult", hidden: true });
  const rufer = knoten("button", { type: "button", class: "funkRufer", hidden: true, textContent: L("Station bedienen", "Operate station") });
  wurzel.append(kasten, rufer);
  let offen = null, nah = null, auffrischen = [];

  function zu() {
    stationen.bedienung(offen)?.loslassen();
    offen = null;
    kasten.hidden = true;
  }

  const taster = (b, text, taste) => {
    const k = knoten("button", { type: "button", textContent: text, disabled: !taste });
    k.onpointerdown = e => { k.setPointerCapture?.(e.pointerId); b.druecke(taste, true); };
    k.onpointerup = k.onpointercancel = k.onlostpointercapture = () => b.druecke(taste, false);
    return k;
  };
  const merker = (b, text, tun, istAn) => {
    const k = knoten("button", { type: "button", textContent: text, onclick: () => { tun(); male(); } });
    auffrischen.push(() => k.classList.toggle("an", istAn()));
    return k;
  };
  const male = () => auffrischen.forEach(f => f());

  function zeile(b, f) {
    const titel = `${titelVon(f, L)}${f.teile.length > 1 ? ` (${f.teile.length}x)` : ""}`;
    const [a, z] = f.tasten;
    const knoepfe = f.art === "regler" || f.art === "neigung"
      ? [taster(b, "−", a), taster(b, "+", z), merker(b, L("dauernd −", "keep −"), () => b.dauer(a, z), () => b.laeuft(a)), merker(b, L("dauernd +", "keep +"), () => b.dauer(z, a), () => b.laeuft(z))]
      : f.art === "halten" ? [taster(b, L("Schub", "Thrust"), a), merker(b, L("dauernd", "keep"), () => b.dauer(a), () => b.laeuft(a))]
      : f.art === "schalter" ? [merker(b, L("an / aus", "on / off"), () => b.tippe(a), () => b.an(f.teile[0]))]
      : [knoten("button", { type: "button", textContent: L("Auslösen", "Trigger"), onclick: () => b.tippe(a) })];
    return knoten("div", { class: "funkZeile" }, knoten("span", { textContent: titel }), ...knoepfe);
  }

  function oeffne(s) {
    const b = stationen.bedienung(s.id);
    if (!b) return;
    offen = s.id;
    auffrischen = [];
    kasten.replaceChildren(knoten("header", {}, knoten("b", { textContent: s.name }), knoten("button", { type: "button", textContent: L("Schliessen", "Close"), onclick: zu })), ...b.liste.map(f => zeile(b, f)));
    kasten.hidden = false;
    male();
  }

  rufer.onclick = () => nah && oeffne(nah);

  return {
    oeffne,
    takt(sichtbar, hier) {
      if (offen && (!sichtbar || !stationen.darfBedienen(offen))) zu();
      if (offen) male();
      nah = sichtbar && hier && !offen ? stationen.hier().find(s => stationen.darfBedienen(s.id) && Math.hypot(s.x - hier.x, s.y - hier.y, s.z - hier.z) < REICHT) : null;
      rufer.hidden = !nah;
    }
  };
}
