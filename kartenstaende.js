const L = (de, en) => (window.WG ? WG.L(de, en) : de);

const wann = ms => new Date(ms).toLocaleString(window.WG ? WG.L("de-CH", "en-GB") : "de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function inDatei(name, welt) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([JSON.stringify(welt)], { type: "application/json" })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function erzeugeStandTafel({ el, dienst, pruefe, melde, offeneAenderung, einspielen, fertig }) {
  let bild = null, durchlauf = 0;

  const versuche = async tun => {
    try { return await tun(); }
    catch (e) { melde(e?.message || String(e), true); return null; }
  };
  const darfWeg = frage => confirm(frage + (offeneAenderung() ? "\n" + L("Deine ungespeicherten Änderungen gehen dabei verloren.", "Your unsaved changes will be lost.") : ""));

  async function sichern(nr) {
    const d = await versuche(() => dienst.version(nr));
    if (d) inDatei(`junkwing-karte-${nr}.json`, d.welt);
  }

  async function zurueck(nr, neu) {
    if (!darfWeg(L(`Version ${nr} für alle wiederherstellen?`, `Restore version ${nr} for everyone?`))) return;
    if (await versuche(async () => (await dienst.zurueck(nr), true))) fertig();
    else neu();
  }

  async function halten(v, neu) {
    const name = v.fest ? v.notiz : prompt(L("Name für diese Version (bleibt dauerhaft):", "Name for this version (kept permanently):"), v.notiz || "");
    if (name === null) return;
    await versuche(() => dienst.halte(v.stand, !v.fest, name || ""));
    bild = null;
    neu();
  }

  function waehleDatei() {
    const feld = el("input", { type: "file", accept: ".json,application/json" });
    feld.onchange = async () => {
      const datei = feld.files[0];
      if (!datei) return;
      const welt = datei.size < 6e6 ? pruefe(await datei.text()) : null;
      if (!welt) return melde(L("Die Datei ist keine gültige Karte.", "The file is not a valid map."), true);
      if (darfWeg(L(`Karte aus ${datei.name} für alle speichern?`, `Save the map from ${datei.name} for everyone?`))) einspielen(welt);
    };
    feld.click();
  }

  function zeile(v, spitze, neu) {
    const z = v.zahlen || {};
    const kopf = `${v.fest ? L("fest · ", "pinned · ") : ""}#${v.stand} · ${wann(v.zeit)} · ${v.wer || "?"}`;
    const mehr = [v.notiz, v.aus && L(`aus #${v.aus}`, `from #${v.aus}`), v.gemischt && L("zusammengeführt", "merged")].filter(Boolean).join(" · ");
    return el("div", { style: "display:grid;gap:3px;padding:6px 0;border-top:1px solid #fff2" },
      el("b", {}, kopf + (v.stand === spitze ? L("  (aktuell)", "  (current)") : "")),
      el("div", { class: "hilfe" }, `${z.plaetze ?? 0} ${L("Plätze", "plots")}, ${z.assets ?? 0} Assets, ${z.gewaesser ?? 0} ${L("Gewässer", "waters")}, ${z.gelaende ?? 0} ${L("Zellen", "cells")}, ${z.gegenstaende ?? 0} Items`),
      ...(mehr ? [el("div", { class: "hilfe" }, mehr)] : []),
      el("div", { style: "display:flex;gap:4px;flex-wrap:wrap" },
        el("button", { type: "button", disabled: v.stand === spitze, onclick: () => zurueck(v.stand, neu) }, L("Zurückholen", "Restore")),
        el("button", { type: "button", onclick: () => halten(v, neu) }, v.fest ? L("Lösen", "Unpin") : L("Festhalten", "Pin")),
        el("button", { type: "button", onclick: () => sichern(v.stand) }, L("Als Datei", "Download"))));
  }

  return {
    verlasse() { bild = null; durchlauf++; },
    tafel(rechts, neu) {
      rechts.append(el("h3", {}, L("Versionen und Sicherung", "Versions and backup")),
        el("button", { type: "button", onclick: waehleDatei }, L("Karte aus Datei einspielen", "Load map from file")));
      if (!bild) {
        const meins = ++durchlauf;
        rechts.append(el("div", { class: "hilfe" }, L("Lade …", "Loading …")));
        versuche(() => dienst.versionen()).then(d => {
          if (meins !== durchlauf) return;
          bild = d || { versionen: [], spitze: 0 };
          neu();
        });
        return;
      }
      if (!bild.versionen.length) rechts.append(el("div", { class: "hilfe" }, L("Auf dem Server ist noch nichts gespeichert.", "Nothing saved on the server yet.")));
      rechts.append(...bild.versionen.map(v => zeile(v, bild.spitze, neu)));
    }
  };
}
