import { NotifyToggle } from "../../components/NotifyToggle";
import { term } from "../../data/terms";
import { useMemo, useState } from "react";
import { LuCheck, LuHeart, LuMinus, LuPlus, LuShoppingBag, LuSearch, LuTrash2 } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useStore } from "../../lib/store";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { Link, navigate, useLocation } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { fetchProductsByIds } from "../../data/shop";
import { fetchMyWants, setWantQty, type WantRow } from "../../data/binders";
import { localName, setQuantity, setWanted } from "../../data/catalog";
import { ProductTile, ProductTileSkeleton } from "../../components/product/ProductTile";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { PageHero } from "../../components/layout/PageHero";
import { cn } from "../../lib/cn";
import { makeMatcher, usePokedex } from "../../data/pokedex";

function ProductWishes() {
  const { t } = useI18n();
  const { wishlist } = useStore();
  const q = useQuery(`wish-${wishlist.join(",")}`, (db) => fetchProductsByIds(db, wishlist), { cache: false });
  if (!wishlist.length) return <StateNotice kind="empty" title={t("wish.empty")} text={t("wish.emptyText")} action={<ButtonLink to="/einzelkarten">{t("cart.continue")}</ButtonLink>} />;
  if (q.status === "loading") return <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">{wishlist.map((id) => <li key={id}><ProductTileSkeleton /></li>)}</ul>;
  if (q.status !== "ok") return <StateNotice kind={q.status === "offline" ? "offline" : "error"} title={q.status === "offline" ? t("state.notConnectedTitle") : t("state.error")} />;
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
      {q.data.map((p) => <li key={p.id} className="flex"><ProductTile product={p} className="w-full" /></li>)}
    </ul>
  );
}

function CardWishes() {
  const { t, lang } = useI18n();
  const { user, ready } = useAuth();
  const [rev, setRev] = useState(0);
  const q = useQuery(`wants-${user?.id}-${rev}`, (db) => (user ? fetchMyWants(db) : Promise.resolve(null)), { cache: false });
  const [game, setGame] = useState("all");
  const [set, setSet] = useState("all");
  const [needle, setNeedle] = useState("");
  const dex = usePokedex();
  const [onlyStock, setOnlyStock] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [moved, setMoved] = useState<number | null>(null);

  const data = q.status === "ok" ? q.data : null;
  const wants = data?.wants ?? [];
  const games = useMemo(() => [...new Set(wants.map((w) => w.card.game))], [wants]);
  const sets = useMemo(() => {
    const m = new Map<number, string>();
    for (const w of wants) if (game === "all" || w.card.game === game) m.set(w.card.set.id, localName(w.card.set, lang));
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [wants, game, lang]);
  const match = makeMatcher(needle, lang, dex);
  const list = wants.filter((w) =>
    (game === "all" || w.card.game === game) &&
    (set === "all" || String(w.card.set.id) === set) &&
    (!onlyStock || data?.offers.has(w.card_id)) &&
    (!needle.trim() || match(w.card.name, localName(w.card, lang), ...Object.values(w.card.names ?? {}), w.card.number)),
  );

  if (!ready) return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;
  if (!user) return <StateNotice kind="empty" title={t("wish.cardsLoginTitle")} text={t("wish.cardsLoginText")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} />;
  if (q.status === "loading") return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;
  if (q.status !== "ok") return <StateNotice kind={q.status === "offline" ? "offline" : "error"} title={q.status === "offline" ? t("state.notConnectedTitle") : t("state.error")} />;
  if (!wants.length) return <StateNotice kind="empty" title={t("wish.cardsEmpty")} text={t("wish.cardsEmptyText")} action={<ButtonLink to="/karten">{t("db.nav")}</ButtonLink>} />;

  const qty = async (w: WantRow, n: number) => {
    if (!supabase || n < 1) return;
    setBusy(w.card_id);
    try { await setWantQty(supabase, user.id, w.card_id, n); setRev((r) => r + 1); } finally { setBusy(null); }
  };
  const remove = async (w: WantRow) => {
    if (!supabase) return;
    setBusy(w.card_id);
    try { await setWanted(supabase, user.id, w.card_id, false); setRev((r) => r + 1); } finally { setBusy(null); }
  };
  /** Got it: add to the collection (NM) and take it off the wishlist. */
  const gotIt = async (w: WantRow) => {
    if (!supabase) return;
    setBusy(w.card_id);
    try {
      const { data: cur } = await supabase.from("collection_items").select("quantity").match({ user_id: user.id, card_id: w.card_id, condition: "NM", foil: false, lang: "" }).maybeSingle();
      await setQuantity(supabase, user.id, { card_id: w.card_id, condition: "NM", foil: false, lang: "", quantity: ((cur as { quantity: number } | null)?.quantity ?? 0) + 1 });
      if (w.quantity > 1) await setWantQty(supabase, user.id, w.card_id, w.quantity - 1);
      else await setWanted(supabase, user.id, w.card_id, false);
      setMoved(w.card_id);
      window.setTimeout(() => setMoved(null), 2500);
      setRev((r) => r + 1);
    } finally {
      setBusy(null);
    }
  };

  const select = "h-10 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={needle} onChange={(e) => setNeedle(e.target.value)} placeholder={t("wish.searchCards")} aria-label={t("wish.searchCards")} className="h-10 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
        </label>
        <select value={game} onChange={(e) => { setGame(e.target.value); setSet("all"); }} aria-label={t("list.game")} className={select}>
          <option value="all">{t("wish.allGames")}</option>
          {games.map((g) => <option key={g} value={g}>{t(`games.${g}`)}</option>)}
        </select>
        <select value={set} onChange={(e) => setSet(e.target.value)} aria-label={t("list.set")} className={cn(select, "max-w-[220px]")}>
          <option value="all">{t("wish.allSets")}</option>
          {sets.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
        <label className="flex h-10 items-center gap-2 rounded-[8px] border border-line px-3 text-[13px] font-semibold">
          <input type="checkbox" checked={onlyStock} onChange={(e) => setOnlyStock(e.target.checked)} className="size-4 accent-brand" /> {t("wish.onlyInShop")}
        </label>
      </div>
      <p className="mt-3 text-[13.5px] text-muted">{t("wish.cardsCount", { n: list.length })} · {t("wish.inShopCount", { n: list.filter((w) => data!.offers.has(w.card_id)).length })}</p>

      <ul className="mt-4 divide-y divide-line rounded-tile border border-line bg-surface shadow-tile">
        {list.map((w) => {
          const offers = data!.offers.get(w.card_id) ?? [];
          const cheapest = offers.length ? offers.reduce((a, b) => (a.price_cents <= b.price_cents ? a : b)) : null;
          return (
            <li key={w.card_id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
              <Link to={`/karten/karte/${w.card_id}`} className="shrink-0"><CardImage src={w.card.image_small} alt="" fit="cover" className="h-[70px] w-[50px] rounded-[4px]" /></Link>
              <div className="min-w-0 flex-1">
                <Link to={`/karten/karte/${w.card_id}`} className="block truncate text-[14.5px] font-bold hover:text-link">{localName(w.card, lang)}</Link>
                <p className="truncate text-[12.5px] text-muted">{t(`games.${w.card.game}`)} · {localName(w.card.set, lang)} · #{w.card.number}{w.card.rarity ? ` · ${term("rarity", w.card.rarity, lang, w.card.game)}` : ""}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {cheapest ? (
                    <button onClick={() => navigate(`/produkt/${cheapest.slug}`)} className="inline-flex items-center gap-1 rounded-[6px] bg-ok/15 px-2 py-0.5 text-[12px] font-bold text-ok hover:bg-ok/25">
                      <LuShoppingBag className="size-3.5" /> {t("wish.inShop", { price: formatPrice(cheapest.price_cents, lang) })}
                    </button>
                  ) : (
                    <span className="text-[12px] text-faint">{t("wish.notInShop")}</span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1" role="group" aria-label={t("wish.wantedQty")}>
                <button disabled={busy === w.card_id || w.quantity <= 1} onClick={() => qty(w, w.quantity - 1)} aria-label="−1" className="grid size-8 place-items-center rounded-[7px] border border-line hover:bg-sunken disabled:opacity-40"><LuMinus className="size-4" /></button>
                <span className="w-8 text-center text-[14px] font-bold" title={t("wish.wantedQty")}>{w.quantity}</span>
                <button disabled={busy === w.card_id} onClick={() => qty(w, w.quantity + 1)} aria-label="+1" className="grid size-8 place-items-center rounded-[7px] border border-line hover:bg-sunken"><LuPlus className="size-4" /></button>
              </div>
              <div className="flex items-center gap-1.5">
                <button disabled={busy === w.card_id} onClick={() => gotIt(w)} className={cn(button({ variant: "outline", size: "sm" }), moved === w.card_id && "border-ok text-ok")}>
                  <LuCheck className="size-4" /> {moved === w.card_id ? t("wish.movedOwned") : t("wish.gotIt")}
                </button>
                <button disabled={busy === w.card_id} onClick={() => remove(w)} aria-label={t("wish.remove")} title={t("wish.remove")} className="grid size-9 place-items-center rounded-[8px] text-faint hover:bg-sunken hover:text-sale"><LuTrash2 className="size-4" /></button>
              </div>
            </li>
          );
        })}
        {!list.length && <li className="p-6 text-center text-[13.5px] text-muted">{t("list.noResultsTitle")}</li>}
      </ul>
    </div>
  );
}

export function Wishlist() {
  const { t } = useI18n();
  const { query } = useLocation();
  const tab = query.get("tab") === "produkte" ? "products" : "cards";
  const { wishlist } = useStore();
  const { user, ready } = useAuth();
  return (
    <>
      <PageHero compact crumbs={[{ label: t("header.account"), to: "/konto" }, { label: t("wish.title") }]} titleA="" titleB={t("wish.title")} text={t("wish.intro")} />
      <div className="container-x py-8">
        {/* The wishlist belongs to the customer account – guests are asked to log in. */}
        {!ready ? <div className="h-40 animate-pulse rounded-tile bg-sunken" /> : !user ? (
          <StateNotice kind="empty" title={t("wish.loginTitle")} text={t("wish.loginText")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} />
        ) : (
        <>
        <div role="tablist" className="mb-6 flex gap-2 border-b border-line">
          {([["cards", t("wish.tabCards"), "/wunschliste"], ["products", `${t("wish.tabProducts")}${wishlist.length ? ` (${wishlist.length})` : ""}`, "/wunschliste?tab=produkte"]] as const).map(([k, label, to]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => navigate(to)} className={cn("relative flex items-center gap-2 px-1 pb-3 text-[15px] font-bold", tab === k ? "text-link" : "text-muted hover:text-ink")}>
              {k === "cards" ? <LuHeart className="size-4" /> : <LuShoppingBag className="size-4" />} {label}
              {tab === k && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-brand" />}
            </button>
          ))}
        </div>
        <div className="mb-5"><NotifyToggle /></div>
        {tab === "cards" ? <CardWishes /> : <ProductWishes />}
        </>
        )}
      </div>
    </>
  );
}
