// node tests/cartMerge.test.mjs – the rule that keeps removed cart items removed (bug 19 Dec 2026).
import { applyDiff } from "../src/shared/cartMerge.mjs";

let fail = 0;
const L = (o) => Object.entries(o).map(([productId, qty]) => ({ productId, qty }));
const asObj = (lines) => Object.fromEntries(lines.map((l) => [l.productId, l.qty]));
const eq = (got, want, name) => {
  const g = JSON.stringify(Object.entries(asObj(got)).sort()), w = JSON.stringify(Object.entries(want).sort());
  if (g !== w) { fail++; console.log("FAIL", name, g, "≠", w); }
};

// cart · removed here while the account still had it · stays removed
eq(applyDiff(L({ mew: 1, pika: 2 }), L({ mew: 1, pika: 2 }), L({ pika: 2 })), { pika: 2 }, "removal kept");
// cart · removed here, meanwhile added on the phone · removal kept AND phone item kept
eq(applyDiff(L({ mew: 1, zekrom: 1 }), L({ mew: 1 }), L({})), { zekrom: 1 }, "removal + other device");
// cart · quantity changed here · new quantity wins
eq(applyDiff(L({ box: 1 }), L({ box: 1 }), L({ box: 3 })), { box: 3 }, "quantity change");
// cart · nothing changed here · account copy untouched (an old browser copy can't bring items back)
eq(applyDiff(L({ a: 1 }), L({ a: 1, old: 1 }), L({ a: 1, old: 1 })), { a: 1 }, "no local change = account wins");
// cart · item bought on another device (gone in account), this browser unchanged · stays gone
eq(applyDiff(L({}), L({ bought: 1 }), L({ bought: 1 })), {}, "bought elsewhere stays gone");
// cart · added here · added to account
eq(applyDiff(L({ a: 1 }), L({ a: 1 }), L({ a: 1, b: 1 })), { a: 1, b: 1 }, "addition kept");
console.log(fail ? `${fail} failed` : "all 6 passed");
if (fail) process.exit(1);
