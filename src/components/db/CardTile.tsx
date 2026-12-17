import { LuHeart, LuPlus, LuShoppingCart } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { cn } from "../../lib/cn";
import { asNameInfo, localName, type TcgCard } from "../../data/catalog";
import { NoTranslation } from "./NoTranslation";
import { CardImage } from "../ui/CardImage";
import { formatPrice } from "../../lib/format";
import { term } from "../../data/terms";
import type { CardStock } from "../../data/shop";
import { FinishBadge, FinishSheen, printingsOf } from "../ui/Finish";

export function CardTile({
  card,
  owned,
  wanted,
  signedIn,
  onAdd,
  onWant,
  shop,
  stockReady = true,
}: {
  card: TcgCard;
  owned: number;
  wanted: boolean;
  signedIn: boolean;
  onAdd: () => void;
  onWant: () => void;
  /** Our own stock for this card (inventory only). */
  shop?: CardStock | null;
  stockReady?: boolean;
}) {
  const { t, lang } = useI18n();
  const name = localName(card, lang);
  const as = asNameInfo(card, lang);
  const printings = printingsOf(card.details);
  // Sheen only when the card exists in exactly one special printing (verified by the card database).
  const only = printings.length === 1 && printings[0] !== "normal" ? printings[0] : null;
  return (
    <article className={cn("group relative flex flex-col rounded-tile border bg-surface p-2.5 shadow-tile transition hover:shadow-pop", owned ? "border-brand/40" : "border-line")}>
      <Link to={`/karten/karte/${card.id}`} className="relative block" aria-label={name}>
        <span className="relative block overflow-hidden rounded-[4.5%/3.2%] transition-transform duration-300 group-hover:-translate-y-0.5">
          <CardImage src={card.image_small ?? card.image_large} alt="" label={`${name} · #${card.number ?? "—"}`} fit="cover" className={cn("aspect-[63/88]", !owned && signedIn && "opacity-90")} />
          <FinishSheen finish={only} />
        </span>
        {owned > 0 && (
          <span className="absolute left-1.5 top-1.5 rounded-[6px] bg-brand px-1.5 py-0.5 text-[11.5px] font-bold text-white shadow">×{owned}</span>
        )}
      </Link>

      <div className="mt-2.5 flex flex-1 flex-col px-0.5">
        <p className="flex items-center justify-between gap-2 text-[11.5px] text-faint">
          <span className="truncate font-semibold">#{card.number ?? "—"}</span>
          {card.rarity && <span className="truncate">{term("rarity", card.rarity, lang, card.game)}</span>}
        </p>
        <h3 className="mt-0.5 line-clamp-2 text-[13.5px] font-bold leading-snug">
          <Link to={`/karten/karte/${card.id}`} className="hover:text-link">{name}</Link>
        </h3>
        {as && (as.translated ? null : <NoTranslation compact className="mt-1 self-start" />)}
        {printings.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-1" title={t("finish.exists")}>
            {printings.map((f) => <FinishBadge key={f} finish={f} />)}
          </p>
        )}
        {/* Shop row – the same height with or without stock, so the grid stays even */}
        <div className="mt-auto flex min-h-[44px] items-end justify-between gap-1.5 pt-2">
          <span className="min-w-0">
            {!stockReady ? (
              <span className="block h-4 w-14 animate-pulse rounded bg-sunken" />
            ) : shop ? (
              <Link to={`/karten/karte/${card.id}`} className="block">
                <span className="text-[11px] font-semibold text-ok">{t("db.inStockShort", { n: shop.units })}</span>
                <span className="block text-[15px] font-extrabold tracking-tight">{t("db.fromPrice", { price: formatPrice(shop.minCents, lang) })}</span>
              </Link>
            ) : (
              <span className="text-[12px] font-semibold text-faint">{t("db.notInStock")}</span>
            )}
          </span>
          {/* In stock with us: orange cart = "you can buy this" (opens the card page with our offers). */}
          {stockReady && shop && (
            <Link to={`/karten/karte/${card.id}`} aria-label={`${t("db.buyHere")}: ${name}`} title={t("db.buyHere")}
              className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-accent text-on-accent transition hover:bg-accent-hover">
              <LuShoppingCart className="size-[18px]" />
            </Link>
          )}
        </div>
        {/* Collection row (signed in) – clearly "my collection", never confused with buying */}
        {signedIn && (
          <div className="mt-2 flex gap-1 border-t border-line pt-2">
            <button
              onClick={onAdd}
              aria-label={`${t("db.addToCollection")}: ${name}`}
              className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-[7px] border border-line text-[12px] font-semibold text-ink transition hover:border-brand/50 hover:text-link active:translate-y-px"
            >
              <LuPlus className="size-[15px] shrink-0" /> <span className="truncate">{t("db.addToCollection")}</span>
            </button>
            <button
              onClick={onWant}
              aria-pressed={wanted}
              aria-label={wanted ? t("db.unmarkWanted") : t("db.markWanted")}
              title={wanted ? t("db.unmarkWanted") : t("db.markWanted")}
              className="grid size-8 shrink-0 place-items-center rounded-[7px] border border-line text-ink transition hover:bg-sunken"
            >
              <LuHeart className={cn("size-[16px]", wanted && "fill-brand text-link")} />
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
