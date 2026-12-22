import { useCallback, useEffect, useState } from "react";
import { LuStar, LuSearch, LuLoaderCircle, LuRotateCcw, LuPencil, LuX } from "react-icons/lu";
import { resetHeroCards } from "../../../data/heroCards";
import { supabase } from "../../../lib/supabase";
import { CardImage } from "../../../components/ui/CardImage";
import { button } from "../../../components/ui/Button";
import { formatPrice } from "../../../lib/format";
import { cn } from "../../../lib/cn";
import { ilikeOr } from "../../../shared/searchText.mjs";

type Auto = { card_id: number; name: string; image: string; set_name: string; price_cents: number };
type Slot = { position: number; card: { id: number; name: string; image_small: string | null; set: { name: string } | null } };
type Hit = { id: string; name_de: string; name_en: string | null; set_name: string | null; card_number: string | null; price_cents: number; stock: number; card_id: number; card_image: string | null; images: string[] | null };

/**
 * Home banner: 3 slots. By default every slot is automatic – the most expensive Pokémon single in stock from
 * each of the newest sets. "Change" puts any card you sell into that slot (search); "Automatic" gives it back.
 */
export function Featured() {
  const [auto, setAuto] = useState<Auto[]>([]);
  const [slots, setSlots] = useState<Map<number, Slot>>(new Map());
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const a = await supabase.rpc("featured_auto", { p_limit: 6 });
    if (a.error) setErr(/function|does not exist/i.test(a.error.message) ? "Run supabase/shop32.sql and shop34.sql in Supabase first." : a.error.message);
    else setAuto(a.data as Auto[]);
    const s = await supabase.from("featured_slots").select("position,card:tcg_cards(id,name,image_small,set:tcg_sets(name))");
    if (s.error) setErr("Run supabase/shop34.sql in Supabase first.");
    setSlots(new Map(((s.data ?? []) as unknown as Slot[]).map((x) => [x.position, x])));
  }, []);
  useEffect(() => { void load(); }, [load]);

  // what the banner shows now: own card in the slot, otherwise the next automatic one
  const own = new Set([...slots.values()].map((x) => x.card.id));
  const queue = auto.filter((a) => !own.has(a.card_id));
  const shown = [1, 2, 3].map((pos) => {
    const o = slots.get(pos);
    if (o) return { pos, own: true, name: o.card.name, image: o.card.image_small, sub: o.card.set?.name ?? "" };
    const a = queue.shift();
    return a ? { pos, own: false, name: a.name, image: a.image, sub: `${a.set_name} · ${formatPrice(a.price_cents, "en")}` } : { pos, own: false, name: "—", image: null, sub: "No card in stock" };
  });

  const search = async () => {
    const t = term.replace(/[%,()*]/g, " ").trim();
    if (!supabase || t.length < 2) return;
    setHits(null);
    const { data, error } = await supabase.from("product_cards")
      .select("id,name_de,name_en,set_name,card_number,price_cents,stock,card_id,card_image,images")
      .in("kind", ["single", "graded"]).neq("status", "draft").not("card_id", "is", null)
      .or(ilikeOr(["name_de", "name_en", "set_name"], t))
      .order("stock", { ascending: false }).order("price_cents", { ascending: false }).limit(48);
    if (error) return setErr(error.message);
    setHits(data as unknown as Hit[]);
  };
  const put = async (pos: number, cardId: number) => {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("featured_slots").upsert({ position: pos, card_id: cardId, updated_at: new Date().toISOString() }, { onConflict: "position" });
    setBusy(false);
    if (error) return setErr(error.message);
    resetHeroCards(); // the home banner on this device loads the new pick (other visitors: the slot fingerprint changed)
    setEditing(null); setHits(null); setTerm(""); void load();
  };
  const reset = async (pos: number) => {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("featured_slots").delete().eq("position", pos);
    setBusy(false);
    if (error) setErr(error.message); else { resetHeroCards(); void load(); }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuStar className="size-6 text-link" /> Featured cards</h1>
        <p className="mt-1 text-[14px] text-muted">
          The 3 cards of the home banner. <b>Automatic</b>: the most expensive Pokémon single in stock from each of the newest sets (no gold, no bulk) – it updates by itself.
          To show another card in a slot, click <b>Change</b> and search for it. <b>Automatic</b> gives the slot back.
        </p>
      </header>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}

      <ul className="grid gap-3 md:grid-cols-3">
        {shown.map((s) => (
          <li key={s.pos} className={cn("rounded-tile border bg-surface p-3 shadow-tile", editing === s.pos ? "border-brand" : "border-line")}>
            <p className="flex items-center justify-between text-[12px] font-bold uppercase tracking-wide text-muted">
              <span>{s.pos === 1 ? "Slot 1 – middle" : `Slot ${s.pos}`}</span>
              <span className={s.own ? "text-link" : "text-ok"}>{s.own ? "Your choice" : "Automatic"}</span>
            </p>
            <div className="mt-2 flex gap-3">
              <CardImage src={s.image} alt="" fit="cover" className="h-24 w-[68px] shrink-0 rounded" />
              <span className="min-w-0"><b className="block text-[14px] leading-snug">{s.name}</b><span className="text-[12px] text-muted">{s.sub}</span></span>
            </div>
            <div className="mt-3 flex gap-2">
              <button disabled={busy} onClick={() => { setEditing(editing === s.pos ? null : s.pos); setHits(null); }} className={button({ variant: "outline", size: "sm" })}>
                {editing === s.pos ? <LuX className="size-4" /> : <LuPencil className="size-4" />} {editing === s.pos ? "Cancel" : "Change"}
              </button>
              {s.own && <button disabled={busy} onClick={() => void reset(s.pos)} className={button({ variant: "ghost", size: "sm" })}><LuRotateCcw className="size-4" /> Automatic</button>}
            </div>
          </li>
        ))}
      </ul>

      {editing && (
        <section className="rounded-tile border border-brand/40 bg-surface p-5 shadow-tile">
          <p className="text-[15px] font-bold">Card for slot {editing}</p>
          <div className="mt-2 flex gap-2">
            <label className="relative flex-1">
              <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void search()} placeholder="Card or set, e.g. Lugia, 30th Celebration" className="h-10 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
            </label>
            <button onClick={() => void search()} className={button({ size: "sm" })}>Search</button>
          </div>
          {hits === null && term.length >= 2 && busy && <LuLoaderCircle className="mt-3 size-5 animate-spin" />}
          {hits && (
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {hits.map((h) => (
                <li key={h.id}>
                  <button disabled={busy} onClick={() => void put(editing, h.card_id)} className="w-full rounded-[10px] border border-line p-2 text-left transition hover:border-brand">
                    <CardImage src={h.card_image ?? h.images?.[0] ?? null} alt="" fit="cover" className="aspect-[63/88] rounded-[5px]" />
                    <p className="mt-1.5 truncate text-[12.5px] font-bold">{h.name_en ?? h.name_de}</p>
                    <p className="truncate text-[11px] text-muted">{h.set_name}{h.card_number ? ` · #${h.card_number}` : ""}</p>
                    <p className="text-[11.5px]"><b>{formatPrice(h.price_cents, "en")}</b> <span className={h.stock > 0 ? "text-ok" : "text-sale"}>{h.stock > 0 ? `${h.stock} in stock` : "sold out"}</span></p>
                  </button>
                </li>
              ))}
              {!hits.length && <li className="col-span-full text-[13px] text-muted">No card found.</li>}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
