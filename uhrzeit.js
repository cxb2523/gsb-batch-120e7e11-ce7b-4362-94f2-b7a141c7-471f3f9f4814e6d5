export const TAG_SEK = 1200;
const SONNENAUFGANG = 6;

const rest = x => ((x % 1) + 1) % 1;
const phase = ms => rest((ms / 1000 / TAG_SEK));

export function versatzFuer(stunde, jetzt = Date.now()) {
  return Math.round(rest(rest((stunde - SONNENAUFGANG) / 24) - phase(jetzt)) * TAG_SEK * 1000);
}

export function stundeBei(versatz, jetzt = Date.now()) {
  return (phase(jetzt + versatz) * 24 + SONNENAUFGANG) % 24;
}

export function liesUhrzeit(text) {
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(String(text ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  return h < 24 && min < 60 ? h + min / 60 : null;
}

export function uhrText(stunde) {
  const min = Math.round(stunde * 60) % 1440;
  return `${String(Math.floor(min / 60)).padStart(2, "0")}${String(min % 60).padStart(2, "0")}`;
}
