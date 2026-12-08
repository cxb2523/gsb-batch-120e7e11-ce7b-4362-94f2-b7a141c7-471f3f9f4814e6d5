import { Konto } from "./accounts.js";
import { ladeWeltDaten } from "./weltdaten.js";

const FERN = "https://junkwing.kroxenstudios.workers.dev";
const daheim = typeof location !== "undefined" && ["localhost", "127.0.0.1"].includes(location.hostname);
const BASIS = daheim ? "http://localhost:8798" : FERN;
let stand = null;

const frist = (versprechen, ms) => Promise.race([versprechen, new Promise(los => setTimeout(() => los(null), ms))]);

export async function holeGelaende() {
  return (await frist(ladeWeltDaten(BASIS + "/welt.json"), 4000)) || ladeWeltDaten("welt.json");
}

async function ruf(pfad, methode = "GET", inhalt) {
  let ausweis = null;
  try { ausweis = localStorage.getItem("krox-token"); } catch {}
  const antwort = await fetch(BASIS + pfad, {
    method: methode,
    signal: AbortSignal.timeout(pfad === "/karte" && methode === "GET" ? 3200 : 15000),
    headers: { ...(inhalt ? { "content-type": "application/json" } : {}), ...(ausweis && (pfad !== "/karte" || methode !== "GET") ? { authorization: "Bearer " + ausweis } : {}) },
    body: inhalt ? JSON.stringify(inhalt) : undefined
  });
  const daten = await antwort.json().catch(() => ({}));
  if (!antwort.ok) throw Object.assign(new Error(daten.error || String(antwort.status)), { daten });
  return daten;
}

export async function holeKarte() {
  try {
    const d = await ruf("/karte");
    stand = d.stand;
    if (d.welt) return d;
  } catch {}
  return Konto.anfrage("GET", "/world").catch(() => null);
}

const KLARTEXT = {
  veraltet: ["Jemand anderes hat inzwischen gespeichert. Bitte neu laden.", "Someone else saved in the meantime. Please reload."],
  verboten: ["Dieses Konto darf die Karte nicht ändern.", "This account may not change the map."],
  welt_ungueltig: ["Die Karte ist ungültig.", "The map is invalid."],
  zu_gross: ["Die Karte ist zu groß geworden.", "The map has grown too large."],
  version_fehlt: ["Diese Version gibt es nicht mehr.", "That version no longer exists."],
  zu_viele_fest: ["Mehr als 10 Versionen lassen sich nicht festhalten.", "No more than 10 versions can be pinned."]
};
const verstaendlich = fehler => Object.assign(new Error(KLARTEXT[fehler.message] ? (window.WG ? WG.L(...KLARTEXT[fehler.message]) : KLARTEXT[fehler.message][0]) : "junkwing-worker: " + fehler.message), { daten: fehler.daten });
const klar = versprechen => versprechen.catch(e => { throw verstaendlich(e); });

export async function sichereKarte(welt, erzwingen) {
  if (stand === null) throw new Error(window.WG ? WG.L("Der Karten-Server war beim Laden nicht erreichbar. Bitte neu laden.", "The map server was unreachable while loading. Please reload.") : "Karten-Server nicht erreichbar");
  const d = await klar(ruf("/karte", "PUT", { data: welt, stand, erzwingen }));
  stand = d.stand;
  return d;
}

export const kartenStaende = {
  versionen: () => klar(ruf("/karte/versionen")),
  version: nr => klar(ruf("/karte/version?nr=" + Number(nr))),
  halte: (nr, fest, notiz) => klar(ruf("/karte/fest", "POST", { nr, fest, notiz })),
  async zurueck(ziel) {
    const { spitze } = await this.versionen();
    stand = (await klar(ruf("/karte/zurueck", "POST", { stand: spitze, ziel }))).stand;
  }
};
