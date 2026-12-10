// Links to Cardmarket for checking a price by hand. We have no verified Cardmarket product ids for our cards,
// so we never guess one: either the user's own saved product link, or a clearly labelled Cardmarket search.
// Nothing is fetched from Cardmarket and no price is ever imported.
import type { CardInfo } from "../../data/binder3";
import { latinName, type DexEntry } from "../../data/pokedex";

export const isCardmarketUrl = (u: string) => /^https:\/\/www\.cardmarket\.com\/[^\s<>"']+$/.test(u) && u.length <= 420;

export function cardmarketLink(card: CardInfo, own: string | null | undefined, dex: DexEntry[] | null): { url: string; exact: boolean } {
  if (own && isCardmarketUrl(own)) return { url: own, exact: true };
  // English name (Cardmarket lists cards of every language under the English name); Japanese names → Latin.
  const name = card.names?.en ?? latinName(card.name, dex);
  const q = encodeURIComponent(name.replace(/\s+/g, " ").trim());
  return { url: `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${q}`, exact: false };
}
