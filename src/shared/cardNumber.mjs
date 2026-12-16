// ONE rule for collector numbers – used by the Excel import, card linking, the PokéWallet job, CardCorpus and the
// database (SQL function public.card_number_key in shop27.sql does exactly the same). Tested in tests/cardNumber.test.mjs.
//   "322", "322/190", "0322", "#322", "S4a-322", "No. 322"  → "322"
//   "GG069", "CRZ GG69", "GG69/GG70"                         → "gg69"
//   "SWSH076", "SWSH 076"? (last word) "076"                 → "swsh76" / "76"
//   "OP01-001", "001"                                        → "1"
//   "UF 108/115" (Classic Collection)                        → "108"
/** @param {unknown} v @returns {string | null} */
export function numberKey(v) {
  let s = String(v ?? "").trim().toLowerCase();
  s = s.replace(/^(no\.?|nr\.?|#|n°)\s*/, "");
  s = s.split("/")[0].trim();
  s = s.split(/\s+/).pop() ?? "";
  s = s.split("-").pop() ?? "";
  s = s.replace(/[^a-z0-9]/g, "");
  s = s.replace(/^([a-z]*)0+(?=\d)/, "$1");
  return s || null;
}
/** Same card number? (both sides through the one rule) */
export const sameNumberKey = (a, b) => { const x = numberKey(a); return x != null && x === numberKey(b); };
