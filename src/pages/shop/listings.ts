import { matchPath } from "../../lib/router";
import { GAMES, ACCESSORY_KINDS, NOT_SEALED, KINDS, type Game } from "../../data/types";
import { GAME_ART } from "../../data/art";
import type { ListingConfig } from "./Listing";

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Accessory category pages: /zubehoer/<slug>. */
export const KIND_SLUG: Record<string, string> = {
  sleeves: "sleeves", toploader: "toploader", binder: "binder", deckboxen: "deckbox",
  playmats: "playmat", aufbewahrung: "storage_box", kartenschutz: "card_protection",
};

/** Which listing (if any) a path shows. One place defines every category page. */
export function listingFor(path: string, query: URLSearchParams, t: T): ListingConfig | null {
  const spiel = query.get("spiel");
  const g = spiel && (GAMES as string[]).includes(spiel) ? (spiel as Game) : undefined;

  if (path === "/sealed") {
    const typ = query.get("typ");
    return {
      scope: { game: g, excludeKinds: NOT_SEALED },
      crumbs: [{ label: t("nav.sealed") }, ...(g ? [{ label: t(`games.${g}`) }] : [])],
      titleA: t("list.sealedAllTitleA"),
      titleB: t("list.sealedAllTitleB"),
      text: t("list.sealedAllText"),
      initialKinds: typ && (KINDS as readonly string[]).includes(typ) ? [typ] : undefined,
      sealedTypes: true,
      gameTabs: "/sealed",
      catalog: true,
      heroSection: "sealed",
    };
  }
  let m = matchPath("/spiel/:game/sealed", path);
  if (m && (GAMES as string[]).includes(m.game)) {
    const game = m.game as Game;
    const name = t(`games.${game}`);
    return {
      scope: { game, excludeKinds: NOT_SEALED },
      crumbs: [{ label: name, to: `/spiel/${game}` }, { label: t("nav.sealed") }],
      titleA: t("list.sealedTitleA", { game: name }),
      titleB: t("list.sealedTitleB"),
      text: t("list.sealedText", { game: name }),
      bannerTo: `/neuheiten?spiel=${game}`,
      sealedTypes: true,
      gameTabs: "/sealed",
      catalog: true,
      heroSection: "sealed",
    };
  }
  m = matchPath("/spiel/:game", path);
  if (m && (GAMES as string[]).includes(m.game)) {
    const game = m.game as Game;
    const name = t(`games.${game}`);
    return {
      scope: { game },
      heroGame: game as Exclude<Game, "accessories">,
      crumbs: [{ label: name }],
      titleA: `${name} `,
      titleB: t("list.gameTitleB"),
      text: t("list.gameText", { game: name }),
      art: GAME_ART[game],
      bannerTo: `/neuheiten?spiel=${game}`,
    };
  }
  // Old "all games" page – replaced by Sealed products; old links keep working.
  if (path === "/spiele") return listingFor("/sealed", query, t);
  if (path === "/zubehoer") {
    return { scope: { kinds: ACCESSORY_KINDS }, crumbs: [{ label: t("nav.accessories") }], titleA: t("list.accTitleA"), titleB: t("list.accTitleB"), text: t("list.accText"), typeChips: ACCESSORY_KINDS, initialKinds: query.get("typ") && (ACCESSORY_KINDS as string[]).includes(query.get("typ")!) ? [query.get("typ")!] : undefined };
  }
  m = matchPath("/zubehoer/:kind", path);
  if (m && KIND_SLUG[m.kind]) {
    const kind = KIND_SLUG[m.kind];
    return {
      scope: { kinds: [kind] },
      crumbs: [{ label: t("nav.accessories"), to: "/zubehoer" }, { label: t(`kinds.${kind}`) }],
      titleA: t("list.accTitleA"),
      titleB: t(`kinds.${kind}`),
      text: t("list.accText"),
    };
  }
  const simple: Record<string, [Partial<ListingConfig["scope"]>, string, string]> = {
    "/neuheiten": [{ isNew: true }, "new", "nav.new"],
    "/angebote": [{ deals: true }, "deals", "nav.deals"],
    "/pre-orders": [{ preorder: true }, "pre", "nav.preorders"],
    "/graded": [{ kinds: ["graded"] }, "graded", "nav.graded"],
  };
  if (simple[path]) {
    const [scope, key, crumb] = simple[path];
    return {
      scope: { ...scope, game: g },
      crumbs: [
        // Graded cards and pre-orders sit under Single cards / Deals in the menu – the breadcrumb shows that.
        ...(path === "/graded" ? [{ label: t("nav.singles"), to: "/einzelkarten" }] : path === "/pre-orders" ? [{ label: t("nav.deals"), to: "/angebote" }] : []),
        { label: t(crumb) },
        ...(g ? [{ label: t(`games.${g}`) }] : []),
      ],
      titleA: t(`list.${key}TitleA`),
      titleB: t(`list.${key}TitleB`),
      text: t(`list.${key}Text`),
      art: g ? GAME_ART[g] : path === "/graded" ? GAME_ART.singles : GAME_ART.pokemon,
      legendary: path === "/graded",
      catalog: path === "/graded",
      // Game banner with the section highlighted; graded cards belong to Single cards. Deals keep the plain banner.
      heroSection: path === "/neuheiten" ? "new" : path === "/pre-orders" ? "preorders" : path === "/graded" ? "singles" : undefined,
      gameTabs: path === "/neuheiten" || path === "/pre-orders" ? path : undefined,
    };
  }
  if (path === "/suche") {
    const s = (query.get("q") ?? "").trim();
    return { scope: { search: s || " ", lang: document.documentElement.lang || "en" }, crumbs: [{ label: s }], titleA: t("list.searchTitleA"), titleB: s, text: t("list.searchText") };
  }
  return null;
}
