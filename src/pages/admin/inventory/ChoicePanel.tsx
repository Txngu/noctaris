import { useEffect, useState } from "react";
import { LuCheck, LuTriangleAlert, LuPlus, LuUnlink, LuImageOff } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { formatPrice } from "../../../lib/format";
import { cn } from "../../../lib/cn";
import { displayCardName } from "../../../lib/displayName";
import { productName, type DbCard, type DbSet, type Item, type ShopProduct } from "./model";

/**
 * Import → "choose" made visual (owner, 30 Dec 2026: "I can not tell from the SKU what card it is").
 * Shows the Excel row next to the possible shop products / cards, with pictures, and marks every
 * field green (same as the Excel) or orange (different). Clicking a tile is the choice.
 */

const eur = (c: number | null | undefined) => (c == null ? "—" : formatPrice(c, "de"));
const fold = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const numCore = (s: unknown) => {
  const t = String(s ?? "").split("/")[0].replace(/^#/, "").replace(/\s/g, "").toUpperCase();
  const m = /^([A-Z]*?)0*(\d+)([A-Z]*)$/.exec(t);
  return m ? `${m[1]}${m[2]}${m[3]}` : t;
};

// Card pictures for shop products, fetched once per card id (only the few shown in a panel).
const imgCache = new Map<number, string | null>();
function useCardImages(ids: number[]) {
  const key = ids.join(",");
  const [, bump] = useState(0);
  useEffect(() => {
    const need = ids.filter((id) => !imgCache.has(id));
    if (!need.length) return;
    let live = true;
    void supabase.from("tcg_cards").select("id,image_small").in("id", need).then(({ data }) => {
      for (const id of need) imgCache.set(id, null);
      for (const r of (data ?? []) as { id: number; image_small: string | null }[]) imgCache.set(r.id, r.image_small);
      if (live) bump((n) => n + 1);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (id: number | null | undefined) => (id ? imgCache.get(id) ?? null : null);
}

function Thumb({ src, big }: { src: string | null | undefined; big?: boolean }) {
  const cls = big ? "h-[120px] w-[86px]" : "h-[96px] w-[69px]";
  return src
    ? <img src={src} alt="" loading="lazy" className={cn(cls, "shrink-0 rounded-[5px] bg-sunken object-contain")} />
    : <span className={cn(cls, "grid shrink-0 place-items-center rounded-[5px] bg-sunken text-faint")}><LuImageOff className="size-5" aria-label="No picture" /></span>;
}

/** One field: green when it matches the Excel row, orange when not. */
function Field({ label, value, same }: { label: string; value: string; same: boolean | null }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11.5px]",
      same === null ? "bg-sunken text-muted" : same ? "bg-ok/10 text-ok" : "bg-low/15 text-low")}>
      {same === false ? <LuTriangleAlert className="size-3" aria-hidden="true" /> : same ? <LuCheck className="size-3" aria-hidden="true" /> : null}
      <span className="text-muted">{label}</span> <b className="font-semibold">{value || "—"}</b>
    </span>
  );
}

export function ExcelSide({ it, card, sets, price }: { it: Item; card: DbCard | null; sets: DbSet[]; price: number | null }) {
  const set = card ? sets.find((s) => s.id === card.set_id) : null;
  return (
    <div className="flex gap-3 rounded-[10px] border border-brand/30 bg-brand/5 p-3">
      <Thumb src={card?.image_small} big />
      <div className="min-w-0 text-[12.5px]">
        <p className="text-[11px] font-bold uppercase tracking-wide text-link">Your Excel · {it.sheet} row {it.rowNo}</p>
        <p className="mt-0.5 text-[15px] font-bold">{productName(it) || "—"}</p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {it.setCode || it.setName ? <Field label="Set" value={[it.setName, it.setCode].filter(Boolean).join(" · ")} same={null} /> : null}
          {it.number ? <Field label="#" value={it.number} same={null} /> : null}
          {it.language ? <Field label="Language" value={it.language} same={null} /> : null}
          {it.condition ? <Field label="Cond." value={it.condition} same={null} /> : null}
          {it.rarity ? <Field label="Rarity" value={it.rarity} same={null} /> : null}
          {it.variant ? <Field label="Variant" value={it.variant} same={null} /> : null}
          {it.grader ? <Field label="Grading" value={[it.grader, it.grade].filter(Boolean).join(" ")} same={null} /> : null}
          {it.cert ? <Field label="Cert" value={it.cert} same={null} /> : null}
          <Field label="Qty" value={String(it.qty ?? "—")} same={null} />
          <Field label="Price" value={eur(price)} same={null} />
        </div>
        {set && <p className="mt-1 text-[11.5px] text-muted">Card picture: {set.name} #{card?.number}</p>}
        {it.sku && <p className="mt-1 font-mono text-[11px] text-faint">{it.sku}</p>}
      </div>
    </div>
  );
}

/** Pick the shop product this Excel row belongs to – tiles with picture and field-by-field comparison. */
export function ProductChoice({ it, products, chosen, allowNew, price, onPick }: {
  it: Item; products: ShopProduct[]; chosen: string | null; allowNew: boolean; price: number | null; onPick: (id: string | null) => void;
}) {
  const img = useCardImages(products.map((p) => p.card_id).filter((x): x is number => !!x));
  return (
    <div>
      <p className="mb-2 text-[12.5px] font-semibold">Which shop product is this? Click the right one.</p>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {products.map((p) => {
          const lang = p.card_language ?? p.product_language ?? "";
          const on = chosen === p.id;
          return (
            <button key={p.id} type="button" onClick={() => onPick(p.id)} aria-pressed={on}
              className={cn("flex gap-3 rounded-[10px] border-2 bg-surface p-2.5 text-left transition hover:border-brand/50", on ? "border-brand ring-4 ring-brand/10" : "border-line")}>
              <Thumb src={p.images?.[0] ?? img(p.card_id)} />
              <span className="min-w-0 text-[12.5px]">
                <span className="flex items-center gap-1.5">
                  {on && <LuCheck className="size-4 shrink-0 text-brand" aria-hidden="true" />}
                  <b className="line-clamp-2 text-[13.5px]">{p.name_de}</b>
                </span>
                <span className="mt-1 flex flex-wrap gap-1">
                  <Field label="Name" value="" same={fold(p.name_de) === fold(productName(it)) || fold(p.name_de).includes(fold(it.name))} />
                  {(it.setCode || p.set_code) && <Field label="Set" value={p.set_code ?? ""} same={fold(p.set_code) === fold(it.setCode)} />}
                  {(it.number || p.card_number) && <Field label="#" value={p.card_number ?? ""} same={numCore(p.card_number) === numCore(it.number)} />}
                  {(it.language || lang) && <Field label="Lang" value={lang} same={fold(lang) === fold(it.language)} />}
                  {(it.condition || p.condition) && <Field label="Cond." value={p.condition ?? ""} same={fold(p.condition) === fold(it.condition)} />}
                  {(it.variant || p.variant) && <Field label="Variant" value={p.variant ?? ""} same={fold(p.variant) === fold(it.variant)} />}
                  {(it.grader || p.grader) && <Field label="Grading" value={p.grader ?? ""} same={fold(p.grader) === fold(it.grader)} />}
                  {it.cert && <Field label="Cert" value={p.cert_number ?? ""} same={fold(p.cert_number) === fold(it.cert)} />}
                  <Field label="Price" value={eur(p.price_cents)} same={price == null ? null : p.price_cents === price} />
                  <Field label="Stock" value={String(p.stock)} same={null} />
                </span>
                <span className="mt-1 block text-[11px] text-faint">
                  {p.status !== "active" ? `${p.status} · ` : ""}{p.created_at ? `added ${new Date(p.created_at).toLocaleDateString("de-LU")} · ` : ""}<span className="font-mono">{p.sku ?? "no SKU"}</span>
                </span>
              </span>
            </button>
          );
        })}
        {allowNew && (
          <button type="button" onClick={() => onPick("new")} aria-pressed={chosen === "new"}
            className={cn("flex min-h-[110px] flex-col items-center justify-center gap-1 rounded-[10px] border-2 border-dashed p-3 text-[13px] font-semibold", chosen === "new" ? "border-brand bg-brand/5 text-brand" : "border-line text-muted hover:border-brand/50")}>
            <LuPlus className="size-5" aria-hidden="true" /> None of these – new product
          </button>
        )}
      </div>
    </div>
  );
}

/** Pick the card in the card database (for the picture and the card page). */
export function CardChoice({ cards, sets, chosen, onPick }: { cards: DbCard[]; sets: DbSet[]; chosen: number | null; onPick: (id: number | null) => void }) {
  return (
    <div>
      <p className="mb-2 text-[12.5px] font-semibold">Which card is it? (gives the product its picture and card page)</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
        {cards.slice(0, 18).map((c) => {
          const set = sets.find((s) => s.id === c.set_id);
          const on = chosen === c.id;
          return (
            <button key={c.id} type="button" onClick={() => onPick(c.id)} aria-pressed={on}
              className={cn("flex flex-col items-center gap-1 rounded-[10px] border-2 bg-surface p-2 text-center text-[11.5px] transition hover:border-brand/50", on ? "border-brand ring-4 ring-brand/10" : "border-line")}>
              <Thumb src={c.image_small} big />
              <b className="line-clamp-1 text-[12px]">{displayCardName(c.name, undefined, c.names)}</b>
              <span className="text-muted">#{c.number}{c.rarity ? ` · ${c.rarity}` : ""}</span>
              <span className="line-clamp-1 text-faint">{set ? `${set.name} (${set.lang?.toUpperCase()})` : ""}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => onPick(null)} aria-pressed={chosen === null}
          className={cn("flex flex-col items-center justify-center gap-1 rounded-[10px] border-2 border-dashed p-2 text-[12px] font-semibold", chosen === null ? "border-brand text-brand" : "border-line text-muted hover:border-brand/50")}>
          <LuUnlink className="size-5" aria-hidden="true" /> No card link
        </button>
      </div>
      {cards.length > 18 && <p className="mt-1 text-[11.5px] text-muted">{cards.length - 18} more possible cards not shown – check set and number in your Excel.</p>}
    </div>
  );
}
