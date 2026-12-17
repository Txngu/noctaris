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

/**
 * Home game tiles: only the artwork of a card (no frame, no text), cut out of the full card picture.
 * crop: x, y = top-left of the cut-out (share of the card width / height), w = its width (share of the card width),
 * a = picture height ÷ width. The cut-out is 4:5 like the tile.
 * Sources: TCGdex (Pokémon), OPTCG API (One Piece), Scryfall art crop (Magic), our own storage (Yu-Gi-Oh!).
 */
export type TileArt = { src: string; alt: string; x: number; y: number; w: number; a: number };
const ygo = (id: number) => `https://ioyqmtuctdzzpjonpyfw.supabase.co/storage/v1/object/public/card-images/yugioh/${id}.jpg`;
const optcg = (id: string) => `https://optcgapi.com/media/static/Card_Images/${id}.jpg`;
export const TILE_ART: Record<string, TileArt> = {
  pokemon: { src: "https://assets.tcgdex.net/en/swsh/swsh7/215/high.webp", alt: "Umbreon VMAX – artwork", x: 0.22, y: 0.14, w: 0.48, a: 1.375 },
  onepiece: { src: optcg("OP05-119"), alt: "Monkey.D.Luffy – artwork", x: 0.26, y: 0.07, w: 0.4, a: 1.397 },
  magic: { src: `https://api.scryfall.com/cards/named?exact=${encodeURIComponent("The One Ring")}&format=image&version=art_crop`, alt: "The One Ring – artwork", x: 0.2, y: 0, w: 0.585, a: 0.73 },
  yugioh: { src: ygo(46986414), alt: "Dark Magician – artwork", x: 0.2, y: 0.18, w: 0.55, a: 1.459 },
  singles: { src: "https://assets.tcgdex.net/en/sv/sv03.5/199/high.webp", alt: "Charizard ex – artwork", x: 0.4, y: 0.15, w: 0.45, a: 1.375 },
  // Riftbound: official card picture (Riot) as listed by Riftcodex
  riftbound: { src: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/1643a6c93626884c93363557e1a483642bda6c45-744x1039.png?accountingTag=RB", alt: "Yasuo – artwork", x: 0.2, y: 0.08, w: 0.55, a: 1.397 },
  accessories: { src: optcg("OP01-120"), alt: "Shanks – artwork", x: 0.22, y: 0.04, w: 0.4, a: 1.397 },
};
