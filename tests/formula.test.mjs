// Formula calculator used by the Excel import (src/lib/formula.ts). Run: node tests/formula.test.mjs
import { calculate } from "../src/lib/formula.ts";
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error("FAIL", m); } };
function run(cells, formulas, extra = []) {
  const rows = [cells.map((r) => [...r])];
  const fm = new Map(Object.entries(formulas));
  const book = { names: ["S", ...extra.map((e) => e.name)], rows: [rows[0], ...extra.map((e) => e.rows)], formulas: [fm, ...extra.map(() => new Map())] };
  const res = calculate(book);
  return { rows: book.rows[0], res };
}
// VK = ROUNDUP(P+(P*15%),0): 10 → 12 (11.5 up), 1.1*10 float noise must not round 11 to 12
let t = run([[10, null], [10, null]], { "0,1": "ROUNDUP(A1+(A1*15%),0)", "1,1": "ROUNDUP(1.1*A2,0)" });
ok(t.rows[0][1] === 12, "roundup 11.5"); ok(t.rows[1][1] === 11, "roundup float noise");
// Bestand with SUMIF over another sheet
t = run([["SKU1", 2, null]], { "0,2": 'IF($A1="","",N(B1)+SUMIF(E!$A$1:$A$3,$A1,E!$B$1:$B$3))' }, [{ name: "E", rows: [["SKU1", 3], ["x", 9], ["sku1", 1]] }]);
ok(t.rows[0][2] === 6, "sumif case-insensitive " + t.rows[0][2]);
// SKU text building
t = run([["PR-XY", "149/146", "Xerneas EX", 3, null]], { "0,4": 'A1&"-"&IFERROR(LEFT(B1,FIND("/",B1)-1),B1)&"-"&TRIM(C1)&"-"&CHAR(65+INT(INT((D1-1)/99999)/26))&CHAR(65+MOD(INT((D1-1)/99999),26))&TEXT(MOD(D1-1,99999)+1,"00000")' });
ok(t.rows[0][4] === "PR-XY-149-Xerneas EX-AA00003", "sku " + t.rows[0][4]);
// empty result → null; empty criteria cell counts as 0, not blanks
t = run([[null, null, null]], { "0,1": 'IF(A1="","","x")', "0,2": "COUNTIF(A1:A5,A1)" });
ok(t.rows[0][1] === null, "empty text → null"); ok(t.rows[0][2] === 0, "countif empty criteria");
// array trick INDEX((range=x)*(range<>""),0) + MATCH
t = run([["a", "b", "c", null]], { "0,3": 'INDEX(A1:C1,MATCH(1,INDEX((A1:C1="b")*(A1:C1<>""),0),0))' });
ok(t.rows[0][3] === "b", "array match " + t.rows[0][3]);
// SEARCH with an array of needles inside ISNUMBER
t = run([["Mega", "Alt", null], ["Alt Art Rare", null, null]], { "0,2": 'INDEX(A1:B1,MATCH(TRUE,INDEX(ISNUMBER(SEARCH(A1:B1,A2)),0),0))' });
ok(t.rows[0][2] === "Alt", "search array " + t.rows[0][2]);
// unknown function is counted, never guessed
t = run([[null]], { "0,0": "XLOOKUP(1,2,3)" });
ok(t.res.unsupported === 1 && t.rows[0][0] === null, "unsupported counted");
console.log(fail ? `${fail} FAILED` : "formula: all tests passed");
process.exit(fail ? 1 : 0);
