// Admin rich text: safe by construction (no HTML, only https / internal links).
import assert from "node:assert/strict";
import { parseRich, parseInline, safeHref } from "../src/lib/richText.ts";
let n = 0; const t = (_, f) => { f(); n++; };
t("blocks", () => {
  const b = parseRich("# Title\n\nHello **world**\nsecond line\n\n1. one\n2. two\n\n- a\n- b\n\n> careful");
  assert.deepEqual(b.map((x) => x.t), ["h", "p", "ol", "ul", "note"]);
  assert.equal(b[2].items.length, 2); assert.equal(b[3].items.length, 2);
});
t("no html", () => { const b = parseRich("<script>alert(1)</script>"); assert.equal(b[0].t, "p"); assert.equal(b[0].c[0].v, "<script>alert(1)</script>"); });
t("bad links dropped", () => {
  assert.equal(safeHref("javascript:alert(1)"), null); assert.equal(safeHref("data:text/html,x"), null); assert.equal(safeHref("http://x.com"), null);
  assert.equal(safeHref(" JAVASCRIPT:alert(1)"), null); assert.equal(safeHref("//evil.com"), null);
  const x = parseInline("[click](javascript:alert(1))"); assert.ok(x.every((y) => y.t === "text"));
});
t("good links", () => {
  assert.equal(safeHref("https://www.cardmarket.com/en"), "https://www.cardmarket.com/en");
  assert.equal(safeHref("/sell-trade"), "#/sell-trade"); assert.equal(safeHref("#/info/faq"), "#/info/faq");
  assert.equal(parseInline("see [Cardmarket](https://www.cardmarket.com)")[1].t, "a");
});
t("images https only", () => {
  assert.equal(parseRich("![x](https://a.b/c.png)")[0].t, "img"); assert.equal(parseRich("![x](http://a.b/c.png)").length, 0);
  assert.equal(parseRich("![x](/pic.png)").length, 0);
});
t("bold + italic", () => { const x = parseInline("**Price** and _cheapest_ offer"); assert.equal(x[0].t, "b"); assert.equal(x[2].t, "i"); });
t("snake_case is not italic", () => assert.equal(parseInline("file_name_here").length, 1));
console.log(`richText: ${n} tests passed`);
