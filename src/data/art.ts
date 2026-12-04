/**
 * PLACEHOLDER artwork until Noctaris provides its own banners.
 * Real card images from free, public card databases:
 * - Pokémon: TCGdex (assets.tcgdex.net) – free, no key
 * - Magic: Scryfall – free, no key (format=image redirects to the card image)
 * Later these move to the admin "Homepage banners" setting.
 */
const tcgdex = (set: string, n: string) => `https://assets.tcgdex.net/en/sv/${set}/${n}/high.webp`;
const scryfall = (name: string) =>
  `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image&version=normal`;

export const ART = {
  charizard: { src: tcgdex("sv03.5", "199"), alt: "Pokémon – Charizard ex (151, 199/165)" },
  pikachu: { src: tcgdex("sv03.5", "173"), alt: "Pokémon – Pikachu (151, 173/165)" },
  mew: { src: tcgdex("sv03.5", "151"), alt: "Pokémon – Mew ex (151, 151/165)" },
  blackLotus: { src: scryfall("Black Lotus"), alt: "Magic: The Gathering – Black Lotus" },
  theOneRing: { src: scryfall("The One Ring"), alt: "Magic: The Gathering – The One Ring" },
};

/** Placeholder banner art per page (only sources that allow hotlinking). */
export const GAME_ART: Record<string, { src: string; alt: string }[]> = {
  pokemon: [ART.mew, ART.charizard, ART.pikachu],
  magic: [ART.theOneRing, ART.blackLotus],
  singles: [ART.blackLotus, ART.charizard, ART.pikachu],
  events: [ART.pikachu, ART.theOneRing, ART.charizard],
};
