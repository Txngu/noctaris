import { useCallback, useEffect, useState } from "react";
import { LuStar, LuEyeOff, LuEye, LuLoaderCircle } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { CardImage } from "../../../components/ui/CardImage";
import { button } from "../../../components/ui/Button";
import { formatPrice } from "../../../lib/format";

type Auto = { product_id: string; slug: string; card_id: number; name: string; image: string; set_name: string; release_date: string; price_cents: number };
type Hidden = { id: number; card_id: number; card: { name: string; image_small: string | null; set: { name: string } | null } | null };

/**
 * Home banner cards – automatic (shop32.sql): the most expensive Pokémon single in stock from each of the
 * 3 newest sets, one card per set. Nothing to maintain. "Hide" skips a card (e.g. just sold or reserved);
 * the next best card takes its place. Hidden cards can be shown again.
 */
export function Featured() {
  const [auto, setAuto] = useState<Auto[] | null>(null);
  const [hidden, setHidden] = useState<Hidden[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const a = await supabase.rpc("featured_auto", { p_limit: 6 });
    if (a.error) { setErr(/function|does not exist/i.test(a.error.message) ? "Run supabase/shop32.sql in Supabase first." : a.error.message); setAuto([]); }
    else setAuto(a.data as Auto[]);
    const h = await supabase.from("featured_cards").select("id,card_id,card:tcg_cards(name,image_small,set:tcg_sets(name))").eq("visible", false).order("id", { ascending: false });
    setHidden((h.data ?? []) as unknown as Hidden[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const hide = async (cardId: number) => {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("featured_cards").upsert({ card_id: cardId, visible: false }, { onConflict: "card_id" });
    setBusy(false);
    if (error) setErr(error.message); else void load();
  };
  const unhide = async (row: Hidden) => {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("featured_cards").delete().eq("id", row.id);
    setBusy(false);
    if (error) setErr(error.message); else void load();
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuStar className="size-6 text-link" /> Featured cards</h1>
        <p className="mt-1 text-[14px] text-muted">
          Automatic: the home banner shows the most expensive Pokémon single card you have in stock from each of the 3 newest sets
          (one card per set, newest set first, no gold cards, no bulk). Clicking a card opens its product page. It updates by itself when stock changes.
          Use “Hide” if a card should not be shown (e.g. just sold or reserved) – the next best card takes its place.
        </p>
      </header>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}

      <section className="rounded-tile border border-line bg-surface shadow-tile">
        <p className="border-b border-line px-4 py-3 text-[15px] font-bold">Shown now (first 3) and next in line</p>
        {!auto ? <div className="h-32 animate-pulse bg-sunken" /> : !auto.length ? (
          <p className="p-5 text-[14px] text-muted">No Pokémon single in stock with a picture and a set date.</p>
        ) : (
          <ul className="divide-y divide-line">
            {auto.map((a, i) => (
              <li key={a.card_id} className={i >= 3 ? "flex flex-wrap items-center gap-3 px-4 py-3 opacity-60" : "flex flex-wrap items-center gap-3 px-4 py-3"}>
                <span className="w-6 text-center text-[13px] font-bold text-muted">{i + 1}</span>
                <CardImage src={a.image} alt="" fit="cover" className="h-16 w-12 shrink-0 rounded" />
                <span className="min-w-[160px] flex-1">
                  <b className="block text-[14px]">{a.name}</b>
                  <span className="text-[12px] text-muted">{a.set_name} · {a.release_date} · {formatPrice(a.price_cents, "en")}</span>
                  <span className={i < 3 ? "mt-0.5 block text-[12px] font-semibold text-ok" : "mt-0.5 block text-[12px] text-muted"}>{i < 3 ? (i === 0 ? "In the banner – middle" : "In the banner") : "Next if one above is hidden or sold"}</span>
                </span>
                <button disabled={busy} onClick={() => void hide(a.card_id)} className={button({ variant: "outline", size: "sm" })}>
                  {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuEyeOff className="size-4" />} Hide
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-tile border border-line bg-surface shadow-tile">
        <p className="border-b border-line px-4 py-3 text-[15px] font-bold">Hidden cards ({hidden.length})</p>
        {!hidden.length ? <p className="p-5 text-[14px] text-muted">No hidden cards.</p> : (
          <ul className="divide-y divide-line">
            {hidden.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <CardImage src={h.card?.image_small ?? null} alt="" fit="cover" className="h-16 w-12 shrink-0 rounded" />
                <span className="min-w-[160px] flex-1"><b className="block text-[14px]">{h.card?.name ?? `Card ${h.card_id}`}</b><span className="text-[12px] text-muted">{h.card?.set?.name}</span></span>
                <button disabled={busy} onClick={() => void unhide(h)} className={button({ variant: "outline", size: "sm" })}><LuEye className="size-4" /> Show again</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
