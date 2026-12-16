import { numberKey } from "../src/shared/cardNumber.mjs";
export const CASES = [
  ["322", "322"], ["322/190", "322"], ["0322", "322"], ["#322", "322"], ["S4a-322", "322"], ["No. 322", "322"], ["Nr. 007", "7"],
  ["GG069", "gg69"], ["CRZ GG69", "gg69"], ["GG69/GG70", "gg69"], ["TG05/TG30", "tg5"], ["SWSH076", "swsh76"], ["SVP 049", "49"],
  ["OP01-001", "1"], ["001", "1"], ["UF 108/115", "108"], ["BS 58/102", "58"], ["H12/H32", "h12"], ["SV-P 049", "49"],
  ["0", "0"], ["000", "0"], ["", null], [null, null], ["  12a ", "12a"], ["LOB-EN001", "en1"], ["XY149", "xy149"], ["RC5", "rc5"],
];
let bad = 0;
for (const [v, want] of CASES) { const got = numberKey(v); if (got !== want) { bad++; console.log("FAIL", JSON.stringify(v), "→", got, "want", want); } }
console.log(bad ? `${bad} FAILED` : `ALL ${CASES.length} PASS`);
