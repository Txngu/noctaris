import { matchPath } from "../../lib/router";
import { GAMES, ACCESSORY_KINDS, NOT_SEALED, KINDS, type Game } from "../../data/types";
import { GAME_ART } from "../../data/art";
import type { ListingConfig } from "./Listing";

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Accessory category pages: /zubehoer/<slug>. */
export const KIND_SLUG: Record<string, string> = {
  sleeves: "sleeves", toploader: "toploader", binder: "binder", deckboxes: "deckbox",
  playmats: "playmat", storage: "storage_box", "card-protection": "card_protection", "graded-guards": "graded_guard",
};

/** Which listing (if any) a path shows. One place defines every category page. */
export function listingFor(path: string, query: URLSearchParams, t: T): ListingConfig | null {
  const gameParam = query.get("game");
  const g = gameParam && (GAMES as string[]).includes(gameParam) ? (gameParam as Game) : undefined;

  if (path === "/sealed") {
    const typeParam = query.get("type");
    return {
      scope: { game: g, excludeKinds: NOT_SEALED },
      crumbs: [{ label: t("nav.sealed") }, ...(g ? [{ label: t(`games.${g}`) }] : [])],
      titleA: t("list.sealedAllTitleA"),
      titleB: t("list.sealedAllTitleB"),
      text: t("list.sealedAllText"),
      initialKinds: typeParam && (KINDS as readonly string[]).includes(typeParam) ? [typeParam] : undefined,
      sealedTypes: true,
      gameTabs: "/sealed",
      catalog: true,
      catalogHeader: { section: t("nav.sealed"), to: "/sealed" },
    };
  }
  let m = matchPath("/game/:game/sealed", path);
  if (m && (GAMES as string[]).includes(m.game)) {
    const game = m.game as Game;
    const name = t(`games.${game}`);
    return {
      scope: { game, excludeKinds: NOT_SEALED },
      crumbs: [{ label: name, to: `/game/${game}` }, { label: t("nav.sealed") }],
      titleA: t("list.sealedTitleA", { game: name }),
      titleB: t("list.sealedTitleB"),
      text: t("list.sealedText", { game: name }),
      bannerTo: `/new?game=${game}`,
      sealedTypes: true,
      gameTabs: "/sealed",
      catalog: true,
      catalogHeader: { section: t("nav.sealed"), to: "/sealed" },
    };
  }
  m = matchPath("/game/:game", path);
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
      bannerTo: `/new?game=${game}`,
    };
  }
  // Old "all games" page – replaced by Sealed products; old links keep working.
  if (path === "/games") return listingFor("/sealed", query, t);
  if (path === "/accessories") {
    return { accessoriesHero: true, scope: { kinds: ACCESSORY_KINDS }, crumbs: [{ label: t("nav.accessories") }], titleA: t("list.accTitleA"), titleB: t("list.accTitleB"), text: t("list.accText"), typeChips: ACCESSORY_KINDS, initialKinds: query.get("type") && (ACCESSORY_KINDS as string[]).includes(query.get("type")!) ? [query.get("type")!] : undefined };
  }
  m = matchPath("/accessories/:kind", path);
  if (m && KIND_SLUG[m.kind]) {
    const kind = KIND_SLUG[m.kind];
    return {
      scope: { kinds: [kind] },
      crumbs: [{ label: t("nav.accessories"), to: "/accessories" }, { label: t(`kinds.${kind}`) }],
      titleA: t("list.accTitleA"),
      titleB: t(`kinds.${kind}`),
      text: t("list.accText"),
    };
  }
  const simple: Record<string, [Partial<ListingConfig["scope"]>, string, string]> = {
    "/new": [{ isNew: true }, "new", "nav.new"],
    "/deals": [{ deals: true }, "deals", "nav.deals"],
    "/pre-orders": [{ preorder: true }, "pre", "nav.preorders"],
    "/graded": [{ kinds: ["graded"] }, "graded", "nav.graded"],
  };
  if (simple[path]) {
    const [scope, key, crumb] = simple[path];
    return {
      scope: { ...scope, game: g },
      crumbs: [
        // Graded cards and pre-orders sit under Single cards / Deals in the menu – the breadcrumb shows that.
        ...(path === "/graded" ? [{ label: t("nav.singles"), to: "/singles" }] : path === "/pre-orders" ? [{ label: t("nav.deals"), to: "/deals" }] : []),
        { label: t(crumb) },
        ...(g ? [{ label: t(`games.${g}`) }] : []),
      ],
      titleA: t(`list.${key}TitleA`),
      titleB: t(`list.${key}TitleB`),
      text: t(`list.${key}Text`),
      art: g ? GAME_ART[g] : path === "/graded" ? GAME_ART.singles : GAME_ART.pokemon,
      legendary: path === "/graded",
      catalog: path === "/graded",
      // Catalogue pages: compact header + game row (deals keep their banner).
      catalogHeader: path === "/deals" ? undefined : { section: t(crumb), to: path },
      gameTabs: path === "/deals" ? undefined : path,
    };
  }
  return null;
}
