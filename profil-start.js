import { zeigeProfil } from "./profil.js";
import { Konto } from "./accounts.js";
document.getElementById("langBtn").onclick = () => WG.set(WG.lang === "en" ? "de" : "en");
const name = (new URLSearchParams(location.search).get("u") || "").trim();
const app = document.getElementById("app");
if (name) {
  document.title = `${name} – Junkwing`;
  zeigeProfil(app, name, {});
} else {
  app.textContent = WG.L("Kein Benutzer angegeben.", "No user given.");
}
