import { GAMES } from "../../data/types";

/** One source of truth for menu, mobile menu and footer links. Labels are i18n keys. */

export type NavLink = { label: string; to: string };
export type NavColumn = { title: string; to: string; links: NavLink[] };
export type NavItem =
  | { label: string; to: string }
  | { label: string; to: string; columns: NavColumn[] };

export const NAV: NavItem[] = [
  { label: "nav.new", to: "/neuheiten" },
  // Sealed products directly in the main bar – visitors looking for boosters / boxes must see it at once.
  {
    label: "nav.sealed",
    to: "/sealed",
    columns: [{ title: "nav.sealed", to: "/sealed", links: [{ label: "nav.sealedAll", to: "/sealed" }, ...GAMES.map((g) => ({ label: `games.${g}`, to: `/sealed?spiel=${g}` }))] }],
  },
  // Each with a game menu: hover → pick the game → straight to that game's tab (no detour over the page).
  {
    label: "nav.singles",
    to: "/einzelkarten",
    columns: [{ title: "nav.singles", to: "/einzelkarten", links: [{ label: "singles.all", to: "/einzelkarten" }, ...GAMES.map((g) => ({ label: `games.${g}`, to: `/einzelkarten?spiel=${g}` }))] }],
  },
  {
    label: "nav.graded",
    to: "/graded",
    columns: [{ title: "nav.graded", to: "/graded", links: [{ label: "singles.all", to: "/graded" }, ...GAMES.map((g) => ({ label: `games.${g}`, to: `/graded?spiel=${g}` }))] }],
  },
  {
    label: "db.nav",
    to: "/karten",
    columns: [{ title: "db.nav", to: "/karten", links: GAMES.map((g) => ({ label: `games.${g}`, to: `/karten/${g}` })) }],
  },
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
