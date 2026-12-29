// One Piece card versions (owner, 29 Dec 2026): in the card database each number exists as the normal card and as
// parallel prints, told apart only by the end of the name: "Boa Hancock - OP14-112", "… (Alternate Art)", "… (SP)".
// The Excel says the version in "Rarität" or "Variante" ("Alternate Art", "Legend AA", "Manga Event", "SP", or just
// "SR" = the normal card). These rules turn both into the same word so the linker can pick the right print.
// No imports – tested in tests/printing.test.mjs.

export type Printing = "normal" | "alternate art" | "super alternate art" | "sp" | "manga" | "gold" | "reprint" | "foil"
  | "signature" | "overnumbered" | "metal" | "other"; // last three: Riftbound

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** Version of a database card from the bracket(s) at the end of its name. "(079)" is only a number, not a version. */
export function cardPrinting(name: string): Printing {
  // only " (…)" with a space counts: "Mr.3(Galdino)" and "Miss.Valentine(Mikita)" are part of the name
  const tags = [...name.matchAll(/\s\(([^)]*)\)/g)].map((m) => fold(m[1]).trim()).filter((t) => !/^[a-z]{0,4}\d{2,3}(-\d{3})?$/.test(t));
  if (!tags.length) return "normal";
  const t = tags.join(" ");
  if (/signature/.test(t)) return "signature";
  if (/overnumbered/.test(t)) return "overnumbered";
  if (/\bmetal\b/.test(t)) return "metal";
  if (/gold/.test(t)) return "gold";
  if (/manga/.test(t)) return "manga";
  if (/\bspr?\b|special/.test(t)) return "sp";
  if (/super.*alternate art/.test(t)) return "super alternate art";
  if (/alternate art|parallel|full art/.test(t)) return "alternate art"; // "Shiryu (Full Art)" is the parallel print
  if (/reprint/.test(t)) return "reprint";
  if (/foil/.test(t)) return "foil";
  return "other"; // event / pack prints ("Dash Pack", "Box Topper", "Judge Pack Vol. 5" …)
}

// Only an explicit word means the normal card. A plain rarity ("SR", "Secret Rare") or "Full Art" says nothing:
// the €334 Boa Hancock OP14-112 in the Excel is "SR" but is really the SP print.
const NORMAL = /^(normal|regular|standard|base|non-?parallel)( (print|art|version))?$/;

/** Version written in the product (Excel "Rarität" / "Variante"); null when it can't be told. */
export function productPrinting(...texts: (string | null | undefined)[]): Printing | null {
  const parts = texts.map((x) => fold(String(x ?? "")).trim()).filter(Boolean);
  if (!parts.length) return null;
  const t = parts.join(" ");
  if (/signature/.test(t)) return "signature";
  if (/overnumbered/.test(t)) return "overnumbered";
  if (/\bmetal\b/.test(t)) return "metal";
  if (/gold/.test(t)) return "gold";
  if (/manga/.test(t)) return "manga";
  if (/\bsp\b|special card|\bspecial\b/.test(t)) return "sp";
  if (/super\s*(leader\s*)?(alternate art|alt art|aa)\b/.test(t)) return "super alternate art";
  if (/alternate art|alt\.? art|\baa\b|parallel/.test(t)) return "alternate art";
  if (/reprint/.test(t)) return "reprint";
  if (parts.some((x) => /^(on|ovn|over-?numbered)$/.test(x))) return "overnumbered"; // Riftbound rarity "ON"
  if (parts.some((x) => NORMAL.test(x))) return "normal";
  return null;
}

/** The one card of the wanted version, or null (none or several fit → the admin decides). */
export function pickPrinting<C extends { name: string }>(want: Printing | null, cards: C[]): C | null {
  if (!want) return null;
  const hits = cards.filter((c) => cardPrinting(c.name) === want);
  return hits.length === 1 ? hits[0] : null;
}

/** "Boa Hancock - OP14-112 (SP)" → "boa hancock"; used to compare short Excel names ("Demon Aura", "Nefeltari"). */
export function baseCardName(name: string): string {
  return fold(name).replace(/\([^)]*\)/g, " ").replace(/\s-\s*[a-z]{1,4}\d{1,3}-\d{3}\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Excel name fits the card: all its words appear in the card's name (dots/spaces ignored: "Monkey.D.Luffy" = "Monkey D Luffy"). */
export function shortNameFits(product: string, card: string): boolean {
  const a = baseCardName(product).split(" ").filter(Boolean), b = new Set(baseCardName(card).split(" "));
  return a.length > 0 && a.every((w) => b.has(w));
}

/** Set code written in the Excel ("EB04", "OP-14") as the prefix of One Piece card numbers ("EB04-031"). */
export const opPrefix = (code: string | null | undefined) => {
  const m = /^([a-z]{2,4})[\s-]?(\d{1,2})$/i.exec(String(code ?? "").trim());
  return m ? `${m[1].toUpperCase()}${m[2].padStart(2, "0")}` : null;
};

/** Spelling differences ("Rock.D.Xebec" / "Rocks.D.Xebec", "Sharmrock" / "Shamrock", "Silver" / "Silvers"). */
function similarity(a: string, b: string) {
  if (!a || !b) return 0;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return 1 - d[b.length] / Math.max(a.length, b.length);
}
/** Set + number already match: the name only has to fit (short form or a small spelling difference). */
export function nameClose(product: string, card: string): boolean {
  if (shortNameFits(product, card)) return true;
  const a = baseCardName(product).replace(/ /g, ""), b = baseCardName(card).replace(/ /g, "");
  return similarity(a, b) >= 0.85;
}

// ─── Numbers per game (owner, 29 Dec 2026: ready for Magic, Yu-Gi-Oh! and Riftbound) ───────────────────
const clean = (v: string | null | undefined) => String(v ?? "").trim().toUpperCase().replace(/^(NO\.?|NR\.?|#|N°)\s*/, "").split("/")[0].trim();
const lastNumber = (v: string) => { const m = /(\d+)[A-Z★*]?$/.exec(v); return m ? Number(m[1]) : null; };
/** The plain number used to search the database (its "number_sort"): "OP14-112" → 112, "LOB-DE001" → 1, "237/221" → 237. */
export const sortNumber = (v: string | null | undefined) => lastNumber(clean(v));

/**
 * Same card number? The Excel and the card database write numbers differently:
 *   One Piece  "112"        = "OP14-112"   (the set code decides the prefix)
 *   Yu-Gi-Oh!  "LOB-DE001"  = "LOB-EN001"  (the database has only the English number; the language part differs)
 *              "001"        = "LOB-EN001"
 *   Riftbound  "SFD-237"    = "237"
 *   Magic      "73★"        ≠ "73"         (★ / letters are separate cards there – exact number first, see the linker)
 */
export function sameCardNumber(game: string, product: string | null | undefined, card: string | null | undefined): boolean {
  const a = clean(product), b = clean(card);
  if (!a || !b) return false;
  if (a === b) return true;
  if (game === "yugioh") {
    const y = (x: string) => x.replace(/^([A-Z0-9]+)-(?:EN|DE|FR|FC|IT|SP|PT|JP|JA|KR|KO|AE|EU|E|G|F|I|S|P)?([A-Z]?\d{2,4})$/, (_m, set: string, rest: string) => `${set}-${rest.replace(/^([A-Z]?)0+(?=\d)/, "$1")}`);
    if (a.includes("-")) return y(a) === y(b);
  }
  if (game === "onepiece" && a.includes("-")) {
    const o = (x: string) => x.replace(/^([A-Z]{1,4})-?(\d{1,2})-0*(\d+)$/, (_m, p: string, d: string, n: string) => `${p}${d.padStart(2, "0")}-${n}`);
    return o(a) === o(b);
  }
  // plain number on one side: compare the numbers (letters/★ of the other side must match too when both have them)
  const ta = /[A-Z★*]$/.exec(a)?.[0], tb = /[A-Z★*]$/.exec(b)?.[0];
  if (game === "magic" && (ta || tb) && ta !== tb) return false;
  return lastNumber(a) != null && lastNumber(a) === lastNumber(b);
}

// ─── Rarity as the version (Yu-Gi-Oh!: one card per rarity under the same number) ───────────────────────
const RARITY: Record<string, string> = {
  c: "common", r: "rare", sr: "super rare", ur: "ultra rare", scr: "secret rare", sec: "secret rare", utr: "ultimate rare",
  gr: "ghost rare", cr: "collectors rare", ps: "platinum secret rare", pscr: "prismatic secret rare", qcsr: "quarter century secret rare",
  qcscr: "quarter century secret rare", str: "starlight rare", sp: "short print", ssp: "super short print", gur: "gold rare",
  gscr: "gold secret rare", upr: "ultra parallel rare", spr: "super parallel rare", esr: "extra secret rare",
};
export const rarityKey = (v: string | null | undefined) => {
  const k = fold(String(v ?? "")).replace(/[’'`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return RARITY[k.replace(/ /g, "")] ?? k;
};
/** The one card whose rarity is the product's rarity ("UR" = "Ultra Rare"), or null. */
export function pickRarity<C extends { rarity: string | null }>(rarity: string | null | undefined, cards: C[]): C | null {
  const want = rarityKey(rarity);
  if (!want) return null;
  const hits = cards.filter((c) => rarityKey(c.rarity) === want);
  return hits.length === 1 ? hits[0] : null;
}

/** One Piece merged sets: the Excel code "EB04" / "OP-14" is one part of the database code "OP14-EB04". */
export function opSetMatches(excelCode: string | null | undefined, ...setCodes: (string | null | undefined)[]): boolean {
  const pre = opPrefix(excelCode);
  return !!pre && setCodes.some((c) => String(c ?? "").split(/[\s-]+/).some((x) => opPrefix(x.replace(/^([a-z]+)(\d)/i, "$1-$2")) === pre));
}

/**
 * Several cards fit set + number: pick the one the product means (other games than Pokémon).
 * 1) name: short form / small spelling difference;  2) version in the name (One Piece, Riftbound);  3) rarity (Yu-Gi-Oh!).
 * Returns the cards still in question (one = sure).
 */
export function narrowCards<C extends { name: string; rarity: string | null; number: string | null }>(
  game: string, p: { name?: string | null; rarity?: string | null; variant?: string | null; number?: string | null; setCode?: string | null }, cards: C[], nameFits: (c: C) => boolean,
): C[] {
  if (game === "pokemon" || !cards.length) return cards;
  const pre = game === "onepiece" ? opPrefix(p.setCode) : null;
  let list = pre && cards.some((c) => (c.number ?? "").toUpperCase().startsWith(pre + "-")) ? cards.filter((c) => (c.number ?? "").toUpperCase().startsWith(pre + "-")) : cards;
  // version words written into the Excel name ("Karma ON", "Luffy AA") are not part of the card name
  const bare = String(p.name ?? "").replace(/\b(ON|OVN|AA|ALT|SP|SIG|SR|SEC)\b\.?/gi, " ").replace(/\s+/g, " ").trim();
  let named = list.filter((c) => nameFits(c) || (!!bare && nameClose(bare, c.name)));
  const fullYgo = game === "yugioh" && /^[A-Z0-9]{2,5}-[A-Z]{0,2}[A-Z]?\d{2,4}$/i.test(String(p.number ?? "").trim());
  if (!named.length && fullYgo && new Set(list.map((c) => baseCardName(c.name))).size === 1) named = list;
  list = named;
  // Riftbound writes the version into the number: "026a" = Alternate Art, "224*" = Signature
  const fromNumber = game === "riftbound" ? (/\*$/.test(String(p.number ?? "").split("/")[0].trim()) ? "signature" : /\d+a$/i.test(String(p.number ?? "").split("/")[0].trim()) ? "alternate art" : null) : null;
  if (list.length > 1) { const one = pickPrinting(fromNumber ?? productPrinting(p.rarity, p.variant), list); if (one) return [one]; }
  // Riftbound: no version word at all → the card without a version in its name
  if (list.length > 1 && game === "riftbound" && !fromNumber && !productPrinting(p.rarity, p.variant)) { const one = pickPrinting("normal", list); if (one) return [one]; }
  if (list.length > 1) { const one = pickRarity(p.rarity, list); if (one) return [one]; }
  return list;
}

/** Set names typed a little differently ("Spiritforge" / "Spiritforged"): the one set whose name starts the same way. */
export function looseSetName<S extends { name: string | null }>(typed: string | null | undefined, sets: S[]): S | null {
  const n = (x: string | null | undefined) => fold(String(x ?? "")).replace(/[^a-z0-9]/g, "");
  const t = n(typed);
  if (t.length < 6) return null;
  const hits = sets.filter((s) => { const x = n(s.name); return x.length >= 6 && (x.startsWith(t) || t.startsWith(x) || similarity(x, t) >= 0.85); });
  return hits.length === 1 ? hits[0] : null;
}
