// QR encoder (src/shared/qr.mjs). Decoding with a real reader was checked separately (OpenCV, 56 codes, versions 1–32).
import assert from "node:assert/strict";
import { encodeQR, qrSvg } from "../src/shared/qr.mjs";
let n = 0; const t = (_, f) => { f(); n++; };
const s = (k) => "a".repeat(k);
// Official byte-mode capacities (ISO 18004 table 7)
t("capacity v1", () => {
  for (const [e, cap] of [["L", 17], ["M", 14], ["Q", 11], ["H", 7]]) { assert.equal(encodeQR(s(cap), e).version, 1); assert.equal(encodeQR(s(cap + 1), e).version, 2); }
});
t("capacity v2/v10/v40", () => {
  assert.equal(encodeQR(s(32), "L").version, 2); assert.equal(encodeQR(s(33), "L").version, 3);
  assert.equal(encodeQR(s(213), "M").version, 10); assert.equal(encodeQR(s(214), "M").version, 11);
  assert.equal(encodeQR(s(2953), "L").version, 40); assert.throws(() => encodeQR(s(2954), "L"), /qr_too_long/);
  assert.equal(encodeQR(s(1273), "H").version, 40); assert.throws(() => encodeQR(s(1274), "H"), /qr_too_long/);
});
t("size and finder patterns", () => {
  const q = encodeQR("https://noctaris.lu/", "M");
  assert.equal(q.size, q.version * 4 + 17);
  for (const [x, y] of [[0, 0], [q.size - 7, 0], [0, q.size - 7]]) {
    assert.ok(q.modules[y][x] && q.modules[y + 6][x + 6] && !q.modules[y + 1][x + 1] && q.modules[y + 3][x + 3]);
  }
  assert.ok(q.modules[q.size - 8][8], "dark module");
});
t("format bits readable", () => {
  for (const e of ["L", "M", "Q", "H"]) for (let mask = 0; mask < 8; mask++) {
    const q = encodeQR("x", e, { mask });
    let b = 0; const get = (x, y) => (q.modules[y][x] ? 1 : 0);
    const seq = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    seq.forEach(([x, y], i) => { b |= get(x, y) << i; });
    const d = (b ^ 0x5412) >>> 10;
    assert.equal(d & 7, mask); assert.equal(d >>> 3, { L: 1, M: 0, Q: 3, H: 2 }[e]);
  }
});
t("utf-8 text", () => assert.ok(encodeQR("Pokémon – Lëtzebuerg ✓", "Q").version >= 1));
t("svg", () => { const x = qrSvg(encodeQR("hi")); assert.ok(x.startsWith("<svg") && x.includes('shape-rendering="crispEdges"') && !x.includes("script")); });
console.log(`qr: ${n} tests passed`);
