// node tests/searchText.test.mjs  – the same cases are checked against SQL search_fold() (see CASES export).
import { foldSearch, matchesSearch, ilikeVariants } from "../src/shared/searchText.mjs";

export const CASES = [
  ["Scarlet & Violet", "scarlet and violet"],
  ["Scarlet and Violet", "scarlet and violet"],
  ["Sword&Shield", "sword and shield"],
  ["  Sun   &   Moon ", "sun and moon"],
  ["Black & White", "black and white"],
  ["Diamond & Pearl", "diamond and pearl"],
  ["Team Rocket's Dugtrio", "team rockets dugtrio"],
  ["Team Rocket’s Dugtrio", "team rockets dugtrio"],
  ["Pokémon Café", "pokemon cafe"],
  ["Sandshrew", "sandshrew"],
  ["Candice & Andrew", "candice and andrew"],
  ["Mew-EX (XY-Promo)", "mew ex xy promo"],
  ["Pikachu & Zekrom-GX", "pikachu and zekrom gx"],
  ["リザードンex", "リザードンex"],
  ["Größe", "grosse"],
  ["Ho-Oh", "ho oh"],
  [null, ""],
];

let fail = 0;
const eq = (a, b, m) => { if (a !== b) { fail++; console.log("FAIL", m, JSON.stringify(a), "≠", JSON.stringify(b)); } };
for (const [i, o] of CASES) eq(foldSearch(i), o, `fold(${i})`);
eq(matchesSearch("Scarlet & Violet", "scarlet and violet"), true, "& ⇄ and");
eq(matchesSearch("Scarlet and Violet", "Scarlet & Violet"), true, "and ⇄ &");
eq(matchesSearch("Sword & Shield—Brilliant Stars", "sword and shi"), true, "partial");
eq(matchesSearch("Sandshrew", "s&shrew"), false, "no change inside words");
eq(matchesSearch("Sandshrew", "sandshrew"), true, "plain");
eq(matchesSearch(["x", "Team Rocket's"], "team rockets"), true, "apostrophe");
eq(matchesSearch("anything", "   "), true, "empty query");
eq(ilikeVariants("Sun and Moon").includes("Sun & Moon"), true, "variant and→&");
eq(ilikeVariants("Sun&Moon").includes("Sun and Moon"), true, "variant &→and");
eq(ilikeVariants("rocket's").includes("rocket_s"), true, "variant apostrophe");
eq(ilikeVariants("a,(b)%").every((v) => !/[,()%]/.test(v)), true, "no PostgREST breakers");
console.log(fail ? `${fail} failed` : `all ${CASES.length + 11} passed`);
if (fail) process.exit(1);
