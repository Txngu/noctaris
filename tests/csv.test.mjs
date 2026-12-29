// node tests/csv.test.mjs – admin CSV exports never contain live formulas (audit S-6).
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/lib/csv.ts", import.meta.url), "utf8").replace(/: unknown|: string/g, "").replace(/^export /m, "");
const csvCell = new Function(`${src}; return csvCell;`)();
let f = 0; const ok = (c, m) => { if (!c) { f++; console.log("FAIL", m); } };
ok(csvCell("=HYPERLINK(\"x\")") === `"'=HYPERLINK(""x"")"`, "formula neutralised + quoted");
ok(csvCell("+SUM(A1)").startsWith(`"'+`) && csvCell("@cmd").startsWith(`"'@`) && csvCell("-2+3").startsWith(`"'-`), "+ @ - neutralised");
ok(csvCell("-5") === "-5" && csvCell("12,50") === "12,50" && csvCell(7) === "7", "numbers stay numbers");
ok(csvCell("Pokémon; Mew") === `"Pokémon; Mew"` && csvCell("Glurak") === "Glurak" && csvCell(null) === "", "normal text");
console.log(f ? `${f} failed` : "csv: all 4 passed"); process.exit(f ? 1 : 0);
