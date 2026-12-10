import { GAMES } from "../../data/types";

/** One source of truth for menu, mobile menu and footer links. Labels are i18n keys. */

export type NavLink = { label: string; to: string };
export type NavColumn = { title: string; to: string; links: NavLink[] };
export type NavItem =
  | { label: string; to: string }
  | { label: string; to: string; columns: NavColumn[] };

export const NAV: NavItem[] = [
  { label: "nav.new", to: "/neuheiten" },
  // Games: only the game titles. Sealed products, single cards and card sets are reached from each game's page.
  {
    label: "nav.games",
    to: "/spiele",
    columns: [{ title: "nav.games", to: "/spiele", links: GAMES.map((g) => ({ label: `games.${g}`, to: `/spiel/${g}` })) }],
  },
  // Plain links: the pages have their own game / language / condition filters.
  { label: "nav.singles", to: "/einzelkarten" },
  { label: "nav.graded", to: "/graded" },
  { label: "db.nav", to: "/karten" },
  {
    label: "nav.deals",
    to: "/angebote",
    columns: [
      {
        title: "nav.deals",
        to: "/angebote",
        links: [
          { label: "nav.dealsAll", to: "/angebote" },
          { label: "nav.preorders", to: "/pre-orders" },
        ],
      },
    ],
  },
  { label: "nav.accessories", to: "/zubehoer" },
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
