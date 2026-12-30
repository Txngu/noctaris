// Admin → Wishlist demand (owner, 30 Dec 2026; shop43.sql): what customers want, as numbers only.
// "This card is wishlisted x times" – no names, e-mails or user IDs: the database adds the wishlists up itself.
// Shop wishlist (heart button) and wanted cards in the collection are shown side by side; copies of one card
// count together and a person counts once per card.
import { useMemo, useState } from "react";
import { LuDownload, LuHeart, LuSearch, LuStar } from "react-icons/lu";
import { useQuery } from "../../../data/useQuery";
import { StateNotice } from "../../../components/ui/StateNotice";
import { button } from "../../../components/ui/Button";
import { CardImage } from "../../../components/ui/CardImage";
import { LangFlag } from "../../../components/ui/LangFlag";
import { Link } from "../../../lib/router";
import { csvCell } from "../../../lib/csv";
import { formatPrice } from "../../../lib/format";
import { cn } from "../../../lib/cn";
import { GAMES } from "../../../data/types";

type Row = {
  key: string; card_id: number | null; product_id: string | null; slug: string | null; name: string; set_name: string | null;
  card_number: string | null; game: string | null; kind: string; image: string | null; langs: string[];
  wished: number; wanted: number; wanted_qty: number; stock: number; min_price_cents: number | null; last_at: string | null;
};
type Sort = "total" | "wished" | "wanted" | "newest";

export function WishlistDemand() {
  const q = useQuery("admin-wish-demand", async (db) => {
    const { data, error } = await db.rpc("admin_wishlist_demand");
    if (error) throw new Error(/admin_wishlist_demand|function/.test(error.message) ? "Run supabase/shop43.sql first (Supabase → SQL editor)." : error.message);
    return (data ?? []) as Row[];
  }, { cache: false });
  const [search, setSearch] = useState("");
  const [game, setGame] = useState("");
  const [noStock, setNoStock] = useState(false);
  const [sort, setSort] = useState<Sort>("total");

  const rows = q.status === "ok" ? q.data : [];
  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    const out = rows.filter((r) => (!game || r.game === game) && (!noStock || r.stock === 0) &&
      (!s || `${r.name} ${r.set_name ?? ""} ${r.card_number ?? ""}`.toLowerCase().includes(s)));
    const by: Record<Sort, (a: Row, b: Row) => number> = {
      total: (a, b) => b.wished + b.wanted - (a.wished + a.wanted),
      wished: (a, b) => b.wished - a.wished,
      wanted: (a, b) => b.wanted - a.wanted,
      newest: (a, b) => (b.last_at ?? "").localeCompare(a.last_at ?? ""),
    };
    return out.sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
  }, [rows, search, game, noStock, sort]);

  const totals = useMemo(() => ({
    wishes: rows.reduce((n, r) => n + r.wished, 0),
    wants: rows.reduce((n, r) => n + r.wanted, 0),
    items: rows.length,
    missing: rows.filter((r) => r.stock === 0).length,
  }), [rows]);

  const exportCsv = () => {
    const head = ["Name", "Set", "Number", "Game", "Languages", "Wishlisted", "Wanted (people)", "Wanted (copies)", "In stock", "Our price €"];
    const lines = list.map((r) => [r.name, r.set_name, r.card_number, r.game, r.langs.join(" "), r.wished, r.wanted, r.wanted_qty, r.stock,
      r.min_price_cents != null ? (r.min_price_cents / 100).toFixed(2) : ""].map((v) => csvCell(v)).join(";"));
    const blob = new Blob(["\ufeff" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `wishlist-demand-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (q.status === "loading") return <div className="h-48 animate-pulse rounded-tile bg-sunken" aria-busy="true" />;
  if (q.status === "error") return <StateNotice kind="error" title="Wishlist demand" text={q.error} action={<button onClick={q.retry} className={button({ variant: "outline", size: "sm" })}>Try again</button>} />;
  if (q.status !== "ok") return null;

  const stat = "rounded-[10px] border border-line bg-surface px-4 py-3";
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-muted">Numbers only – which customer wished what is never shown. A person counts once per card, even with several copies on the wishlist.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className={stat}><p className="text-[12px] text-muted">On wishlists</p><p className="text-[22px] font-extrabold tabular-nums">{totals.wishes}</p></div>
        <div className={stat}><p className="text-[12px] text-muted">Wanted in collections</p><p className="text-[22px] font-extrabold tabular-nums">{totals.wants}</p></div>
        <div className={stat}><p className="text-[12px] text-muted">Different cards / products</p><p className="text-[22px] font-extrabold tabular-nums">{totals.items}</p></div>
        <div className={stat}><p className="text-[12px] text-muted">Wanted but not in stock</p><p className="text-[22px] font-extrabold tabular-nums text-sale">{totals.missing}</p></div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[14rem] flex-1">
          <span className="sr-only">Search</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, set or number" className="h-10 w-full rounded-[8px] border border-line bg-surface pl-3 pr-9 text-[14px]" />
          <LuSearch aria-hidden="true" className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        </label>
        <select aria-label="Game" value={game} onChange={(e) => setGame(e.target.value)} className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[14px]">
          <option value="">All games</option>
          {GAMES.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[14px]">
          <option value="total">Most wanted (both)</option>
          <option value="wished">Most on wishlists</option>
          <option value="wanted">Most wanted in collections</option>
          <option value="newest">Newest first</option>
        </select>
        <label className="flex items-center gap-2 text-[13.5px]">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={noStock} onChange={(e) => setNoStock(e.target.checked)} />
          Only not in stock
        </label>
        <button onClick={exportCsv} disabled={!list.length} className={cn(button({ variant: "outline", size: "sm" }), "ml-auto")}><LuDownload className="size-4" />Export CSV</button>
      </div>

      {list.length === 0 ? (
        <StateNotice kind="empty" title={rows.length ? "Nothing matches the filters" : "No wishlists yet"} text={rows.length ? "Change the search or filters." : "As soon as customers save cards, they show up here."} />
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-line bg-surface">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead className="bg-sunken/60 text-left text-[11.5px] uppercase tracking-wide text-muted">
              <tr>
                <th className="w-14 px-3 py-2"><span className="sr-only">Picture</span></th>
                <th className="px-2 py-2">Card / product</th>
                <th className="px-2 py-2">Languages wished</th>
                <th className="px-2 py-2 text-right" title="Shop wishlist (heart button)"><LuHeart className="inline size-3.5" /> Wishlisted</th>
                <th className="px-2 py-2 text-right" title="Wanted cards in the collection (people · copies)"><LuStar className="inline size-3.5" /> Wanted</th>
                <th className="px-2 py-2 text-right">In stock</th>
                <th className="px-3 py-2 text-right">Our price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((r) => {
                const to = r.slug ? `/product/${r.slug}` : r.card_id ? `/cards/card/${r.card_id}` : null;
                return (
                  <tr key={r.key} className="hover:bg-sunken/40">
                    <td className="px-3 py-2"><CardImage src={r.image} alt="" fit="contain" className="aspect-[63/88] w-10 rounded-[3px] bg-sunken" /></td>
                    <td className="px-2 py-2">
                      {to ? <Link to={to} className="font-semibold hover:text-link">{r.name}</Link> : <span className="font-semibold">{r.name}</span>}
                      <span className="block text-[12px] text-muted">{[r.set_name, r.card_number, r.game].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="px-2 py-2"><span className="flex flex-wrap gap-1">{r.langs.length ? r.langs.map((l) => <LangFlag key={l} code={l} className="rounded-[5px] bg-sunken px-1 py-0.5 text-[11px]" />) : <span className="text-faint">—</span>}</span></td>
                    <td className="px-2 py-2 text-right text-[15px] font-bold tabular-nums">{r.wished || <span className="text-faint">0</span>}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      <span className="text-[15px] font-bold">{r.wanted || <span className="text-faint">0</span>}</span>
                      {r.wanted_qty > r.wanted && <span className="block text-[11.5px] text-muted">{r.wanted_qty} copies</span>}
                    </td>
                    <td className={cn("px-2 py-2 text-right font-semibold tabular-nums", r.stock === 0 ? "text-sale" : "text-ok")}>{r.stock === 0 ? "none" : r.stock}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.min_price_cents != null ? formatPrice(r.min_price_cents, "en") : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
