import { useEffect, useState } from "react";
import { LuStar, LuArrowUp, LuArrowDown, LuEye, LuEyeOff, LuTrash2, LuPlus, LuSearch, LuLoaderCircle } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { fetchFeatured, isGold, type FeaturedCard } from "../../../data/catalog";
import { CardImage } from "../../../components/ui/CardImage";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { displaySetName, displayCardName } from "../../../lib/displayName";
import { rarityLabel } from "../../../data/jpEras";

type Hit = { id: number; name: string; names?: Record<string, string> | null; number: string | null; rarity: string | null; image_small: string | null; set: { name: string; name_noctaris?: string | null; names?: Record<string, string> | null; code?: string | null; external_id?: string | null; region: string; lang: string } };

/**
 * Cards in the first home banner slide. Position 1 = big card in the middle.
 * The banner shows the first 3 visible cards; gold cards (Hyper Rare) are never shown.
 * Without any visible pick it shows our most expensive single cards in stock from €75 (no bulk, no gold).
 */
export function Featured() {
  const [rows, setRows] = useState<FeaturedCard[] | null>(null);
  const [err, setErr] = useState("");
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => supabase && fetchFeatured(supabase, true).then(setRows).catch((e) => setErr(String(e.message ?? e)));
  useEffect(() => { load(); }, []);

  const search = async () => {
    const t = term.replace(/[%,()]/g, " ").trim();
    if (!supabase || t.length < 2) return;
    setHits(null);
    const { data, error } = await supabase
      .from("tcg_cards")
      .select("id,name,names,number,rarity,image_small,set:tcg_sets!inner(name,name_noctaris,names,code,external_id,region,lang)")
      .or(`name.ilike.%${t}%,names->>de.ilike.%${t}%,names->>fr.ilike.%${t}%,names->>en.ilike.%${t}%`)
      .not("image_small", "is", null)
      .order("id", { ascending: false })
      .limit(60);
    if (error) return setErr(error.message);
    setHits(data as unknown as Hit[]);
  };

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) return setErr(error.message);
    setErr("");
    await load();
  };
  const add = (cardId: number) => supabase && run(() => supabase!.from("featured_cards").insert({ card_id: cardId, position: (rows?.length ?? 0) + 1 }));
  const remove = (r: FeaturedCard) => supabase && run(() => supabase!.from("featured_cards").delete().eq("id", r.id));
  const toggle = (r: FeaturedCard) => supabase && run(() => supabase!.from("featured_cards").update({ visible: !r.visible }).eq("id", r.id));
  const move = async (i: number, d: -1 | 1) => {
    if (!supabase || !rows) return;
    const a = rows[i], b = rows[i + d];
    if (!a || !b) return;
    await run(() => supabase!.from("featured_cards").update({ position: i + d + 1 }).eq("id", a.id));
    await run(() => supabase!.from("featured_cards").update({ position: i + 1 }).eq("id", b.id));
  };
  const chosen = new Set(rows?.map((r) => r.card_id));
  const shown = (rows ?? []).filter((r) => r.visible && !isGold(r.card.rarity)).slice(0, 3).map((r) => r.id);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuStar className="size-6 text-link" /> Featured cards</h1>
        <p className="mt-1 text-[14px] text-muted">
          Cards in the first slide of the home banner. The first visible card is the big one in the middle; the banner shows up to 3. Gold cards (Hyper Rare) are never shown.
          With no visible card here, the banner shows your most expensive single cards in stock from €75 (no bulk, no gold).
        </p>
      </header>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}

      <section className="rounded-tile border border-line bg-surface shadow-tile">
        {!rows ? <div className="h-32 animate-pulse rounded-tile bg-sunken" /> : !rows.length ? (
          <p className="p-5 text-[14px] text-muted">No cards picked yet – the automatic selection is shown.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r, i) => (
              <li key={r.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", !r.visible && "opacity-60")}>
                <span className="w-6 text-center text-[13px] font-bold text-muted">{i + 1}</span>
                <CardImage src={r.card.image_small} alt="" fit="cover" className="h-16 w-12 shrink-0 rounded" />
                <span className="min-w-[160px] flex-1">
                  <b className="block text-[14px]">{displayCardName(r.card.name, undefined, r.card.names)}</b>
                  <span className="text-[12px] text-muted">{displaySetName(r.card.set)} · #{r.card.number} · {rarityLabel(r.card.rarity) || "—"}</span>
                  {isGold(r.card.rarity) && <span className="mt-0.5 block text-[12px] font-semibold text-sale">Gold card – not shown in the banner</span>}
                  {shown.includes(r.id) && <span className="mt-0.5 block text-[12px] font-semibold text-ok">{shown[0] === r.id ? "In the banner – middle" : "In the banner"}</span>}
                </span>
                <span className="flex items-center gap-1">
                  <button disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label="Move up" className={button({ variant: "ghost", size: "sm" })}><LuArrowUp className="size-4" /></button>
                  <button disabled={busy || i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down" className={button({ variant: "ghost", size: "sm" })}><LuArrowDown className="size-4" /></button>
                  <button disabled={busy} onClick={() => toggle(r)} aria-label={r.visible ? "Hide" : "Show"} className={button({ variant: "ghost", size: "sm" })}>{r.visible ? <LuEye className="size-4" /> : <LuEyeOff className="size-4" />}</button>
                  <button disabled={busy} onClick={() => remove(r)} aria-label="Remove" className={button({ variant: "ghost", size: "sm" })}><LuTrash2 className="size-4" /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
        <p className="text-[15px] font-bold">Add a card</p>
        <div className="mt-2 flex gap-2">
          <label className="relative flex-1">
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="Card name, e.g. Darkrai" className="h-10 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
          </label>
          <button onClick={search} className={button({ size: "sm" })}>Search</button>
        </div>
        {hits && (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {hits.map((h) => (
              <li key={h.id} className="rounded-[10px] border border-line p-2">
                <CardImage src={h.image_small} alt="" fit="cover" className="aspect-[63/88] rounded-[5px]" />
                <p className="mt-1.5 truncate text-[12.5px] font-bold">{displayCardName(h.name, undefined, h.names)}</p>
                <p className="truncate text-[11px] text-muted">{displaySetName(h.set)} · #{h.number}</p>
                <p className={cn("truncate text-[11px]", isGold(h.rarity) ? "font-semibold text-sale" : "text-muted")}>{rarityLabel(h.rarity) || "—"}{isGold(h.rarity) ? " (gold)" : ""}</p>
                <button disabled={busy || chosen.has(h.id)} onClick={() => add(h.id)} className={cn(button({ size: "sm" }), "mt-1.5 w-full")}>
                  {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuPlus className="size-4" />} {chosen.has(h.id) ? "Added" : "Add"}
                </button>
              </li>
            ))}
            {!hits.length && <li className="col-span-full text-[13px] text-muted">No card found.</li>}
          </ul>
        )}
      </section>
    </div>
  );
}
