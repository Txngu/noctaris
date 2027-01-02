// Sell & Trade money rule – must equal SQL trade_payout() (shop46.sql; same cases as tested there).
import assert from "node:assert/strict";
import { tradePayout as p, tradeTotals, parsePrice } from "../src/shared/tradeMath.mjs";
let n = 0; const t = (_, f) => { f(); n++; };
t("spec example", () => {
  const tot = tradeTotals([{ qty: 1, price_cents: 10000 }, { qty: 2, price_cents: 2500 }, { qty: 1, price_cents: 5000 }], 65, 80);
  assert.deepEqual([tot.items, tot.cards, tot.market, tot.cash, tot.credit, tot.diff], [3, 4, 20000, 13000, 16000, 3000]);
});
t("same as SQL", () => { assert.equal(p(333, 65), 216); assert.equal(p(1, 50), 1); assert.equal(p(3, 33.33), 1); assert.equal(p(14000, 80), 11200); assert.equal(p(13000, 80), 10400); });
t("half up", () => { assert.equal(p(5, 50), 3); assert.equal(p(15, 50), 8); assert.equal(p(1, 49), 0); });
t("big numbers exact", () => assert.equal(p(999999999, 99.99), 999899999));
t("no percent", () => { assert.equal(p(100, null), null); assert.equal(tradeTotals([{ qty: 1, price_cents: 100 }], null, 80).cash, null); });
t("missing prices", () => { const x = tradeTotals([{ qty: 2, price_cents: null }, { qty: 1, price_cents: 100 }], 50, 50); assert.equal(x.missing, 1); assert.equal(x.market, 100); assert.equal(x.cards, 3); });
t("parse", () => {
  assert.equal(parsePrice("12,50"), 1250); assert.equal(parsePrice("12.5"), 1250); assert.equal(parsePrice("€ 1.234,50"), 123450);
  assert.equal(parsePrice("1,234.50"), 123450); assert.equal(parsePrice("7"), 700); assert.equal(parsePrice("0,05"), 5); assert.equal(parsePrice("1.000"), 100000);
  assert.equal(parsePrice("-3"), null); assert.equal(parsePrice("abc"), null); assert.equal(parsePrice(""), null); assert.equal(parsePrice("200000"), null);
});
console.log(`tradeMath: ${n} tests passed`);
