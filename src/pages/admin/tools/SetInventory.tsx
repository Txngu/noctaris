// Admin: inventory by TCG → set → card. Shows every card of a set (from the card database) with our stock,
// so the owner sees what is in stock and what is missing. +/- and "add" go through database functions:
// stock never goes below 0, the same card/language/condition is never created twice, and every change is logged.
import { useEffect, useMemo, useState } from "react";
import { LuChevronDown, LuChevronRight, LuMinus, LuPlus, LuSearch, LuPencil, LuLoaderCircle, LuPackagePlus } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate, useLocation } from "../../../lib/router";
import { formatPrice } from "../../../lib/format";
import { CONDITIONS } from "../../../data/types";
import { LangFlag, cardLanguages } from "../../../components/ui/LangFlag";
import { CardImage } from "../../../components/ui/CardImage";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { displaySetName } from "../../../lib/displayName";
import { displayCardName, hasCJK } from "../../../lib/displayName";
import { rarityLabel } from "../../../data/jpEras";
import { matchesSearch } from "../../../shared/searchText.mjs";

const GAMES = ["pokemon", "onepiece", "magic", "yugioh", "riftbound"] as const;
const GAME_LABEL: Record<string, string> = { pokemon: "Pokémon", onepiece: "One Piece", magic: "Magic", yugioh: "Yu-Gi-Oh!", lorcana: "Lorcana", digimon: "Digimon", riftbound: "Riftbound" };

type SetRow = { set_id: number; name: string; name_noctaris: string | null; code: string | null; region: string; lang: string; release_date: string | null; logo_url: string | null; cards: number; cards_listed: number; cards_in_stock: number; units: number };
type Prod = { id: string; sku: string | null; kind: string; language: string | null; condition: string | null; variant: string | null; grader: string | null; grade: string | null; stock: number; status: string; price_cents: number };
type CardRow = { card_id: number; number: string | null; name: string; names?: Record<string, string> | null; rarity: string | null; image_small: string | null; products: Prod[] };
type Filter = "all" | "stock" | "missing";

/** Keep game / set / filters in the address, so "Edit" and back returns to the same place. */
function useParams() {
  const { query } = useLocation();
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(query);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    p.set("tab", "setstock");
    navigate(`/admin?${p.toString()}`);
  };
  return { query, set };
}

export function SetInventory() {
  const { query, set } = useParams();
  const game = query.get("game") ?? "pokemon";
  const open = Number(query.get("set") ?? 0) || null;
  const [sets, setSets] = useState<SetRow[] | null>(null);
  const [err, setErr] = useState("");
  const [sq, setSq] = useState("");
  const [onlyStock, setOnlyStock] = useState(false);

  const loadSets = async () => {
    if (!supabase) return;
    setErr("");
    const { data, error } = await supabase.rpc("admin_inventory_sets", { p_game: game });
    if (error) return setErr(/function|schema cache/i.test(error.message) ? "Please run shop9.sql in Supabase first." : error.message);
    setSets(data as SetRow[]);
  };
  useEffect(() => { setSets(null); loadSets(); }, [game]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const s = sq.trim().toLowerCase();
    return (sets ?? []).filter((x) => (!onlyStock || x.cards_in_stock > 0) && (!s || matchesSearch([x.name, x.name_noctaris ?? "", x.code ?? ""], s)));
  }, [sets, sq, onlyStock]);

  const totals = useMemo(() => (sets ?? []).reduce((a, x) => ({ inStock: a.inStock + x.cards_in_stock, units: a.units + x.units }), { inStock: 0, units: 0 }), [sets]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[22px] font-extrabold tracking-tight">Inventory by set</h1>
        <p className="text-[13.5px] text-muted">Choose a game, open a set and see every card – what we have and what is missing.</p>
      </div>

      <div role="tablist" aria-label="Game" className="flex flex-wrap gap-1.5">
        {GAMES.map((g) => (
          <button key={g} role="tab" aria-selected={g === game} onClick={() => set({ game: g, set: null, q: null, f: null })}
            className={cn("rounded-full border px-3.5 py-1.5 text-[13px] font-semibold", g === game ? "border-brand bg-brand text-white" : "border-line bg-surface hover:border-brand")}>
            {GAME_LABEL[g]}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search sets</span>
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={sq} onChange={(e) => setSq(e.target.value)} placeholder="Search set name or code" className="h-10 w-full rounded-[10px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
        </label>
        <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} className="size-4 accent-brand" /> Only sets with stock</label>
        {sets && <span className="text-[13px] text-muted">{sets.length} sets · {totals.inStock} cards in stock · {totals.units} copies</span>}
      </div>

      {err && <p className="rounded-[10px] bg-sale/10 p-3 text-[14px] text-sale">{err}</p>}
      {!sets && !err && <div className="h-40 animate-pulse rounded-tile bg-sunken" />}
      {sets && !shown.length && <p className="rounded-[10px] bg-sunken p-6 text-center text-[14px] text-muted">No sets found.</p>}

      <ul className="divide-y divide-line overflow-hidden rounded-tile border border-line bg-surface">
        {shown.map((s) => {
          const isOpen = open === s.set_id;
          const pct = s.cards ? Math.round((s.cards_in_stock / s.cards) * 100) : 0;
          return (
            <li key={s.set_id}>
              <button onClick={() => set({ set: isOpen ? null : String(s.set_id), q: null, f: null })} aria-expanded={isOpen}
                className={cn("flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-sunken/60", isOpen && "bg-sunken/60")}>
                {isOpen ? <LuChevronDown className="size-4 shrink-0" /> : <LuChevronRight className="size-4 shrink-0 text-faint" />}
                <span className="grid h-8 w-16 shrink-0 place-items-center">{s.logo_url ? <img src={s.logo_url} alt="" loading="lazy" className="max-h-8 max-w-16 object-contain" /> : null}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-bold">{displaySetName(s)}</span>
                  <span className="flex items-center gap-2 text-[12px] text-muted">
                    {s.code && <span className="font-mono">{s.code}</span>}
                    <LangFlag code={s.lang} className="rounded bg-sunken px-1 text-[10.5px]" />
                    {s.release_date && <span>{s.release_date.slice(0, 4)}</span>}
                  </span>
                </span>
                <span className="hidden w-40 sm:block">
                  <span className="block h-1.5 overflow-hidden rounded-full bg-sunken"><span className="block h-full bg-ok" style={{ width: `${pct}%` }} /></span>
                </span>
                <span className="w-[120px] shrink-0 text-right text-[13px]"><b>{s.cards_in_stock}</b><span className="text-muted"> / {s.cards} in stock</span></span>
                <span className="hidden w-[80px] shrink-0 text-right text-[13px] text-muted md:block">{s.units} copies</span>
              </button>
              {isOpen && <SetCards setRow={s} onChanged={loadSets} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SetCards({ setRow, onChanged }: { setRow: SetRow; onChanged: () => void }) {
  const { query, set } = useParams();
  const q = query.get("q") ?? "";
  const f = (query.get("f") ?? "all") as Filter;
  const [search, setSearch] = useState(q);
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState<number | null>(null);

  const load = async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("admin_inventory_cards", { p_set: setRow.set_id });
    if (error) return setErr(error.message);
    const rows = data as CardRow[];
    setCards(rows);
    // English names for Japanese/Asian cards (the function returns only the original name)
    const ids = rows.filter((r) => hasCJK(r.name)).map((r) => r.card_id);
    if (!ids.length) return;
    const { data: ns } = await supabase.from("tcg_cards").select("id,names").in("id", ids.slice(0, 1000));
    const m = new Map(((ns ?? []) as { id: number; names: Record<string, string> | null }[]).map((x) => [x.id, x.names]));
    setCards(rows.map((r) => ({ ...r, names: m.get(r.card_id) ?? null })));
  };
  useEffect(() => { load(); }, [setRow.set_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const id = setTimeout(() => search !== q && set({ q: search || null }), 300); return () => clearTimeout(id); }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const inStock = (c: CardRow) => c.products.some((p) => p.stock > 0);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (cards ?? []).filter((c) => (f === "all" || (f === "stock" ? inStock(c) : !inStock(c))) && (!s || matchesSearch(c.name, s) || (c.number ?? "").toLowerCase() === s || (c.number ?? "").toLowerCase().startsWith(s)));
  }, [cards, q, f]);
  const counts = useMemo(() => ({ all: cards?.length ?? 0, stock: (cards ?? []).filter(inStock).length, missing: (cards ?? []).filter((c) => !inStock(c)).length }), [cards]);

  const adjust = async (p: Prod, delta: number) => {
    if (!supabase || p.stock + delta < 0) return;
    setBusy(p.id);
    setErr("");
    const { data, error } = await supabase.rpc("admin_adjust_stock", { p_product: p.id, p_delta: delta });
    setBusy(null);
    if (error) return setErr(error.message === "stock below 0" ? "Stock cannot go below 0." : error.message);
    setCards((cs) => cs?.map((c) => ({ ...c, products: c.products.map((x) => (x.id === p.id ? { ...x, stock: data as number } : x)) })) ?? null);
    onChanged();
  };

  const edit = (p: Prod) => {
    const back = `/admin?${new URLSearchParams(query).toString()}`;
    navigate(`/admin?tab=products&open=${p.id}&back=${encodeURIComponent(back)}`);
  };

  return (
    <div className="border-t border-line bg-page px-3 pb-4 pt-3 sm:px-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Show" className="flex rounded-[10px] border border-line bg-surface p-0.5">
          {(["all", "stock", "missing"] as Filter[]).map((k) => (
            <button key={k} role="tab" aria-selected={f === k} onClick={() => set({ f: k === "all" ? null : k })}
              className={cn("rounded-[8px] px-3 py-1.5 text-[13px] font-semibold", f === k ? "bg-tint text-tint-ink" : "text-muted hover:text-ink")}>
              {k === "all" ? "All" : k === "stock" ? "In stock" : "Missing"} <span className="text-faint">{counts[k]}</span>
            </button>
          ))}
        </div>
        <label className="relative min-w-[200px] flex-1">
          <span className="sr-only">Search cards</span>
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Card name or number" className="h-9 w-full rounded-[10px] border border-line bg-surface pl-9 pr-3 text-[13.5px]" />
        </label>
      </div>
      {err && <p className="mb-2 rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale">{err}</p>}
      {!cards && !err && <p className="flex items-center gap-2 py-6 text-[13px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Loading cards…</p>}
      {cards && !cards.length && <p className="py-6 text-center text-[13px] text-muted">The card database has no cards for this set yet.</p>}
      {cards && cards.length > 0 && !shown.length && <p className="py-6 text-center text-[13px] text-muted">No cards match.</p>}

      <ul className="space-y-1.5">
        {shown.map((c) => {
          const has = inStock(c);
          return (
            <li key={c.card_id} className="rounded-[10px] border border-line bg-surface p-2">
              <div className="flex items-start gap-3">
                <CardImage src={c.image_small} alt="" fit="cover" className="h-[56px] w-10 shrink-0 rounded-[3px]" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-[14px]">
                    <span className="font-mono text-[12px] text-muted">#{c.number ?? "–"}</span>
                    <b className="truncate">{displayCardName(c.name, undefined, c.names)}</b>
                    {c.rarity && <span className="text-[12px] text-faint">{rarityLabel(c.rarity)}</span>}
                    <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[11.5px] font-semibold", has ? "bg-ok/12 text-ok" : c.products.length ? "bg-low/15 text-low" : "bg-sunken text-muted")}>
                      {has ? "In stock" : c.products.length ? "Sold out" : "Not in shop"}
                    </span>
                  </p>
                  {c.products.length > 0 && (
                    <ul className="mt-1.5 space-y-1">
                      {c.products.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                          <LangFlag code={p.language} className="rounded bg-sunken px-1 text-[10.5px]" />
                          <span className="min-w-9 whitespace-nowrap font-semibold">{p.kind === "graded" ? `${p.grader ?? ""} ${p.grade ?? ""}` : p.condition ?? "–"}</span>
                          {p.variant && <span className="text-muted">{p.variant}</span>}
                          <span className="text-muted">{formatPrice(p.price_cents, "de")}</span>
                          {p.status !== "active" && <span className="rounded bg-sunken px-1.5 text-[11px] text-muted">{p.status}</span>}
                          <span className="ml-auto flex items-center gap-1">
                            <button aria-label="Remove one" disabled={busy === p.id || p.stock <= 0} onClick={() => adjust(p, -1)} className="grid size-7 place-items-center rounded-[7px] border border-line hover:border-brand disabled:opacity-40"><LuMinus className="size-3.5" /></button>
                            <span className={cn("w-8 text-center font-bold tabular-nums", p.stock === 0 && "text-sale")}>{busy === p.id ? "…" : p.stock}</span>
                            <button aria-label="Add one" disabled={busy === p.id} onClick={() => adjust(p, 1)} className="grid size-7 place-items-center rounded-[7px] border border-line hover:border-brand disabled:opacity-40"><LuPlus className="size-3.5" /></button>
                            <button aria-label="Edit product" onClick={() => edit(p)} className="ml-1 grid size-7 place-items-center rounded-[7px] text-muted hover:bg-sunken hover:text-ink"><LuPencil className="size-3.5" /></button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {adding === c.card_id ? (
                    <AddStock card={c} setRow={setRow} onCancel={() => setAdding(null)} onDone={() => { setAdding(null); load(); onChanged(); }} />
                  ) : (
                    <button onClick={() => setAdding(c.card_id)} className="mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-link hover:underline">
                      <LuPackagePlus className="size-3.5" /> {c.products.length ? "Add another language / condition" : "Add to stock"}
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AddStock({ card, setRow, onCancel, onDone }: { card: CardRow; setRow: SetRow; onCancel: () => void; onDone: () => void }) {
  const { query } = useLocation();
  const langs = cardLanguages(query.get("game") ?? "pokemon", setRow.region, setRow.lang);
  const [lang, setLang] = useState(setRow.lang || langs[0] || "en");
  const [cond, setCond] = useState("NM");
  const [variant, setVariant] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const exists = card.products.find((p) => p.kind === "single" && (p.language ?? "") === lang && (p.condition ?? "") === cond && (p.variant ?? "") === variant.trim());

  const save = async () => {
    if (!supabase) return;
    const cents = Math.round(Number(price.replace(",", ".")) * 100);
    const n = Number(qty);
    if (!exists && (!Number.isFinite(cents) || cents <= 0)) return setErr("Enter a price.");
    if (!Number.isInteger(n) || n < 1) return setErr("Quantity must be at least 1.");
    setBusy(true);
    setErr("");
    const { error } = await supabase.rpc("admin_add_card_stock", {
      p_card: card.card_id, p_lang: lang, p_condition: cond, p_variant: variant, p_price: price.trim() ? cents : null, p_qty: n,
    });
    setBusy(false);
    if (error) return setErr(error.message);
    onDone();
  };

  const field = "h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]";
  return (
    <div className="mt-2 rounded-[10px] bg-sunken/70 p-2.5">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11.5px] font-semibold text-muted">Language<br />
          <select value={lang} onChange={(e) => setLang(e.target.value)} className={field}>{[...new Set([lang, ...langs])].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}</select>
        </label>
        <label className="text-[11.5px] font-semibold text-muted">Condition<br />
          <select value={cond} onChange={(e) => setCond(e.target.value)} className={field}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="text-[11.5px] font-semibold text-muted">Variant (optional)<br />
          <input value={variant} onChange={(e) => setVariant(e.target.value)} placeholder="e.g. Reverse Holo" className={cn(field, "w-36")} />
        </label>
        <label className="text-[11.5px] font-semibold text-muted">Price €{exists ? " (optional)" : ""}<br />
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={exists ? (exists.price_cents / 100).toFixed(2) : "0.00"} className={cn(field, "w-24")} />
        </label>
        <label className="text-[11.5px] font-semibold text-muted">Qty<br />
          <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" className={cn(field, "w-16")} />
        </label>
        <button disabled={busy} onClick={save} className={button({ size: "sm" })}>{busy ? "Saving…" : exists ? "Add to existing" : "Create"}</button>
        <button onClick={onCancel} className={button({ variant: "ghost", size: "sm" })}>Cancel</button>
      </div>
      {exists && <p className="mt-1.5 text-[12px] text-muted">This card already exists in {lang.toUpperCase()} · {cond} – the quantity is added to it (no second record).</p>}
      {err && <p className="mt-1.5 text-[12px] text-sale">{err}</p>}
    </div>
  );
}
