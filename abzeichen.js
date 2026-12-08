const L = (de, en) => (window.WG ? WG.L(de, en) : de);

const SERIE = { bronze: [10, "Bronze", "Bronze", "#d39263"], silber: [25, "Silber", "Silver", "#cfd6e0"], gold: [50, "Gold", "Gold", "#f0c64a"], diamant: [100, "Diamant", "Diamond", "#7fe3f5"], platin: [200, "Platin", "Platinum", "#e9e4ff"] };

const SORTEN = {
  offiziell: () => ["#5aa9ff", L("Offiziell ✓", "Official ✓"), L("Von der Moderation bestätigtes Konto", "Account confirmed by moderation")],
  beliebt: () => ["#ff9a4d", L("Viel geladen", "Popular build"), L("Ein Fahrzeug wurde mehr als 15 Mal heruntergeladen", "One vehicle was downloaded more than 15 times")],
  werber: () => ["#62e6b2", L("Einlader", "Recruiter"), L("Jemand hat mit dem eigenen Code ein Konto erstellt", "Someone created an account with this player's code")],
  rai: () => ["#c58cff", "RAI", L("Im Entwicklerprogramm, hat mindestens eine Meldung geschrieben", "In the developer program, wrote at least one report")],
  serie: stufe => {
    const [tage, de, en, farbe] = SERIE[stufe] || SERIE.bronze;
    return [farbe, `${L("Serie", "Streak")} ${L(de, en)}`, L(`${tage}${stufe === "platin" ? "+" : ""} Tage in Folge angemeldet`, `Signed in ${tage}${stufe === "platin" ? "+" : ""} days in a row`)];
  }
};

export function abzeichenLeiste(liste) {
  const reihe = document.createElement("div");
  reihe.className = "abzeichenReihe";
  reihe.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:8px 0";
  for (const marke of Array.isArray(liste) ? liste : []) {
    const sorte = Object.hasOwn(SORTEN, marke?.id) ? SORTEN[marke.id] : null;
    if (!sorte) continue;
    const [farbe, text, warum] = sorte(marke.stufe);
    const s = document.createElement("span");
    s.textContent = text;
    s.title = warum;
    s.tabIndex = 0;
    s.style.cssText = `border:1px solid ${farbe};color:${farbe};background:rgba(12,16,24,.72);border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;letter-spacing:.02em`;
    reihe.append(s);
  }
  reihe.hidden = !reihe.childElementCount;
  return reihe;
}
