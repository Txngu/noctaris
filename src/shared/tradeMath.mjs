// Sell & Trade money rule – the SAME rule as SQL trade_payout() in supabase/shop46.sql (owner, 2 Jan 2027).
// All amounts are whole cents. Percent has at most 2 decimals. Rounded half up to the cent.
// The browser only shows estimates; the database recalculates everything when a request is sent.

/** amount = market × percent / 100, rounded half up. null when the percent is not set. */
export function tradePayout(marketCents, pct) {
  if (pct == null || !Number.isFinite(pct) || !Number.isFinite(marketCents)) return null;
  const bp = Math.round(pct * 100); // basis points, e.g. 65% → 6500
  const m = Math.round(marketCents);
  const sign = m < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(m) * bp + 5000) / 10000);
}

/** Totals of a trade list. Lines with a missing or invalid price count as 0 and are reported. */
export function tradeTotals(lines, cashPct, creditPct) {
  let market = 0, cards = 0, missing = 0;
  for (const l of lines) {
    const q = Number.isInteger(l.qty) && l.qty > 0 ? l.qty : 0;
    const p = Number.isInteger(l.price_cents) && l.price_cents >= 0 ? l.price_cents : null;
    cards += q;
    if (p == null) missing++;
    else market += p * q;
  }
  const cash = tradePayout(market, cashPct);
  const credit = tradePayout(market, creditPct);
  return { items: lines.length, cards, market, cash, credit, missing, diff: cash != null && credit != null ? credit - cash : null };
}

/** "12,50" / "12.50" / "€ 1.234,50" / "1,234.50" → 1250 / 123450 cents. null when it is not a price. */
export function parsePrice(input) {
  let s = String(input ?? "").replace(/[€\s]/g, "").trim();
  if (!s) return null;
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const lastSep = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  let whole = s, frac = "";
  if (lastSep >= 0 && s.length - lastSep - 1 <= 2) { whole = s.slice(0, lastSep); frac = s.slice(lastSep + 1); }
  whole = whole.replace(/[.,]/g, "");
  if (!/^\d+$/.test(whole || "0") || !/^\d{0,2}$/.test(frac)) return null;
  const cents = Number(whole || "0") * 100 + Number((frac + "00").slice(0, 2));
  return cents <= 10000000 ? cents : null; // max €100,000 per card (same as the database)
}
