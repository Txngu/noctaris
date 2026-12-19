// Card-style tiles shared by Single cards and Graded cards (same look on both pages, owner 19 Dec 2026).
import { useState } from "react";
import { LuShoppingCart, LuHeart, LuCheck } from "react-icons/lu";
import { useI18n, pick } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useStore } from "../../lib/store";
import { formatPrice } from "../../lib/format";
import { productImage, canBuy, type Product } from "../../data/types";
import { LangFlag } from "../ui/LangFlag";
import { FinishBadge, FinishSheen, finishOf } from "../ui/Finish";
import { term } from "../../data/terms";
import { CardImage } from "../ui/CardImage";
import { cn } from "../../lib/cn";

function useSingleActions(p: Product) {
  const { addToCart, toggleWish, isWished, cart } = useStore();
  const [added, setAdded] = useState(false);
  const inCart = cart.find((l) => l.productId === p.id)?.qty ?? 0;
  const ok = canBuy(p) && inCart < p.stock;
  return {
    added, ok, wished: isWished(p.id), toggleWish: () => toggleWish(p.id),
    add: () => { addToCart(p.id); setAdded(true); window.setTimeout(() => setAdded(false), 1500); },
  };
}

function Chips({ p }: { p: Product }) {
  return (
    <span className="flex flex-wrap gap-1">
      {p.condition && <span className="rounded-[5px] bg-ok/12 px-1.5 py-0.5 text-[11px] font-bold text-ok">{p.condition}</span>}
      {p.card_language && <LangFlag code={p.card_language} className="rounded-[5px] bg-sunken px-1.5 py-0.5 text-[11px] text-muted" />}
      {p.grader && <span className="rounded-[5px] bg-tint px-1.5 py-0.5 text-[11px] font-bold text-tint-ink">{p.grader} {p.grade}</span>}
      {p.variant && <FinishBadge finish={finishOf(p.variant)} label={finishOf(p.variant) ? null : p.variant} />}
    </span>
  );
}

export function SingleTile({ p }: { p: Product }) {
  const { t, lang } = useI18n();
  const a = useSingleActions(p);
  const name = pick(p, "name", lang);
  return (
    <article className="group relative flex w-full min-w-0 flex-col rounded-tile border border-line bg-surface p-2.5 shadow-tile transition hover:shadow-pop">
      <button onClick={a.toggleWish} aria-pressed={a.wished} aria-label={a.wished ? t("product.wishRemove") : t("product.wishAdd")} className="absolute right-2 top-2 z-10 grid size-8 place-items-center rounded-full bg-surface/90 hover:bg-surface">
        <LuHeart className={cn("size-[17px]", a.wished && "fill-brand text-link")} />
      </button>
      <Link to={`/produkt/${p.slug}`} tabIndex={-1} aria-hidden="true">
        <span className="relative block overflow-hidden rounded-[4.5%/3.2%] transition-transform duration-300 group-hover:-translate-y-0.5">
          <CardImage src={productImage(p)} alt="" fit="cover" className="aspect-[63/88]" />
          <FinishSheen finish={finishOf(p.variant)} />
        </span>
      </Link>
      <div className="mt-2.5 flex flex-1 flex-col px-0.5">
        <h3 className="line-clamp-1 text-[13.5px] font-bold"><Link to={`/produkt/${p.slug}`} className="after:absolute after:inset-0 hover:text-link">{name}{p.card_number ? ` (${p.card_number})` : ""}</Link></h3>
        <p className="line-clamp-1 text-[12px] text-muted">{p.set_name ?? " "}</p>
        <p className="line-clamp-1 text-[12px] text-faint">{p.kind === "graded" ? (p.cert_number ? `Cert #${p.cert_number}` : " ") : term("rarity", p.rarity, lang, p.game) ?? " "}</p>
        <div className="mt-1.5"><Chips p={p} /></div>
        <div className="mt-auto flex items-end justify-between pt-2">
          <span className="min-w-0 truncate text-[16px] font-extrabold tracking-tight">{formatPrice(p.price_cents, lang)}</span>
          <button onClick={a.add} disabled={!a.ok} aria-label={`${t("product.addToCart")}: ${name}`} className={cn("relative z-10 grid size-9 place-items-center rounded-[8px] transition disabled:bg-line disabled:text-faint", a.added ? "bg-ok text-white" : "bg-accent text-on-accent hover:bg-accent-hover")}>
            {a.added ? <LuCheck className="size-[18px]" /> : <LuShoppingCart className="size-[18px]" />}
          </button>
        </div>
      </div>
    </article>
  );
}

export function SingleRow({ p }: { p: Product }) {
  const { t, lang } = useI18n();
  const a = useSingleActions(p);
  const name = pick(p, "name", lang);
  return (
    <article className="relative grid grid-cols-[56px_1fr_auto] items-center gap-3 rounded-[12px] border border-line bg-surface p-2.5 sm:grid-cols-[56px_2fr_1fr_1fr_auto_auto]">
      <CardImage src={productImage(p)} alt="" fit="cover" className="aspect-[63/88] w-14 rounded-[4px]" />
      <div className="min-w-0">
        <Link to={`/produkt/${p.slug}`} className="line-clamp-1 text-[14px] font-bold hover:text-link">{name}{p.card_number ? ` (${p.card_number})` : ""}</Link>
        <p className="line-clamp-1 text-[12.5px] text-muted">{p.set_name}</p>
      </div>
      <p className="hidden text-[13px] text-muted sm:block">{p.kind === "graded" ? (p.cert_number ? `Cert #${p.cert_number}` : "") : term("rarity", p.rarity, lang, p.game)}</p>
      <div className="hidden sm:block"><Chips p={p} /></div>
      <span className="text-[15px] font-extrabold">{formatPrice(p.price_cents, lang)}</span>
      <button onClick={a.add} disabled={!a.ok} aria-label={`${t("product.addToCart")}: ${name}`} className={cn("hidden size-9 place-items-center rounded-[8px] disabled:bg-line sm:grid", a.added ? "bg-ok text-white" : "bg-accent text-on-accent hover:bg-accent-hover")}>
        {a.added ? <LuCheck className="size-[18px]" /> : <LuShoppingCart className="size-[18px]" />}
      </button>
    </article>
  );
}

