import { useMemo } from "react";
import { LuArrowRight, LuChevronRight } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";
import { ACCESSORY_KINDS, type Product } from "../../data/types";
import { BackButton } from "../ui/BackButton";
import { KIND_SLUG } from "../../pages/shop/listings";

const SLUG: Record<string, string> = Object.fromEntries(Object.entries(KIND_SLUG).map(([slug, kind]) => [kind, slug]));

/**
 * Accessories landing (owner, 30 Dec 2026: "like the game pages – show what we have, the types A–Z").
 * Our three most expensive accessories with a photo on the right, every accessory type A–Z as a button.
 * Only real products and our own prices; types without products show "soon" instead of an empty page.
 */
export function AccessoriesHero({ products }: { products: Product[] | null }) {
  const { t, lang } = useI18n();
  const inStock = useMemo(() => (products ?? []).filter((p) => p.stock > 0 || p.status === "preorder"), [products]);
  const featured = useMemo(() => [...inStock].filter((p) => p.images?.length).sort((a, b) => b.price_cents - a.price_cents).slice(0, 3), [inStock]);
  const has = useMemo(() => new Set(inStock.map((p) => p.kind)), [inStock]);
  const types = useMemo(() => [...ACCESSORY_KINDS].sort((a, b) => t(`kinds.${a}`).localeCompare(t(`kinds.${b}`), lang)), [t, lang]);

  return (
    <section className="relative overflow-hidden bg-night text-night-ink">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(255,255,255,0.08),transparent_55%)]" />
      <div className={cn("container-x relative grid items-center gap-8 py-8 md:py-12", featured.length && "lg:grid-cols-[minmax(0,1fr)_460px]")}>
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <BackButton fallback="/" tone="onDark" />
            <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[13px] text-night-ink/70">
              <Link to="/" className="hover:underline">{t("list.home")}</Link>
              <LuChevronRight aria-hidden="true" className="size-3.5" />
              <span aria-current="page" className="text-night-ink">{t("nav.accessories")}</span>
            </nav>
          </div>
          <h1 className="mt-3 text-[40px] font-extrabold leading-none tracking-tight md:text-[56px]">{t("list.accTitleB")}</h1>
          <p className="mt-3 max-w-xl text-[15px] text-night-ink/80">{t("list.accText")}</p>
          {products && <p className="mt-2 text-[13px] font-semibold text-night-ink/70">{t("list.count", { n: inStock.length })}</p>}
          <ul className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {types.map((k) => {
              const ok = has.has(k);
              return (
                <li key={k}>
                  <Link to={`/accessories/${SLUG[k] ?? k}`} aria-disabled={!ok || undefined}
                    className={cn("flex h-12 items-center justify-between gap-2 rounded-[10px] px-3.5 text-[14px] font-bold ring-1 ring-inset transition",
                      ok ? "bg-black/40 ring-white/15 hover:bg-black/60" : "bg-black/20 text-night-ink/50 ring-white/10")}>
                    <span className="truncate">{t(`kinds.${k}`)}</span>
                    {ok ? <LuArrowRight aria-hidden="true" className="size-4 shrink-0 opacity-70" /> : <span className="shrink-0 text-[11px] font-semibold uppercase">{t("list.soon")}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
        {featured.length > 0 && (
          <ul className="hidden grid-cols-3 gap-3 lg:grid" aria-label={t("list.accTitleB")}>
            {featured.map((p, i) => (
              <li key={p.id} className={cn(i === 1 && "-translate-y-4")}>
                <Link to={`/product/${p.slug}`} className="group block">
                  <span className="block aspect-square overflow-hidden rounded-[14px] bg-white/95 p-2 shadow-[0_18px_40px_-20px_rgba(0,0,0,0.7)]">
                    <img src={p.images![0]} alt="" loading="eager" className="size-full object-contain transition group-hover:scale-[1.03]" />
                  </span>
                  <span className="mt-2 block truncate text-[12.5px] font-semibold">{p.name_en ?? p.name_de}</span>
                  <span className="block text-[13px] font-extrabold">{formatPrice(p.price_cents, lang)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
