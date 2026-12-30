// English addresses (owner, 30 Dec 2026: "keep the main language for the whole website English – URL and code").
// The old German addresses keep working: links in e-mails already sent, Stripe return pages, bookmarks and
// search engines are forwarded to the English address (same page, same filters). No extra history entry.

/** Old first part of the address → new one (whole path segments only, longest first). */
const PATHS: [string, string][] = [
  ["/karten/set", "/cards/set"],
  ["/karten/karte", "/cards/card"],
  ["/karten", "/cards"],
  ["/bestellung/erfolg", "/order/success"],
  ["/bestellung/abbruch", "/order/cancelled"],
  ["/bestellung/verfolgen", "/order/track"],
  ["/konto", "/account"],
  ["/sammlung", "/collection"],
  ["/warenkorb", "/cart"],
  ["/kasse", "/checkout"],
  ["/wunschliste", "/wishlist"],
  ["/zustaende", "/conditions"],
  ["/abmelden", "/unsubscribe"],
  ["/einzelkarten", "/singles"],
  ["/produkt", "/product"],
  ["/spiele", "/games"],
  ["/spiel", "/game"],
  ["/neuheiten", "/new"],
  ["/angebote", "/deals"],
  ["/zubehoer/deckboxen", "/accessories/deckboxes"],
  ["/zubehoer/aufbewahrung", "/accessories/storage"],
  ["/zubehoer/kartenschutz", "/accessories/card-protection"],
  ["/zubehoer", "/accessories"],
  ["/suche", "/search"],
  // info pages: the English address; the page itself is still stored under its first name (see INFO_PAGE)
  ["/info/ueber-uns", "/info/about"],
  ["/info/widerruf", "/info/returns"],
  ["/info/agb", "/info/terms"],
  ["/info/versand", "/info/shipping"],
  ["/info/kontakt", "/info/contact"],
  ["/info/zahlung", "/info/payment"],
  ["/info/impressum", "/info/imprint"],
  ["/info/datenschutz", "/info/privacy"],
];

/** Old filter names in the address → new ones. */
const PARAMS: Record<string, string> = {
  spiel: "game", sprache: "lang", zustand: "cond", preis: "price", ansicht: "view", seite: "page", lager: "stock", typ: "type",
};
const VALUES: Record<string, Record<string, string>> = { view: { liste: "list" } };

/** English info address → the name the page is saved under (Admin → Pages). */
export const INFO_PAGE: Record<string, string> = {
  about: "ueber-uns", returns: "widerruf", terms: "agb", shipping: "versand", contact: "kontakt",
  payment: "zahlung", imprint: "impressum", privacy: "datenschutz",
};

/** "/einzelkarten?spiel=pokemon&seite=2" → "/singles?game=pokemon&page=2"; null when the address is already English. */
export function englishAddress(path: string, qs: string): string | null {
  let p = path;
  for (const [from, to] of PATHS) {
    if (p === from || p.startsWith(from + "/")) { p = to + p.slice(from.length); break; }
  }
  const q = new URLSearchParams(qs);
  let changed = p !== path;
  const out = new URLSearchParams();
  for (const [k, v] of q) {
    const nk = PARAMS[k] ?? k;
    const nv = VALUES[nk]?.[v] ?? v;
    if (nk !== k || nv !== v) changed = true;
    out.append(nk, nv);
  }
  if (!changed) return null;
  const s = out.toString();
  return s ? `${p}?${s}` : p;
}
