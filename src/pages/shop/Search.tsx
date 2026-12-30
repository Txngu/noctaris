// Search results (owner, 30 Dec 2026): looks exactly like the catalogue pages. One row of tabs – Single cards,
// Graded cards, Sealed products, Accessories – only tabs with results, no numbers; every tab IS that page (same
// filters, tiles and list view) with the search already filled in. /search?q=Mew&type=graded
import { useMemo, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { useLocation } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { fetchScope } from "../../data/shop";
import type { Product } from "../../data/types";
import { CatalogHeader } from "../../components/shop/CatalogHeader";
import { GameTabLink } from "../../components/shop/GameTab";
import { Singles } from "./Singles";
import { Listing } from "./Listing";
import { listingFor } from "./listings";
import { ACCESSORY_KINDS } from "../../data/types";

export const SEARCH_TYPES = ["singles", "graded", "sealed", "accessories"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

/** Which tab a product belongs to – the same rules as the pages themselves. */
export function searchTypeOf(p: Pick<Product, "kind">): SearchType {
  if (p.kind === "single") return "singles";
  if (p.kind === "graded") return "graded";
  if ((ACCESSORY_KINDS as string[]).includes(p.kind)) return "accessories";
  return "sealed";
}

export function SearchPage() {
  const { t, lang } = useI18n();
  const { query } = useLocation();
  const q = (query.get("q") ?? "").trim();
  const asked = query.get("type") as SearchType | null;

  // Numbers for the tabs (one search over everything we sell; single cards only when in stock, like on that page)
  const res = useQuery(`search-all-${lang}-${q}`, (db) => fetchScope(db, { search: q || " ", lang }));
  const counts = useMemo(() => {
    const c: Record<SearchType, number> = { singles: 0, graded: 0, sealed: 0, accessories: 0 };
    if (res.status === "ok") for (const p of res.data) { const k = searchTypeOf(p); if (k !== "singles" || p.stock > 0 || p.status === "preorder") c[k]++; }
    return c;
  }, [res]);
  const ready = res.status === "ok";
  // No tab chosen yet: the first one with results (Single cards if nothing was found anywhere)
  const type: SearchType = asked && SEARCH_TYPES.includes(asked) ? asked : (ready ? SEARCH_TYPES.find((k) => counts[k] > 0) : null) ?? "singles";

  const label: Record<SearchType, string> = { singles: t("nav.singles"), graded: t("nav.graded"), sealed: t("nav.sealed"), accessories: t("nav.accessories") };
  const header: ReactNode = (
    <>
      <CatalogHeader game={null} section={q ? `${t("list.searchTitleA").trim()} “${q}”` : t("list.searchTitleA").replace(/[:\s]+$/, "")} sectionTo="/search" />
      <div className="container-x pt-4">
        <nav aria-label={t("list.searchTitleA").replace(/[:\s]+$/, "")} className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-0.5">
          {/* No numbers on the tabs (the page below shows the count); tabs without results are hidden (owner, 30 Dec 2026). */}
          {SEARCH_TYPES.filter((k) => k === type || !ready || counts[k] > 0).map((k) => (
            <GameTabLink key={k} to={`/search?q=${encodeURIComponent(q)}&type=${k}`} on={type === k} label={label[k]} />
          ))}
        </nav>
      </div>
    </>
  );

  if (type === "singles") return <Singles key={`s-${q}`} search={{ q, header }} />;
  const base = listingFor(type === "graded" ? "/graded" : type === "sealed" ? "/sealed" : "/accessories", new URLSearchParams(), t)!;
  return <Listing key={`${type}-${q}`} config={{ ...base, catalogHeader: undefined, heroGame: undefined, searchHeader: header, initialSearch: q }} />;
}
