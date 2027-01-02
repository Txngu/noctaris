import { GAMES } from "../../data/types";

/** One source of truth for menu, mobile menu and footer links. Labels are i18n keys. */

export type NavLink = { label: string; to: string };
export type NavColumn = { title: string; to: string; links: NavLink[] };
export type NavItem =
  | { label: string; to: string }
  | { label: string; to: string; columns: NavColumn[] };

export const NAV: NavItem[] = [
  { label: "nav.new", to: "/new" },
  // Sealed products, Single cards and Graded cards are plain categories (no drop-down): the game is chosen with the
  // game tabs on the page itself (owner, 19 Dec 2026).
  { label: "nav.sealed", to: "/sealed" },
  { label: "nav.singles", to: "/singles" },
  { label: "nav.graded", to: "/graded" },
  {
    label: "db.nav",
    to: "/cards",
    columns: [{ title: "db.nav", to: "/cards", links: GAMES.map((g) => ({ label: `games.${g}`, to: `/cards/${g}` })) }],
  },
  {
    label: "nav.deals",
    to: "/deals",
    columns: [
      {
        title: "nav.deals",
        to: "/deals",
        links: [
          { label: "nav.dealsAll", to: "/deals" },
          { label: "nav.preorders", to: "/pre-orders" },
        ],
      },
    ],
  },
  { label: "nav.accessories", to: "/accessories" },
  { label: "nav.sellTrade", to: "/sell-trade" },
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
    to: "/info/about",
    columns: [
      {
        title: "nav.more",
        to: "/info/about",
        links: [
          { label: "nav.about", to: "/info/about" },
          { label: "nav.faq", to: "/info/faq" },
          { label: "nav.conditions", to: "/conditions" },
          { label: "nav.contact", to: "/info/contact" },
        ],
      },
    ],
  },
];
