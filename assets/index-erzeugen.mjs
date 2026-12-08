import fs from "node:fs";
import path from "node:path";

const ordner = import.meta.dirname;
const namen = fs.readdirSync(ordner).filter(f => /^[a-z0-9_-]{1,32}\.js$/.test(f) && f !== "satz.js").map(f => f.slice(0, -3)).sort();
fs.writeFileSync(path.join(ordner, "index.json"), JSON.stringify(namen) + "\n");
console.log(namen.length + " assets im index");
