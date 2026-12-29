// Bulk product photos: file-name reading and matching (src/pages/admin/tools/photoMatch.ts).
import assert from "node:assert/strict";
// Node 22.18+ runs the TypeScript file directly (type stripping).
import * as M from "../src/pages/admin/tools/photoMatch.ts";
let n = 0; const t = (name, fn) => { fn(); n++; };

const p = M.parsePhotoName;
t("single", () => { const x = p("Mew ex - 30th Celebration - 129-103 - Japanese - Back 02.webp"); assert.deepEqual([x.name, x.set, x.number, x.lang, x.side, x.n], ["Mew ex", "30th Celebration", "129/103", "JP", "back", 2]); });
t("graded", () => { const x = p("Mew VMAX - VMAX Climax - 280-184 - Japanese - PSA 10 - Front.webp"); assert.equal(x.grader + x.grade, "PSA10"); });
t("collect aura", () => assert.equal(p("Mega Lucario ex - MEGA Dream ex - 228-193 - Japanese - CollectAura 9.5 - Front.webp").grade, "9.5"));
t("one piece keeps dash", () => { const x = p("One Piece - Boa Hancock - The Azure Sea's Seven - OP14-112 - English - Special Card - Back.webp"); assert.deepEqual([x.game, x.number], ["onepiece", "OP14-112"]); });
t("riftbound", () => assert.equal(p("Riftbound - Karma, Channeler - Spiritforged - SFD-237-221 - English - Front.webp").number, "SFD-237/221"));
t("gallery", () => assert.equal(p("Raikou V - Crown Zenith - GG41-GG70 - English - Back.webp").number, "GG41/GG70"));
t("sealed", () => { const x = p("Golduck 3-Pack Blister - Mega Evolution - French - View 03.webp"); assert.deepEqual([x.number, x.lang, x.side, x.n], [null, "FR", "view", 3]); });
t("extra view last", () => assert.equal(p("Charizard ex Super-Premium Collection - Scarlet & Violet Era - French - Charmander Side.webp").n, 50));
t("chinese", () => assert.equal(p("Arven - Gem Pack Vol. 3 - 1904-04 - Simplified Chinese - Front.webp").lang, "ZH"));
t("unreadable", () => assert.equal(p("DSC09568.webp"), null));

const P = (o) => ({ id: o.id, sku: null, slug: o.id, kind: "single", game: "pokemon", name_en: null, name_de: null, name_fr: null, set_name: null, card_number: null, card_language: null, grader: null, grade: null, images: [], ...o });
const prods = [
  P({ id: "a", name_en: "Mew ex", set_name: "30th Celebration", card_number: "129/103", card_language: "JP" }),
  P({ id: "b", name_en: "Mew ex", set_name: "Pokemon Card 151", card_number: "129/103", card_language: "EN" }),
  P({ id: "s1", name_en: "Swellow", card_number: "72/108", card_language: "FR", images: ["x"] }),
  P({ id: "s2", name_en: "Swellow", card_number: "72/108", card_language: "FR" }),
  P({ id: "g", kind: "graded", name_de: "Mew Vmax · PSA 10", card_language: "JP", grader: "PSA", grade: "10" }),
  P({ id: "e1", kind: "collection", name_de: "First Partner Series 1", product_language: "FR" }),
  P({ id: "e2", kind: "collection", name_de: "First Partner Series 2", product_language: "FR" }),
];
const m = (f) => M.matchPhoto(p(f), prods);
t("single by number + lang", () => assert.equal(m("Mew ex - 30th Celebration - 129-103 - Japanese - Front.webp").product.id, "a"));
t("two copies → choose, suggest the one without photos", () => { const r = m("Swellow - Roaring Skies - 72-108 - French - Front.webp"); assert.deepEqual([r.status, r.product.id], ["choose", "s2"]); });
t("graded by name + grade", () => assert.equal(m("Mew VMAX - VMAX Climax - 280-184 - Japanese - PSA 10 - Front.webp").product.id, "g"));
t("graded wrong grade", () => assert.equal(m("Mew VMAX - VMAX Climax - 280-184 - Japanese - PSA 9 - Front.webp").status, "none"));
t("sealed series number counts", () => assert.equal(m("First Partner Illustration Collection Series 2 - Mega Evolution Era - French - View 01.webp").product.id, "e2"));
t("not in shop", () => assert.equal(m("Kyogre - Mega Evolution Black Star Promos - MEP117 - English - Front.webp").status, "none"));

t("group keeps biggest copy, orders photos", () => {
  const f = (path, size) => ({ name: path.split("/").pop(), path, size });
  const r = M.groupPhotos([f("Website/Mew ex - X - 1-2 - English - Back.webp", 5), f("High Quality/Mew ex - X - 1-2 - English - Back.webp", 9), f("High Quality/Mew ex - X - 1-2 - English - Front.webp", 9), f("x/DSC1.webp", 1)]);
  assert.equal(r.groups.length, 1); assert.deepEqual(r.groups[0].files.map((x) => x.side), ["front", "back"]);
  assert.equal(r.pick.get("Mew ex - X - 1-2 - English - Back.webp").path.startsWith("High"), true); assert.deepEqual(r.unreadable, ["DSC1.webp"]);
});
t("addPhotos marks sides, keeps existing", () => {
  const sideOf = (u) => (u.endsWith("#side=f") ? "f" : u.endsWith("#side=b") ? "b" : null);
  const setSide = (l, i, s) => l.map((u, k) => (k === i ? u.split("#")[0] + "#side=" + s : u));
  assert.deepEqual(M.addPhotos(["old"], [{ url: "F", side: "front" }, { url: "B", side: "back" }], true, setSide, sideOf), ["old", "F#side=f", "B#side=b"]);
  assert.deepEqual(M.addPhotos(["old#side=f"], [{ url: "F", side: "front" }], true, setSide, sideOf), ["old#side=f", "F"]);
  assert.deepEqual(M.addPhotos([], [{ url: "V", side: "view" }], false, setSide, sideOf), ["V"]);
});
console.log(`photoMatch: ${n} tests passed`);
