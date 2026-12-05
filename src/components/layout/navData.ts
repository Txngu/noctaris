import { GAMES, type Game } from "../../data/types";

/** One source of truth for menu, mobile menu and footer links. Labels are i18n keys. */

export type NavLink = { label: string; to: string };
export type NavColumn = { title: string; to: string; links: NavLink[] };
export type NavItem =
  | { label: string; to: string }
  | { label: string; to: string; columns: NavColumn[] };

const gameColumn = (g: Game): NavColumn => ({
  title: `games.${g}`,
  to: `/spiel/${g}`,
  links: [
    { label: "nav.sealed", to: `/spiel/${g}/sealed` },
    { label: "nav.singles", to: `/einzelkarten?spiel=${g}` },
    { label: "nav.cardsOf", to: g === "pokemon" ? "/karten/pokemon" : `/karten/${g}` },
  ],
});

const sealedColumn: NavColumn = {
  title: "nav.sealedAll",
  to: "/sealed",
  links: [
    { label: "nav.sealedAll", to: "/sealed" },
    { label: "kinds.booster_display", to: "/sealed?typ=booster_display" },
    { label: "kinds.elite_trainer_box", to: "/sealed?typ=elite_trainer_box" },
    { label: "kinds.starter_deck", to: "/sealed?typ=starter_deck" },
    { label: "nav.preorders", to: "/pre-orders" },
  ],
};

export const NAV: NavItem[] = [
  {
    label: "nav.games",
    to: "/spiele",
    columns: [sealedColumn, ...GAMES.map(gameColumn)],
  },
  {
    label: "nav.singles",
    to: "/einzelkarten",
    columns: [
      {
        title: "nav.singles",
        to: "/einzelkarten",
        links: [
          ...GAMES.map((g) => ({ label: `games.${g}`, to: `/einzelkarten?spiel=${g}` })),
        ],
      },
      {
        title: "db.nav",
        to: "/karten",
        links: [
          { label: "db.nav", to: "/karten" },
          { label: "db.collection", to: "/sammlung" },
          { label: "nav.myBinders", to: "/binder" },
          { label: "nav.wishlist", to: "/wunschliste" },
        ],
      },
      { title: "nav.graded", to: "/graded", links: [{ label: "nav.graded", to: "/graded" }] },
    ],
  },
  {
    label: "nav.accessories",
    to: "/zubehoer",
    columns: [
      {
        title: "nav.accessories",
        to: "/zubehoer",
        links: [
          { label: "nav.sleeves", to: "/zubehoer/sleeves" },
          { label: "nav.toploaders", to: "/zubehoer/toploader" },
          { label: "nav.binders", to: "/zubehoer/binder" },
          { label: "kinds.binder_pages", to: "/zubehoer/binder-seiten" },
          { label: "nav.deckboxes", to: "/zubehoer/deckboxen" },
          { label: "nav.playmats", to: "/zubehoer/playmats" },
          { label: "kinds.storage_box", to: "/zubehoer/aufbewahrung" },
          { label: "kinds.card_protection", to: "/zubehoer/kartenschutz" },
        ],
      },
    ],
  },
  { label: "db.nav", to: "/karten" },
  { label: "nav.new", to: "/neuheiten" },
  { label: "nav.deals", to: "/angebote" },
  { label: "nav.preorders", to: "/pre-orders" },
  {
    label: "nav.events",
    to: "/events",
    columns: [
      {
        title: "nav.events",
        to: "/events",
        links: [
          { label: "nav.calendar", to: "/events" },
          { label: "nav.conventions", to: "/conventions" },
        ],
      },
    ],
  },
  {
    label: "nav.more",
    to: "/info/ueber-uns",
    columns: [
      {
        title: "nav.more",
        to: "/info/ueber-uns",
        links: [
          { label: "nav.about", to: "/info/ueber-uns" },
          { label: "nav.faq", to: "/info/faq" },
          { label: "nav.conditions", to: "/zustaende" },
          { label: "nav.contact", to: "/info/kontakt" },
        ],
      },
    ],
  },
];
