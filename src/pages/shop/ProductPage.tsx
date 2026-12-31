import { mainOf, ownThumbOf } from "../../lib/productImages";
import { SINGLES_RETURN_KEY } from "./Singles";
import { BackButton } from "../../components/ui/BackButton";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  LuHouse, LuChevronRight, LuChevronLeft, LuMaximize2, LuMinus, LuPlus, LuShoppingCart, LuHeart, LuShieldCheck,
  LuTruck, LuPackage, LuCheck, LuArrowLeft, LuArrowRight, LuX, LuBadgeCheck, LuStar,
} from "react-icons/lu";
import { languageName } from "../../data/cardLabels";
import { useI18n, pick } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useStore } from "../../lib/store";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { useSettings } from "../../data/useSettings";
import { fetchProduct, canReview, submitReview } from "../../data/shop";
import { availability, canBuy, graderOf, gradeOf, type ProductFull, type Review } from "../../data/types";
import { CardImage } from "../../components/ui/CardImage";
import { Stars } from "../../components/ui/Stars";
import { StateNotice } from "../../components/ui/StateNotice";
import { button } from "../../components/ui/Button";
import { ProductTile } from "../../components/product/ProductTile";
import { GAME_STYLE, langLabel } from "../../components/db/games";
import { formatDate } from "../../components/db/Price";
import { cn } from "../../lib/cn";
import { Placeholder } from "../Placeholder";
import { CardOffers, OwnedBadge } from "../../components/shop/CardOffers";
import { LangFlag, langKey } from "../../components/ui/LangFlag";
import { useMyCards } from "../../components/db/useMyCards";
import { fetchCard, localName } from "../../data/catalog";

type CardData = Awaited<ReturnType<typeof fetchCard>>;

function Gallery({ images, alt, portrait, hi, note }: { images: string[]; alt: string; portrait?: boolean; hi?: Record<number, string | null>; note?: string | null }) {
  const { t } = useI18n();
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(false);
  const list = images.length ? images : [""];
  const go = (n: number) => setI((n + list.length) % list.length);
  useEffect(() => {
    if (!zoom) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoom(false);
      if (e.key === "ArrowRight") go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  return (
    <div className="flex min-w-0 flex-col-reverse gap-3 md:flex-row">
      {list.length > 1 && (
        <ul className="no-scrollbar flex gap-2 overflow-x-auto md:w-[84px] md:flex-col md:overflow-visible">
          {list.map((src, n) => (
            <li key={n} className="shrink-0">
              <button
                onClick={() => setI(n)}
                aria-label={`${alt} – ${n + 1}`}
                aria-current={n === i}
                className={cn("block size-[72px] overflow-hidden rounded-[10px] border-2 bg-surface md:size-[84px]", n === i ? "border-brand" : "border-line hover:border-brand/40")}
              >
                <CardImage src={src} alt="" className="size-full" imgClassName="p-1" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative flex-1 overflow-hidden rounded-tile border border-line bg-surface">
        <CardImage src={list[i] || null} hiSrc={hi?.[i] ?? null} alt={alt} eager className={cn("w-full", portrait ? "aspect-[1/1] sm:aspect-[4/5]" : "aspect-[4/3]")} imgClassName={portrait ? "p-6" : "p-4"} />
        {note && i === 0 && <p className="absolute inset-x-3 bottom-3 rounded-[8px] bg-surface/92 px-3 py-1.5 text-center text-[12px] font-medium text-muted shadow-tile">{note}</p>}
        {list[i] && (
          <button onClick={() => setZoom(true)} aria-label="Zoom" className="absolute right-3 top-3 grid size-10 place-items-center rounded-full bg-surface/90 shadow-tile hover:bg-surface">
            <LuMaximize2 className="size-4" />
          </button>
        )}
        {list.length > 1 && (
          <>
            <button onClick={() => go(i - 1)} aria-label={t("hero.prev")} className="absolute left-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-surface/90 shadow-tile hover:bg-surface"><LuChevronLeft className="size-5" /></button>
            <button onClick={() => go(i + 1)} aria-label={t("hero.next")} className="absolute right-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-surface/90 shadow-tile hover:bg-surface"><LuChevronRight className="size-5" /></button>
          </>
        )}
      </div>
      {zoom && (
        <div role="dialog" aria-modal="true" aria-label={alt} className="fixed inset-0 z-[70] grid place-items-center bg-night/90 p-4" onClick={() => setZoom(false)}>
          <button aria-label={t("header.close")} className="absolute right-4 top-4 grid size-11 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"><LuX className="size-6" /></button>
          <img src={hi?.[i] || list[i]} alt={alt} className="max-h-[88dvh] max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

function BuyBox({ p }: { p: ProductFull }) {
  const { t, lang } = useI18n();
  const { addToCart, cart, toggleWish, isWished } = useStore();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const a = availability(p);
  const inCart = cart.find((l) => l.productId === p.id)?.qty ?? 0;
  const max = Math.max(0, p.stock - inCart);
  const buyable = canBuy(p) && max > 0;
  const wished = isWished(p.id);

  return (
    <div>
      <p className="flex items-baseline gap-3">
        <span className="text-[34px] font-extrabold tracking-tight">{formatPrice(p.price_cents, lang)}</span>
        {p.compare_at_cents && <s className="text-[16px] text-faint">{formatPrice(p.compare_at_cents, lang)}</s>}
        {p.compare_at_cents && p.compare_at_cents > p.price_cents && <span className="self-center rounded-[6px] bg-accent px-2 py-1 text-[12px] font-bold leading-none text-on-accent">-{Math.round((1 - p.price_cents / p.compare_at_cents) * 100)}%</span>}
        <span className="text-[12.5px] text-muted">{t("pdp.taxNote")}</span>
      </p>

      <div className="mt-3 flex items-start gap-2.5">
        <span className={cn("mt-1 size-3 shrink-0 rounded-full", a === "in_stock" ? "bg-ok" : a === "low" ? "bg-low" : a === "sold_out" ? "bg-sale" : "bg-brand")} />
        <div className="text-[14px]">
          <p className={cn("font-bold", a === "in_stock" ? "text-ok" : a === "low" ? "text-low dark:text-low" : a === "sold_out" ? "text-sale" : "text-link")}>
            {a === "in_stock" && t("pdp.inStock")}
            {a === "low" && t("pdp.lowStock", { n: p.stock })}
            {a === "sold_out" && t("pdp.soldOut")}
            {a === "preorder" && t("pdp.preorder")}
            {a === "coming_soon" && t("pdp.comingSoon")}
          </p>
          {(a === "in_stock" || a === "low") && <p className="text-muted">{t("pdp.inStockSub")}</p>}
          {a === "preorder" && p.release_date && <p className="text-muted">{t("pdp.preorderSub", { date: formatDate(p.release_date, lang) ?? "" })}</p>}
        </div>
      </div>

      <div className="mt-5 flex gap-2.5">
        <div className="flex h-[52px] items-center rounded-[10px] border border-line bg-surface" role="group" aria-label={t("pdp.qty")}>
          <button disabled={qty <= 1} onClick={() => setQty((q) => q - 1)} aria-label="−" className="grid h-full w-11 place-items-center text-muted hover:text-ink disabled:opacity-40"><LuMinus className="size-4" /></button>
          <span className="w-8 text-center text-[15px] font-bold" aria-live="polite">{qty}</span>
          <button disabled={qty >= max} onClick={() => setQty((q) => q + 1)} aria-label="+" className="grid h-full w-11 place-items-center text-muted hover:text-ink disabled:opacity-40"><LuPlus className="size-4" /></button>
        </div>
        <button
          disabled={!buyable}
          onClick={() => {
            addToCart(p.id, Math.min(qty, max));
            setAdded(true);
            setQty(1);
            window.setTimeout(() => setAdded(false), 2500);
          }}
          className={cn(button({ variant: "accent", size: "lg" }), "flex-1", added && "bg-ok text-white hover:bg-ok")}
        >
          {added ? <LuCheck className="size-5" /> : <LuShoppingCart className="size-5" />}
          {added ? t("pdp.added") : a === "sold_out" ? t("pdp.soldOut") : t("product.addToCart")}
        </button>
        <button onClick={() => toggleWish(p.id)} aria-pressed={wished} aria-label={wished ? t("product.wishRemove") : t("product.wishAdd")} className="grid h-[52px] w-[52px] place-items-center rounded-[10px] border border-line bg-surface hover:border-brand/40">
          <LuHeart className={cn("size-5", wished && "fill-brand text-link")} />
        </button>
      </div>
      {inCart > 0 && (
        <p className="mt-2 text-[13px] text-muted">
          {inCart} × {t("header.cart")} · <Link to="/cart" className="font-semibold text-link hover:underline">{t("pdp.toCart")}</Link>
          {max === 0 && canBuy(p) && <span> · {t("pdp.maxQty", { n: p.stock })}</span>}
        </p>
      )}

      <Trust />
    </div>
  );
}

function Trust() {
  const { t } = useI18n();
  const s = useSettings();
  return (
    <ul className="mt-6 grid gap-3 border-t border-line pt-5 min-[420px]:grid-cols-3">
      {[
        [LuShieldCheck, t("trust.original"), t("trust.originalSub")],
        [LuTruck, t("trust.shipping"), t("trust.shippingSub")],
        [LuPackage, t("trust.returns", { days: s.return_days }), t("trust.returnsSub")],
      ].map(([Icon, a1, b], n) => {
        const I = Icon as typeof LuTruck;
        return (
          <li key={n} className="flex min-w-0 items-start gap-2">
            <I className="mt-0.5 size-6 shrink-0 stroke-[1.5]" />
            <span className="min-w-0 break-words text-[12px] leading-tight"><b className="block text-[12.5px]">{a1 as string}</b><span className="text-muted">{b as string}</span></span>
          </li>
        );
      })}
    </ul>
  );
}

/** "Die fehlt / Die hast du bereits in deiner Sammlung" for exactly this card and language – signed-in customers only. */
function MyCopyStatus({ cardId, cardLang }: { cardId: number; cardLang: string | null | undefined }) {
  const ids = useMemo(() => [cardId], [cardId]);
  const my = useMyCards(ids);
  const l = langKey(cardLang);
  if (!my.signedIn || !l) return null;
  return (
    <div className="mt-3 flex items-center gap-2">
      <LangFlag code={l} className="text-[12.5px]" />
      <OwnedBadge owned={my.ownedIn(cardId, l) > 0} long />
    </div>
  );
}

/** Single card linked to the card database: official image, market price and every copy we sell. */
function SingleCardSide({ p, card }: { p: ProductFull; card: CardData | null }) {
  const { t, lang } = useI18n();
  const name = pick(p, "name", lang);
  const set = card?.set ?? null;
  const meta = [
    set ? localName(set, lang) : p.set_name,
    p.card_number || card?.card.number ? `#${p.card_number || card?.card.number}` : null,
    p.rarity || card?.card.rarity,
  ].filter(Boolean);
  return (
    <div className="min-w-0">
      <p className="kicker">{t(`games.${p.game}`)} · {t(`kinds.${p.kind}`)}</p>
      <h1 className="mt-1.5 text-[28px] font-extrabold leading-tight tracking-tight md:text-[32px]">{name}</h1>
      {meta.length > 0 && <p className="mt-2 text-[14px] text-muted">{meta.join(" · ")}</p>}
      {pick(p, "subtitle", lang) && <p className="mt-3 text-[15px] leading-relaxed text-muted">{pick(p, "subtitle", lang)}</p>}
      {p.card_id && <MyCopyStatus cardId={p.card_id} cardLang={p.card_language} />}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-sunken/70 px-4 py-3 text-[13.5px]">
        <Link to="/conditions" className="font-semibold text-link hover:underline">{t("cond.howWeGrade")}</Link>
        {p.card_id && <Link to={`/cards/card/${p.card_id}`} className="font-semibold text-link hover:underline">{t("pdp.toDatabase")}</Link>}
      </div>

      <div className="mt-4">
        <CardOffers cardId={p.card_id!} region={set?.region ?? null} game={p.game} currentId={p.id} />
      </div>
      <Trust />
    </div>
  );
}

function ReviewForm({ productId, onDone }: { productId: string; onDone: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [rating, setRating] = useState(5);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const input = "h-11 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user || name.trim().length < 2) return;
    setState("busy");
    try {
      await submitReview(supabase, { product_id: productId, user_id: user.id, author_name: name.trim(), rating, title: title.trim(), body: body.trim() });
      onDone();
    } catch {
      setState("error");
    }
  };
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-tile border border-line bg-sunken/50 p-4">
      <div className="flex items-center gap-1" role="radiogroup" aria-label={t("pdp.rating")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} role="radio" aria-checked={rating === n} aria-label={`${n}`} onClick={() => setRating(n)}>
            <LuStar className={cn("size-6", n <= rating ? "fill-accent text-accent" : "text-line")} />
          </button>
        ))}
      </div>
      <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("pdp.reviewName")} aria-label={t("pdp.reviewName")} className={input} />
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("pdp.reviewTitle")} aria-label={t("pdp.reviewTitle")} className={input} />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("pdp.reviewBody")} aria-label={t("pdp.reviewBody")} rows={4} className={cn(input, "h-auto py-2.5")} />
      {state === "error" && <p className="text-[13px] text-sale">{t("pdp.onlyBuyers")}</p>}
      <button disabled={state === "busy"} className={button({ size: "sm" })}>{t("pdp.send")}</button>
    </form>
  );
}

function Reviews({ p, reviews }: { p: ProductFull; reviews: Review[] }) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [eligible, setEligible] = useState(false);
  const [open, setOpen] = useState(false);
  const [thanks, setThanks] = useState(false);
  const rail = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (user && supabase) canReview(supabase, p.id).then(setEligible);
  }, [user, p.id]);

  return (
    <section className="container-x mt-10">
      <div className="grid gap-4 rounded-tile border border-line bg-surface p-5 shadow-tile md:grid-cols-[260px_1fr] md:p-6">
        <div>
          <h2 className="text-[22px] font-extrabold tracking-tight">{t("pdp.reviews")}</h2>
          {p.rating_count > 0 && p.rating_avg != null ? (
            <>
              <p className="mt-2 flex items-center gap-2">
                <Stars value={p.rating_avg} label={`${p.rating_avg} / 5`} />
                <span className="text-[22px] font-extrabold">{p.rating_avg.toLocaleString(lang)}</span>
                <span className="text-muted">{t("pdp.outOf")}</span>
              </p>
              <p className="mt-1 text-[13px] text-muted">{t("pdp.basedOn", { n: p.rating_count })}</p>
            </>
          ) : (
            <p className="mt-2 text-[13.5px] text-muted">{t("pdp.noReviews")}</p>
          )}
          {thanks ? (
            <p className="mt-4 rounded-[8px] bg-ok/10 px-3 py-2 text-[13px] text-ok">{t("pdp.reviewThanks")}</p>
          ) : eligible ? (
            <button onClick={() => setOpen((o) => !o)} className={cn(button({ variant: "outline", size: "sm" }), "mt-4 w-full border-brand/50 text-link")}>{t("pdp.writeReview")}</button>
          ) : (
            <p className="mt-4 text-[12.5px] text-faint">{t("pdp.onlyBuyers")}</p>
          )}
          {open && !thanks && <ReviewForm productId={p.id} onDone={() => { setThanks(true); setOpen(false); }} />}
        </div>
        {reviews.length > 0 && (
          <div className="relative min-w-0">
            <ul ref={rail} className="no-scrollbar flex snap-x gap-3 overflow-x-auto">
              {reviews.map((r) => (
                <li key={r.id} className="w-[290px] shrink-0 snap-start rounded-[12px] border border-line p-4">
                  <p className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="font-bold">{r.author_name}</span>
                    <span className="text-[12px] text-faint">{formatDate(r.created_at, lang)}</span>
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-[12px] font-semibold text-ok"><LuBadgeCheck className="size-3.5" /> {t("pdp.verified")}</p>
                  <div className="mt-2"><Stars value={r.rating} label={`${r.rating} / 5`} /></div>
                  {r.title && <p className="mt-2 text-[14px] font-bold">{r.title}</p>}
                  {r.body && <p className="mt-1 line-clamp-4 text-[13.5px] text-muted">{r.body}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

export function ProductPage({ slug }: { slug: string }) {
  const { t, lang } = useI18n();
  const s = useSettings();
  const q = useQuery(`product-${slug}`, async (db) => {
    const r = await fetchProduct(db, slug);
    // Single cards linked to the card database also load the card (image, set, market price).
    const card = r?.product.card_id && (r.product.kind === "single" || r.product.kind === "graded") ? await fetchCard(db, r.product.card_id).catch(() => null) : null;
    return r ? { ...r, card } : null;
  });
  const [tab, setTab] = useState<"desc" | "details" | "shipping">("desc");
  const rail = useRef<HTMLUListElement>(null);

  if (q.status === "offline") return <div className="container-x py-10"><StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} /></div>;
  if (q.status === "error") return <div className="container-x py-10"><StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} /></div>;
  if (q.status === "loading") {
    return (
      <div className="container-x grid gap-8 py-10 lg:grid-cols-[1.25fr_1fr]" aria-busy="true">
        <div className="aspect-[4/3] animate-pulse rounded-tile bg-sunken" />
        <div className="space-y-3"><div className="h-6 w-24 animate-pulse rounded bg-sunken" /><div className="h-10 w-4/5 animate-pulse rounded bg-sunken" /><div className="h-40 animate-pulse rounded-tile bg-sunken" /></div>
      </div>
    );
  }
  if (!q.data) return <Placeholder notFound />;

  const { product: p, reviews, related, card } = q.data;
  const isCard = !!p.card_id && (p.kind === "single" || p.kind === "graded");
  // Card picture: small one first, sharp one in the background. In the card's own language (e.g. German) when we have it.
  const cardSmall = p.card_image ?? card?.card.image_small ?? card?.card.image_large ?? null;
  const cardLarge = p.card_image_large ?? card?.card.image_large ?? null;
  // Own photos: the small picture shows at once, the main picture replaces it when loaded.
  const ownThumbs = p.images.map((u) => ownThumbOf(u) ?? u); // gallery strip: each photo's own small picture (not the chosen product thumbnail)
  // Single cards: only the card picture here – photos of each copy are behind the camera icon in the offers table
  // (one product page can list several copies, each with its own photos; owner, 22 Dec 2026).
  const photosInGallery = !(p.kind === "single" && isCard && cardSmall);
  const galleryImages = isCard && cardSmall ? [cardSmall, ...(photosInGallery ? ownThumbs : [])] : ownThumbs;
  const offset = isCard && cardSmall ? 1 : 0;
  const galleryHi: Record<number, string | null> = photosInGallery ? Object.fromEntries(p.images.map((u, n) => [n + offset, mainOf(u)])) : {};
  if (offset) galleryHi[0] = cardLarge;
  // The picture shows another printing language than the card we sell → say so honestly.
  const soldLang = langKey(p.card_language ?? "");
  const picLang = langKey(p.card_image_lang ?? "");
  const pictureNote = isCard && cardSmall && soldLang && picLang && soldLang !== picLang
    ? t("pdp.pictureLang", { shown: langLabel(picLang, lang), sold: langLabel(soldLang, lang) })
    : null;
  const name = pick(p, "name", lang);
  const desc = pick(p, "description", lang);
  const highlights = (p[`highlights_${lang}` as const] as string[] | null)?.length ? (p[`highlights_${lang}` as const] as string[]) : p.highlights_de ?? [];
  const gameName = t(`games.${p.game}`);
  const isAcc = p.game === "accessories";
  const style = !isAcc ? GAME_STYLE[p.game as keyof typeof GAME_STYLE] : null;
  const details: [string, string | null | undefined][] = [
    [t("pdp.game"), gameName],
    [t("pdp.type"), t(`kinds.${p.kind}`)],
    [t("pdp.set"), p.set_name],
    [t("pdp.language"), p.card_language ?? p.product_language],
    [t("pdp.release"), formatDate(p.release_date, lang)],
    [t("pdp.number"), p.card_number],
    [t("pdp.rarity"), p.rarity],
    [t("pdp.condition"), p.condition],
    [t("pdp.grade"), p.grader ? `${graderOf(p)} ${gradeOf(p) ?? ""}${p.grade_label ? ` · ${p.grade_label}` : ""}` : null],
    [t("pdp.cert"), p.kind === "graded" ? p.cert_number : null],
  ];

  // Came from Single cards → offer the exact same result list again (filters, page, scroll position).
  // Any product list (single cards, sealed, graded, a game page, search) → back to exactly that list.
  const singlesBack = (() => {
    try {
      const r = JSON.parse(sessionStorage.getItem("noc-return") ?? "null") as { to?: string } | null;
      const to = r?.to ?? (p.kind === "single" ? sessionStorage.getItem(SINGLES_RETURN_KEY) : null);
      return to && to.startsWith("/") && !to.startsWith("/product/") ? to : null;
    } catch { return null; }
  })();

  return (
    <>
      {/* Back: the page the visitor really came from (filters, page, scroll kept). Opened directly → the matching catalogue. */}
      <div className="container-x pt-4">
        <BackButton
          fallback={singlesBack ?? (isAcc ? "/accessories" : p.kind === "single" ? `/singles?game=${p.game}` : p.kind === "graded" ? `/graded?game=${p.game}` : `/sealed?game=${p.game}`)}
        />
      </div>
      <nav aria-label="Breadcrumb" className="container-x flex flex-wrap items-center gap-1.5 pt-5 text-[13px] text-muted">
        <Link to="/" aria-label={t("list.home")} className="hover:text-link"><LuHouse className="size-4" /></Link>
        <LuChevronRight className="size-3.5 text-faint" />
        <Link to={isAcc ? "/accessories" : `/game/${p.game}`} className="hover:text-link">{isAcc ? t("nav.accessories") : gameName}</Link>
        <LuChevronRight className="size-3.5 text-faint" />
        <Link to={isAcc ? `/accessories` : p.kind === "single" ? singlesBack ?? `/singles?game=${p.game}` : `/game/${p.game}/sealed`} className="hover:text-link">{t(`kinds.${p.kind}`)}</Link>
        {p.set_name && (<><LuChevronRight className="size-3.5 text-faint" /><span>{p.set_name}</span></>)}
        <LuChevronRight className="size-3.5 text-faint" />
        <span className="text-ink" aria-current="page">{name}</span>
      </nav>

      {/* items-start + sticky picture: a long copies table no longer stretches the picture box (owner, 31 Dec 2026) */}
      <section className={cn("container-x mt-4 grid items-start gap-8 lg:gap-10", isCard ? "lg:grid-cols-[0.85fr_1.15fr]" : "lg:grid-cols-[1.25fr_1fr]")}>
        <div className="lg:sticky lg:top-24"><Gallery images={galleryImages} alt={name} portrait={isCard} hi={galleryHi} note={pictureNote} /></div>
        {isCard ? (
          <SingleCardSide p={p} card={card} />
        ) : (
        <div>
          <p className="kicker">{gameName}</p>
          <h1 className="mt-1.5 text-[28px] font-extrabold leading-tight tracking-tight md:text-[32px]">{name}</h1>
          {p.rating_count > 0 && p.rating_avg != null && (
            <a href="#reviews" onClick={(e) => { e.preventDefault(); document.getElementById("reviews")?.scrollIntoView({ behavior: "smooth" }); }} className="mt-2 inline-flex">
              <Stars value={p.rating_avg} count={p.rating_count} label={t("product.reviews", { n: p.rating_count })} />
            </a>
          )}
          {pick(p, "subtitle", lang) && <p className="mt-3 text-[15px] leading-relaxed text-muted">{pick(p, "subtitle", lang)}</p>}
          <div className="mt-5"><BuyBox p={p} /></div>
        </div>
        )}
      </section>

      <section className="container-x mt-10 grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 rounded-tile border border-line bg-surface p-5 shadow-tile md:p-6">
          <div role="tablist" className="no-scrollbar flex gap-6 overflow-x-auto border-b border-line">
            {([["desc", t("pdp.tabDesc")], ["details", t("pdp.tabDetails")], ["shipping", t("pdp.tabShipping")]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("relative shrink-0 pb-3 text-[14px] font-semibold", tab === k ? "text-link" : "text-muted hover:text-ink")}>
                {label}
                {tab === k && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-brand" />}
              </button>
            ))}
          </div>
          <div className="pt-5 text-[14.5px] leading-relaxed" role="tabpanel">
            {/* No text from the Excel ("Beschreibung" column) yet: single cards show their facts from our own data instead
                of "no description" – nothing invented (owner, 31 Dec 2026). */}
            {tab === "desc" && (desc ? <div className="max-w-none whitespace-pre-line text-ink/90">{desc}</div> : isCard ? (
              <p className="text-ink/90">{[name, [p.set_name, p.card_number && `#${p.card_number}`].filter(Boolean).join(" "), p.rarity, p.card_language ? languageName(p.card_language, lang) : null, p.condition ? (t(`condName.${p.condition}`) !== `condName.${p.condition}` ? t(`condName.${p.condition}`) : p.condition) : null].filter(Boolean).join(" · ")}</p>
            ) : <p className="text-muted">{t("pdp.noDesc")}</p>)}
            {tab === "details" && (
              <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {details.filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 border-b border-line pb-2"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>
                ))}
              </dl>
            )}
            {tab === "shipping" && (
              <div className="space-y-2 text-muted">
                <p>{t("pdp.shippingText", { amount: formatPrice(s.free_shipping_from_cents, lang), label: s.free_shipping_label, days: s.return_days })}</p>
                <Link to="/info/shipping" className="font-semibold text-link hover:underline">{t("pdp.shippingMore")}</Link>
              </div>
            )}
          </div>
        </div>
        {highlights.length > 0 && (
          <aside className="rounded-tile border border-line surface-soft p-6 shadow-tile">
            {style && (
              <p className={`mb-4 text-[28px] leading-none text-link ${style.markClass}`} style={style.serif ? { fontFamily: '"Cinzel", Georgia, serif' } : undefined}>{style.mark}</p>
            )}
            <ul className="space-y-2.5">
              {highlights.map((h, n) => (
                <li key={n} className="flex gap-2.5 text-[14px]"><LuCheck className="mt-0.5 size-[18px] shrink-0 text-link" /> {h}</li>
              ))}
            </ul>
          </aside>
        )}
      </section>

      {related.length > 0 && (
        <section className="container-x mt-10">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[22px] font-extrabold tracking-tight">{t("pdp.related")}</h2>
            <div className="flex items-center gap-3">
              <Link to={isAcc ? "/accessories" : `/game/${p.game}`} className="flex items-center gap-1 text-[13.5px] font-semibold text-link hover:underline">{t("pdp.allView")} <LuArrowRight className="size-4" /></Link>
              <button onClick={() => rail.current?.scrollBy({ left: -600, behavior: "smooth" })} aria-label={t("bestseller.prev")} className="hidden size-9 place-items-center rounded-[8px] border border-line md:grid"><LuArrowLeft className="size-4" /></button>
              <button onClick={() => rail.current?.scrollBy({ left: 600, behavior: "smooth" })} aria-label={t("bestseller.next")} className="hidden size-9 place-items-center rounded-[8px] border border-line md:grid"><LuArrowRight className="size-4" /></button>
            </div>
          </div>
          <ul ref={rail} className="no-scrollbar mt-4 flex snap-x gap-3 overflow-x-auto pb-2">
            {related.map((r) => <li key={r.id} className="flex w-[62vw] max-w-[250px] shrink-0 snap-start sm:w-[calc((100%-3*0.75rem)/4)] lg:w-[calc((100%-4*0.75rem)/5)]"><ProductTile product={r} className="w-full" /></li>)}
          </ul>
        </section>
      )}

      <div id="reviews"><Reviews p={p} reviews={reviews} /></div>
    </>
  );
}
