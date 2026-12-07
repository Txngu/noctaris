// Runs before every build (npm "prebuild"). If a theme file is broken the build stops,
// so GitHub Pages keeps the last working site and palette online.
import { readFileSync } from "node:fs";

const dir = new URL("../public/themes/", import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
const schema = read("schema.json");
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const ID = /^[a-z0-9-]{1,40}$/;

function check(t) {
  const e = [];
  if (!t || typeof t !== "object") return ["not a JSON object"];
  if (typeof t.id !== "string" || !ID.test(t.id)) e.push('"id" missing or not lower-case-with-dashes');
  if (typeof t.name !== "string" || !t.name.trim()) e.push('"name" missing');
  for (const k of schema.base) if (!HEX.test(t.base?.[k] ?? "")) e.push(`base.${k} is not a HEX colour`);
  for (const mode of ["light", "dark"]) {
    const m = t[mode];
    if (!m || typeof m !== "object") { e.push(`"${mode}" missing`); continue; }
    for (const k of schema.tokens) if (!HEX.test(m[k] ?? "")) e.push(`${mode}.${k} ${m[k] == null ? "missing" : `"${m[k]}" is not a HEX colour`}`);
    for (const k of Object.keys(m)) if (!schema.tokens.includes(k)) e.push(`${mode}.${k} unknown token`);
  }
  for (const [k, v] of Object.entries(t.palette ?? {})) if (!ID.test(k) || !HEX.test(v)) e.push(`palette.${k} "${v}" is not a HEX colour`);
  if (t.foil != null && (!Array.isArray(t.foil) || t.foil.length < 2 || t.foil.length > 6 || t.foil.some((c) => !HEX.test(c)))) e.push('"foil" must be 2–6 HEX colours');
  return e;
}

let bad = 0;
const files = ["active-theme.json", ...read("index.json").themes.map((x) => x.file)];
for (const f of files) {
  let errs;
  try { errs = check(read(f)); } catch (err) { errs = [`cannot read: ${err.message}`]; }
  if (errs.length) { bad++; console.error(`✗ themes/${f}\n  - ${errs.join("\n  - ")}`); }
  else console.log(`✓ themes/${f}`);
}
if (bad) {
  console.error("\nTheme check failed – nothing was deployed, the site keeps its current theme.");
  process.exit(1);
}
