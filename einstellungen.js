const L = (de, en) => (window.WG ? WG.L(de, en) : de);

const teil = (marke, inhalt = "", klasse = "") => {
  const k = Object.assign(document.createElement(marke), { className: klasse });
  k.append(...[inhalt].flat());
  return k;
};

export function erzeugeEinstellungen({ ton, pvp, verbrauch, hilfe, konto, sprache, beimSchliessen }) {
  const seite = teil("section", "", "einstSeite");
  seite.id = "einstellungen";
  seite.setAttribute("role", "dialog");
  seite.setAttribute("aria-modal", "true");
  seite.setAttribute("aria-label", L("Einstellungen", "Settings"));
  const spalte = teil("div", "", "einstSpalte");
  seite.append(spalte);

  const knopf = (text, tun, an = false) => {
    const k = teil("button", text, an ? "an" : "");
    k.type = "button";
    k.onclick = () => { tun(); male(); };
    return k;
  };
  const zeile = (titel, erklaerung, ...wahl) => teil("div", [teil("div", [teil("b", titel), teil("small", erklaerung)]), teil("div", wahl, "einstWahl")], "einstZeile");
  const gruppe = (titel, ...zeilen) => teil("div", [teil("h3", titel), ...zeilen], "einstGruppe");
  const schalter = (an, tun) => [knopf(L("An", "On"), () => an || tun(), an), knopf(L("Aus", "Off"), () => an && tun(), !an)];

  function male() {
    const zurueck = knopf("← " + L("Zurück", "Back"), () => {});
    zurueck.onclick = schliesse;
    const verweis = teil("a", L("Ausführliche Anleitung", "Full manual"));
    verweis.href = L("hilfe.html", "help.html");
    spalte.replaceChildren(
      teil("header", [zurueck, teil("h2", L("Einstellungen", "Settings"))]),
      gruppe(L("Ton", "Sound"),
        zeile(L("Lautstärke", "Volume"), L("Motoren, Knälle, Wind und Wasser.", "Engines, blasts, wind and water."),
          ...[[1, L("An", "On")], [0.45, L("Leise", "Quiet")], [0, L("Aus", "Off")]].map(([wert, name]) => knopf(name, () => ton.setze(wert), ton.stufe() === wert)))),
      gruppe(L("Spiel", "Game"),
        zeile("PvP", L("Im Test-Modus: dein Fahrzeug nimmt Schaden und kann andere treffen, die PvP auch an haben. Keine Leben: ein direkter Treffer auf Sitz oder Figur und es ist vorbei.", "In test mode: your vehicle takes damage and can hit others who have PvP on too. No lives: one direct hit on seat or character ends it."), ...schalter(pvp.an(), pvp.schalte)),
        zeile(L("Treibstoffverbrauch", "Fuel use"), L("Aus: der Tank bleibt voll.", "Off: the tank stays full."), ...schalter(verbrauch.an(), verbrauch.schalte))),
      gruppe(L("Spielhilfe", "Help"),
        zeile(L("Kurz erklärt", "Quick guide"), L("Passend zu deinem Gerät und dem, was du gebaut hast.", "Matched to your device and what you built."), knopf(L("Öffnen", "Open"), hilfe), verweis)),
      gruppe(L("Allgemein", "General"),
        zeile(L("Sprache", "Language"), "Deutsch / English", knopf("Deutsch", () => sprache("de"), !window.WG || WG.lang !== "en"), knopf("English", () => sprache("en"), window.WG?.lang === "en")),
        zeile(L("Konto", "Account"), L("Anmelden, Passwort, gespeicherte Fahrzeuge.", "Sign in, password, saved vehicles."), knopf(L("Konto öffnen", "Open account"), konto))));
  }

  function oeffne() {
    male();
    document.body.append(seite);
    seite.classList.add("an");
    spalte.querySelector("button")?.focus();
  }
  function schliesse() {
    if (!seite.isConnected) return;
    seite.classList.remove("an");
    seite.remove();
    beimSchliessen?.();
  }
  addEventListener("keydown", e => { if (e.key === "Escape" && seite.isConnected && !document.querySelector("#hilfeSeite:not([hidden]), dialog[open]")) schliesse(); });

  return { oeffne, schliesse, offen: () => seite.isConnected };
}
