import type { Game } from "../../data/types";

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
    { label: "nav.new", to: `/neuheiten?spiel=${g}` },
    { label: "nav.preorders", to: `/pre-orders?spiel=${g}` },
  ],
});

export const NAV: NavItem[] = [
  {
    label: "nav.games",
    to: "/spiele",
    columns: [gameColumn("pokemon"), gameColumn("onepiece"), gameColumn("magic"), gameColumn("yugioh")],
  },
  {
    label: "nav.singles",
    to: "/einzelkarten",
    columns: [
      {
        title: "nav.singles",
        to: "/einzelkarten",
        links: [
          { label: "games.pokemon", to: "/einzelkarten?spiel=pokemon" },
          { label: "games.onepiece", to: "/einzelkarten?spiel=onepiece" },
          { label: "games.magic", to: "/einzelkarten?spiel=magic" },
          { label: "games.yugioh", to: "/einzelkarten?spiel=yugioh" },
        ],
      },
      { title: "db.nav", to: "/karten", links: [{ label: "db.nav", to: "/karten" }, { label: "db.collection", to: "/sammlung" }] },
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
          { label: "nav.binders", to: "/zubehoer/binder" },
          { label: "nav.deckboxes", to: "/zubehoer/deckboxen" },
          { label: "nav.toploaders", to: "/zubehoer/toploader" },
          { label: "nav.playmats", to: "/zubehoer/playmats" },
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
          { label: "nav.contact", to: "/info/kontakt" },
        ],
      },
    ],
  },
];
