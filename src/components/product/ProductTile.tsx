import { LangFlag } from "../ui/LangFlag";
import { FinishBadge, finishOf } from "../ui/Finish";
import { useState } from "react";
import { LuHeart, LuShoppingCart, LuCheck } from "react-icons/lu";
import { productImage, graderOf, gradeOf, type Product } from "../../data/types";
import { pick, useI18n } from "../../lib/i18n";
import { formatPrice } from "../../lib/format";
import { useStore } from "../../lib/store";
import { Link } from "../../lib/router";
import { cn } from "../../lib/cn";
import { CardImage } from "../ui/CardImage";
import { Stars } from "../ui/Stars";

function Badge({ product }: { product: Product }) {
  const { t } = useI18n();
  let label: string | null = null;
  let cls = "";
  if (product.compare_at_cents && product.compare_at_cents > product.price_cents) {
    label = `-${Math.round((1 - product.price_cents / product.compare_at_cents) * 100)}%`;
    cls = "bg-accent text-on-accent"; // sales = orange (important / special offer)
  } else if (product.status === "preorder") {
    label = t("product.preorder");
    cls = "bg-tint text-tint-ink";
  } else if (product.is_new) {
    label = t("product.new");
    cls = "bg-special text-night"; // Orchid tag + Aubergine text (Sophie's guide: "Keep Orchid small", 5.9:1)
  }
  if (!label) return null;
  return <span className={cn("absolute left-3 top-3 z-10 rounded-[6px] px-2 py-1 text-[11.5px] font-bold leading-none", cls)}>{label}</span>;
}

export function ProductTile({ product, className }: { product: Product; className?: string }) {
  const { t, lang } = useI18n();
  const { addToCart, toggleWish, isWished } = useStore();
  const [added, setAdded] = useState(false);
  const name = pick(product, "name", lang);
  const subtitle = pick(product, "subtitle", lang);
  const wished = isWished(product.id);
  const soldOut = product.stock <= 0 && product.status !== "preorder";
  const href = `/product/${product.slug}`;

  const onAdd = () => {
    addToCart(product.id);
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1600);
  };

  return (
    <article
      className={cn(
        "group relative flex flex-col rounded-tile border border-line bg-surface p-3 shadow-tile transition-shadow hover:shadow-pop",
        className,
      )}
    >
      <Badge product={product} />
      <button
        onClick={() => toggleWish(product.id)}
        aria-pressed={wished}
        aria-label={wished ? t("product.wishRemove") : t("product.wishAdd")}
        className="absolute right-2.5 top-2.5 z-10 grid size-8 place-items-center rounded-full text-ink transition hover:bg-sunken"
      >
        <LuHeart className={cn("size-[18px]", wished && "fill-brand text-link")} />
      </button>

      <Link to={href} className="block" tabIndex={-1} aria-hidden="true">
        <CardImage
          src={productImage(product)}
          alt=""
          className="aspect-[5/4] rounded-[8px]"
          imgClassName="p-2 transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </Link>

      <div className="mt-3 flex flex-1 flex-col px-1">
        <p className="flex items-center justify-between gap-2 text-[12px] text-faint">
          <span className="truncate">{t(`games.${product.game}`)}{product.set_name ? ` · ${product.set_name}` : ""}</span>
          {(product.card_language ?? product.product_language) && (
            <LangFlag code={product.card_language ?? product.product_language} className="shrink-0 rounded-[5px] bg-sunken px-1.5 py-0.5 text-[10.5px] text-muted" />
          )}
        </p>
        {product.kind === "graded" && product.grader && (
          <p className="mt-1 flex items-center gap-1.5">
            <span className="rounded-[5px] bg-[linear-gradient(150deg,#f5d77a,#b8891f)] px-1.5 py-0.5 text-[11px] font-extrabold text-[#3b2a05]">{graderOf(product)} {gradeOf(product) ?? ""}</span>
            {product.cert_number && <span className="truncate text-[11px] text-faint">#{product.cert_number}</span>}
          </p>
        )}
        <h3 className="mt-0.5 line-clamp-2 text-[14px] font-bold leading-snug">
          <Link to={href} className="after:absolute after:inset-0 after:content-['']">
            {name}
          </Link>
        </h3>
        {subtitle && <p className="line-clamp-2 text-[13px] leading-snug text-muted">{subtitle}</p>}
        {(product.condition || product.variant) && (
          <p className="relative z-10 mt-1 flex flex-wrap gap-1">
            {product.condition && <Link to="/conditions" className="rounded-[5px] bg-ok/12 px-1.5 py-0.5 text-[10.5px] font-bold text-ok hover:underline">{product.condition}</Link>}
            {product.variant && <FinishBadge finish={finishOf(product.variant)} label={finishOf(product.variant) ? null : product.variant} />}
          </p>
        )}

        <div className="mt-auto flex items-end justify-between gap-2 pt-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              <span className={cn("text-[18px] font-extrabold tracking-tight", product.compare_at_cents && "text-sale")}>
                {formatPrice(product.price_cents, lang)}
              </span>
              {product.compare_at_cents && (
                <s className="text-[12px] text-faint">{formatPrice(product.compare_at_cents, lang)}</s>
              )}
            </p>
            {product.rating_count > 0 && product.rating_avg !== null && (
              <Stars value={product.rating_avg} count={product.rating_count} label={t("product.reviews", { n: product.rating_count })} />
            )}
            {soldOut ? (
              <p className="text-[12px] font-semibold text-sale">{t("product.soldOut")}</p>
            ) : product.status !== "preorder" && product.status !== "coming_soon" && product.stock < 10 ? (
              // A range, not the exact number (owner, 30 Dec 2026) – the product page shows the exact stock.
              <p className="text-[12px] font-semibold text-low dark:text-low">{t("product.fewerLeft", { n: product.stock < 3 ? 3 : product.stock < 5 ? 5 : 10 })}</p>
            ) : null}
          </div>
          <button
            onClick={onAdd}
            disabled={soldOut}
            aria-label={`${t("product.addToCart")}: ${name}`}
            className={cn(
              "relative z-10 grid size-10 shrink-0 place-items-center rounded-[8px] transition",
              added ? "bg-ok text-white" : "bg-accent text-on-accent hover:bg-accent-hover active:brightness-95",
              "disabled:bg-line disabled:text-faint",
            )}
          >
            {added ? <LuCheck className="size-5" /> : <LuShoppingCart className="size-[19px]" />}
          </button>
        </div>
      </div>
    </article>
  );
}

export function ProductTileSkeleton() {
  return (
    <div className="w-full rounded-tile border border-line bg-surface p-3" aria-hidden="true">
      <div className="aspect-[5/4] animate-pulse rounded-[8px] bg-sunken" />
      <div className="mt-3 space-y-2 px-1">
        <div className="h-3 w-16 animate-pulse rounded bg-sunken" />
        <div className="h-4 w-4/5 animate-pulse rounded bg-sunken" />
        <div className="h-3 w-3/5 animate-pulse rounded bg-sunken" />
        <div className="flex items-end justify-between pt-3">
          <div className="h-5 w-20 animate-pulse rounded bg-sunken" />
          <div className="size-10 animate-pulse rounded-[8px] bg-sunken" />
        </div>
      </div>
    </div>
  );
}
