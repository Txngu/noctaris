// One tile per card on the Single cards page (src/data/cardGroups.ts).
import assert from "node:assert/strict";
import { groupCopies, langRegion } from "../src/data/cardGroups.ts";
let n = 0; const t = (_, f) => { f(); n++; };
const P = (id, o) => ({ id, kind: "single", game: "pokemon", card_id: 1, stock: 1, status: "active", price_cents: 100, card_language: "EN", ...o });
t("copies of one card → one group, cheapest shown", () => {
  const g = groupCopies([P("a", { price_cents: 62100 }), P("b", { price_cents: 46000, card_language: "FR" }), P("c", { card_id: 2 })]);
  assert.equal(g.length, 2); assert.equal(g[0].p.id, "b"); assert.equal(g[0].copies, 2); assert.deepEqual(g[0].langs, ["EN", "FR"]);
});
t("sold-out copy is not the shown one", () => assert.equal(groupCopies([P("a", { price_cents: 10, stock: 0 }), P("b", { price_cents: 50 })])[0].p.id, "b"));
t("units added", () => assert.equal(groupCopies([P("a", { stock: 2 }), P("b", { stock: 3 })])[0].units, 5));
t("graded stay single", () => assert.equal(groupCopies([P("a", { kind: "graded" }), P("b", { kind: "graded" })]).length, 2));
t("no card link: same set + number + name", () => assert.equal(groupCopies([P("a", { card_id: null, set_code: "OP14", card_number: "112", name_en: "Boa" }), P("b", { card_id: null, set_code: "OP14", card_number: "112", name_en: "Boa" })]).length, 1));
t("order of first copy", () => assert.deepEqual(groupCopies([P("x", { card_id: 9 }), P("a"), P("y", { card_id: 9 })]).map((g) => g.p.card_id), [9, 1]));
t("regions", () => assert.deepEqual([langRegion("DE"), langRegion("JP"), langRegion("ko"), langRegion(null)], ["eu", "asia", "asia", null]));
console.log(`cardGroups: ${n} tests passed`);
