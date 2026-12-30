import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { LuCamera, LuCheck, LuShoppingCart, LuX, LuCameraOff, LuCircleDashed, LuImagePlus, LuPencil } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useStore } from "../../lib/store";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";
import { useQuery } from "../../data/useQuery";
import { OFFER_PAGE, fetchCardOfferSummary, fetchOffersById, type OfferSummary } from "../../data/shop";
import { availability, canBuy, type Product } from "../../data/types";
import { langLabel } from "../db/games";
import { FinishBadge, FinishSheen, finishOf } from "../ui/Finish";
import { LangFlag, langKey } from "../ui/LangFlag";
import { useMyCards } from "../db/useMyCards";
import { useIsAdmin } from "../../lib/useIsAdmin";
import { navigate } from "../../lib/router";
import { supabase } from "../../lib/supabase";
import { frontBack, imageFiles, mainOf, ownThumbOf, uploadProductPhoto } from "../../lib/productImages";

const COND_ORDER = ["MT", "NM", "EX", "GD", "LP", "PL", "PO", "MP", "HP", "DMG"];
/** Pokémon EU cards exist in these three printings at Noctaris. */
const EU_LANGS = ["EN", "DE", "FR"];

const norm = (l: string | null | undefined) => (l ? l.trim().toUpperCase() : "");

/** Admins: add the photo of this exact copy right here (no detour via the admin). */
function AdminPhotoUpload({ offer, onDone }: { offer: Product; onDone: (images: string[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async (files: File[]) => {
    if (!files.length || !supabase) return;
    setBusy(true); setErr("");
    try {
      const urls: string[] = [];
      for (const f of files) urls.push(await uploadProductPhoto(f));
      const images = [...(offer.images ?? []), ...urls];
      const { error } = await supabase.from("products").update({ images }).eq("id", offer.id);
      if (error) throw new Error(error.message);
      onDone(images);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <label
      title={err || "Admin: add a photo of this copy (or drop it here)"}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); void go(imageFiles(e.dataTransfer.files)); }}
      className={cn("grid size-9 cursor-pointer place-items-center rounded-[8px] border border-dashed text-link transition hover:bg-tint", err ? "border-sale text-sale" : "border-brand/50")}
    >
      {busy ? <LuCircleDashed className="size-[18px] animate-spin" /> : <LuImagePlus className="size-[18px]" />}
      <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { void go(imageFiles(e.target.files)); e.target.value = ""; }} />
    </label>
  );
}

/** Photo of the real copy: preview on hover, full size on click. */
function PhotoButton({ offer, label }: { offer: Product; label: string }) {
  const { t } = useI18n();
  const admin = useIsAdmin();
  const [open, setOpen] = useState(false);
  const [images, setImages] = useState(offer.images ?? []);
  // Front and back of this copy (marked in Admin → Images; without marks the first photo is the front).
  const { front, back } = frontBack(images);
  const src = mainOf(front);
  // Hover preview: drawn in a layer on top of the page (portal, fixed position) – inside the offers table it was
  // cut off by the table's scroll box and only the bottom of the photo showed (owner screenshot, 22 Dec 2026).
  const camRef = useRef<HTMLButtonElement>(null);
  const [peek, setPeek] = useState<DOMRect | null>(null);
  const canHover = typeof window !== "undefined" && window.matchMedia?.("(hover: hover)").matches;
  const showPeek = () => { if (canHover && camRef.current) setPeek(camRef.current.getBoundingClientRect()); };
  const hidePeek = () => setPeek(null);
  useEffect(() => {
    if (!peek) return;
    window.addEventListener("scroll", hidePeek, true);
    window.addEventListener("resize", hidePeek);
    return () => { window.removeEventListener("scroll", hidePeek, true); window.removeEventListener("resize", hidePeek); };
  }, [peek]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  if (!src) {
    if (admin) return <AdminPhotoUpload offer={{ ...offer, images }} onDone={setImages} />;
    return (
      <span title={t("pdp.noPhoto")} aria-label={t("pdp.noPhoto")} className="grid size-9 place-items-center rounded-[8px] text-faint">
        <LuCameraOff className="size-[18px]" />
      </span>
    );
  }
  return (
    <span className="relative inline-flex gap-1">
      <button
        ref={camRef}
        onMouseEnter={showPeek}
        onMouseLeave={hidePeek}
        onFocus={showPeek}
        onBlur={hidePeek}
        onClick={() => { hidePeek(); setOpen(true); }}
        aria-label={`${t("pdp.photo")}: ${label}`}
        className="grid size-9 place-items-center rounded-[8px] border border-line bg-surface text-link transition hover:border-brand/50 hover:bg-tint"
      >
        <LuCamera className="size-[18px]" />
      </button>
      {admin && <AdminPhotoUpload offer={{ ...offer, images }} onDone={setImages} />}
      {admin && (
        <button onClick={() => navigate(`/admin?tab=products&open=${offer.id}`)} title="Admin: change order, thumbnail or remove photos" className="grid size-9 place-items-center rounded-[8px] text-muted hover:bg-tint hover:text-link">
          <LuPencil className="size-[16px]" />
        </button>
      )}
      {/* Hover preview (pointer devices only): the whole photo (not cropped to a card shape), above the button,
          or below it when there is no room above. */}
      {peek &&
        createPortal(
          <span
            aria-hidden="true"
            className={cn("pointer-events-none fixed z-[60] rounded-[10px] border border-line bg-surface p-1.5 shadow-pop", back ? "w-80" : "w-44")}
            style={
              peek.top > 280
                ? { left: peek.left + peek.width / 2, top: peek.top - 8, transform: "translate(-50%, -100%)" }
                : { left: peek.left + peek.width / 2, top: peek.bottom + 8, transform: "translateX(-50%)" }
            }
          >
            <span className={cn("grid gap-1.5", back ? "grid-cols-2" : "grid-cols-1")}>
              {[front, back].filter(Boolean).map((u, k) => (
                <span key={k} className="block">
                  <span className="relative block overflow-hidden rounded-[6px] bg-sunken">
                    <img src={ownThumbOf(u) ?? ""} alt="" className="mx-auto block max-h-60 w-full object-contain" />
                    {k === 0 && <FinishSheen finish={finishOf(offer.variant)} />}
                  </span>
                  {back && <span className="mt-1 block text-center text-[11px] font-semibold text-muted">{k === 0 ? t("pdp.front") : t("pdp.back")}</span>}
                </span>
              ))}
            </span>
          </span>,
          document.body,
        )}
      {open && (
        <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[70] grid place-items-center bg-night/90 p-4" onClick={() => setOpen(false)}>
          <button aria-label={t("header.close")} className="absolute right-4 top-4 grid size-11 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <LuX className="size-6" />
          </button>
          <figure onClick={(e) => e.stopPropagation()} className="flex max-h-full flex-col items-center gap-3">
            <span className={cn("grid max-h-[80dvh] items-center gap-3", back ? "grid-cols-2" : "grid-cols-1")}>
              {[front, back].filter(Boolean).map((u, k) => (
                <span key={k} className="flex flex-col items-center gap-1.5">
                  <img src={mainOf(u) ?? ""} alt={`${label} – ${k === 0 ? t("pdp.front") : t("pdp.back")}`} className="max-h-[74dvh] max-w-full rounded-[10px] object-contain" />
                  {back && <span className="text-[12.5px] font-semibold text-white/80">{k === 0 ? t("pdp.front") : t("pdp.back")}</span>}
                </span>
              ))}
            </span>
            <figcaption className="text-[13.5px] text-white/80">{label} · {t("pdp.realPhoto")}</figcaption>
          </figure>
        </div>
      )}
    </span>
  );
}

function AddButton({ offer }: { offer: Product }) {
  const { t } = useI18n();
  const { addToCart, cart } = useStore();
  const [added, setAdded] = useState(false);
  const inCart = cart.find((l) => l.productId === offer.id)?.qty ?? 0;
  const left = Math.max(0, offer.stock - inCart);
  const ok = canBuy(offer) && left > 0;
  return (
    <button
      disabled={!ok}
      onClick={() => {
        addToCart(offer.id, 1);
        setAdded(true);
        window.setTimeout(() => setAdded(false), 2000);
      }}
      aria-label={t("product.addToCart")}
      title={!ok && inCart > 0 ? t("pdp.maxQty", { n: offer.stock }) : t("product.addToCart")}
      className={cn(
        "grid size-9 place-items-center rounded-[8px] transition disabled:cursor-not-allowed disabled:bg-sunken disabled:text-faint",
        added ? "bg-ok text-white" : "bg-accent text-on-accent hover:bg-accent-hover active:brightness-95",
      )}
    >
      {added ? <LuCheck className="size-[18px]" /> : <LuShoppingCart className="size-[18px]" />}
    </button>
  );
}

/** Collection status for one card language (signed-in customers only). */
export function OwnedBadge({ owned, long = false }: { owned: boolean; long?: boolean }) {
  const { t } = useI18n();
  const text = owned ? t("coll.haveIt") : t("coll.missingIt");
  return (
    <span
      title={text}
      className={cn(
        "mt-1 flex w-fit items-center gap-1 rounded-[6px] px-1.5 py-0.5 font-semibold",
        long ? "text-[13px]" : "text-[11px]",
        owned ? "bg-ok/12 text-ok" : "bg-low/12 text-low dark:text-low",
      )}
    >
      {owned ? <LuCheck className="size-3.5" /> : <LuCircleDashed className="size-3.5" />}
      {long ? text : owned ? t("coll.haveShort") : t("coll.missingShort")}
    </span>
  );
}

/**
 * Table of every copy of a card we sell: language, condition, real photo, price, stock.
 * Used on the shop's single-card page and in the card database.
 */
export function CardOffers({ cardId, region, game, currentId, title = true }: { cardId: number; region: string | null; game: string; currentId?: string; title?: boolean }) {
  const { t, lang } = useI18n();
  const { cart } = useStore();
  // All copies in short (language, condition, stock, price) – order, language chips, "from" price, count.
  const q = useQuery(`offers-${cardId}`, (db) => fetchCardOfferSummary(db, cardId), { cache: false });
  // Signed-in customers: do they already own this card in exactly this language? (never shown to guests)
  const ids = useMemo(() => [cardId], [cardId]);
  const my = useMyCards(ids);

  // Order: the copy on this page first, then English, German, French …, best condition first, cheapest first.
  const summary = q.status === "ok" ? q.data : null;
  const order = useMemo(() => {
    if (!summary) return [] as OfferSummary[];
    return [...summary].sort((a, b) => {
      if (a.id === currentId || b.id === currentId) return a.id === currentId ? -1 : 1;
      const la = EU_LANGS.indexOf(norm(a.card_language)), lb = EU_LANGS.indexOf(norm(b.card_language));
      if (la !== lb) return (la < 0 ? 99 : la) - (lb < 0 ? 99 : lb) || norm(a.card_language).localeCompare(norm(b.card_language));
      const ca = COND_ORDER.indexOf(a.condition ?? ""), cb = COND_ORDER.indexOf(b.condition ?? "");
      if (ca !== cb) return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
      return a.price_cents - b.price_cents;
    });
  }, [summary, currentId]);

  // Full rows, 10 at a time: the first page right away, more with "Show more" (loaded live).
  const [rows, setRows] = useState<Map<string, Product>>(new Map());
  const [shown, setShown] = useState(OFFER_PAGE);
  const [pageState, setPageState] = useState<"idle" | "loading" | "error">("idle");
  const [attempt, setAttempt] = useState(0); // "Try again" after a failed page
  const want = useMemo(() => order.slice(0, shown).map((o) => o.id), [order, shown]);
  useEffect(() => { setRows(new Map()); setShown(OFFER_PAGE); }, [cardId]);
  useEffect(() => {
    const missing = want.filter((id) => !rows.has(id));
    if (!missing.length || !supabase) return;
    let alive = true;
    setPageState("loading");
    fetchOffersById(supabase, missing).then(
      (list) => { if (!alive) return; setRows((m) => { const n = new Map(m); for (const p of list) n.set(p.id, p); return n; }); setPageState("idle"); },
      () => { if (alive) setPageState("error"); },
    );
    return () => { alive = false; };
  }, [want, rows, attempt]);

  if (q.status === "offline") return null;
  if (q.status === "loading" || (want.length > 0 && rows.size === 0 && pageState !== "error")) return <div className="h-40 animate-pulse rounded-tile bg-sunken" aria-busy="true" />;
  if (q.status === "error" || (rows.size === 0 && pageState === "error")) {
    return (
      <div className="rounded-tile border border-line bg-surface p-5 text-[13.5px] text-muted">
        {t("state.error")} <button onClick={() => { setPageState("idle"); if (q.status === "error") q.retry(); else setAttempt((n) => n + 1); }} className="font-semibold text-link hover:underline">{t("state.retry")}</button>
      </div>
    );
  }

  const all = order; // every copy, in short
  const offers = want.map((id) => rows.get(id)).filter((p): p is Product => !!p);
  const left = all.length - offers.length;

  const isEuPokemon = game === "pokemon" && region === "eu";
  // Starting price = cheapest copy that can be bought right now (our own prices only).
  const buyable = all.filter((o) => canBuy(o));
  const from = buyable.length ? Math.min(...buyable.map((o) => o.price_cents)) : null;
  const inStock = (l: string) => all.some((o) => norm(o.card_language) === l && canBuy(o));
  const langs = isEuPokemon ? EU_LANGS : [...new Set(all.map((o) => norm(o.card_language)).filter(Boolean))];

  return (
    <section className="rounded-tile border border-line bg-surface p-5 shadow-tile" aria-labelledby={`offers-${cardId}`}>
      {title && (
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id={`offers-${cardId}`} className="text-[17px] font-extrabold tracking-tight">{t("pdp.offers")}</h2>
          {all.length > 0 && (
            from != null ? (
              <p className="text-[13px] text-muted">{t("pdp.ourPriceFrom")} <b className="text-[22px] font-extrabold tracking-tight text-ink">{formatPrice(from, lang)}</b></p>
            ) : (
              <p className="text-[14px] font-bold text-sale">{t("pdp.soldOut")}</p>
            )
          )}
        </div>
      )}

      {langs.length > 0 && (
        <div className={cn("flex flex-wrap items-center gap-2", title && "mt-3")}>
          <span className="text-[12.5px] font-semibold text-muted">{t("pdp.languages")}:</span>
          {langs.map((l) => {
            const has = inStock(l);
            return (
              <span
                key={l}
                title={`${langLabel(l, lang)} – ${has ? t("pdp.langHave") : t("pdp.langNone")}`}
                className={cn(
                  "inline-flex items-center gap-1 rounded-[7px] border px-2 py-1 text-[12px] font-bold",
                  has ? "border-brand/30 bg-tint text-tint-ink" : "border-line text-faint line-through decoration-1",
                )}
              >
                {has && <LuCheck className="size-3.5" />}
                <LangFlag code={l} />
              </span>
            );
          })}
        </div>
      )}

      {all.length === 0 ? (
        <p className="mt-3 text-[13.5px] text-muted">{t("pdp.noOffers")}</p>
      ) : (
        <div className="-mx-5 mt-4 overflow-x-auto px-5">
          <table className="w-full border-separate sm:min-w-[480px] border-spacing-0 text-left text-[13.5px]">
            <thead>
              <tr className="text-[11.5px] uppercase tracking-wide text-faint">
                <th className="border-b border-line pb-2 font-semibold">{t("pdp.colLang")}</th>
                <th className="border-b border-line pb-2 font-semibold"><Link to="/conditions" className="underline decoration-dotted underline-offset-2 hover:text-link">{t("pdp.colCond")}</Link></th>
                <th className="hidden border-b border-line pb-2 font-semibold sm:table-cell">{t("finish.label")}</th>
                <th className="border-b border-line pb-2 text-center font-semibold">{t("pdp.colPhoto")}</th>
                <th className="border-b border-line pb-2 text-right font-semibold">{t("pdp.colPrice")}</th>
                <th className="hidden border-b border-line pb-2 pl-4 font-semibold sm:table-cell">{t("pdp.colStock")}</th>
                <th className="border-b border-line pb-2"><span className="sr-only">{t("product.addToCart")}</span></th>
              </tr>
            </thead>
            <tbody>
              {offers.map((o) => {
                const a = availability(o);
                const l = norm(o.card_language);
                const cond = o.grader ? `${o.grader} ${o.grade ?? ""}`.trim() : o.condition ?? "—";
                const label = [l, cond].filter(Boolean).join(" · ");
                const inCart = cart.find((c) => c.productId === o.id)?.qty ?? 0;
                const current = o.id === currentId;
                const stock = (
                  <>
                    <span className={cn("text-[12.5px] font-semibold", a === "sold_out" ? "text-sale" : a === "low" ? "text-low dark:text-low" : "text-ok")}>
                      {a === "sold_out" ? t("pdp.soldOut") : a === "preorder" ? t("pdp.preorder") : a === "coming_soon" ? t("pdp.comingSoon") : t("pdp.pieces", { n: o.stock })}
                    </span>
                    {inCart > 0 && <span className="block text-[11.5px] text-muted">{inCart} × {t("header.cart")}</span>}
                  </>
                );
                return (
                  <tr key={o.id} className={cn(current && "bg-tint/50")}>
                    <td className="border-b border-line py-2.5 pr-3">
                      <span className="inline-flex items-center gap-2">
                        {l ? <LangFlag code={l} className="rounded-[6px] bg-sunken px-1.5 py-0.5 text-[11.5px]" /> : <span className="rounded-[6px] bg-sunken px-1.5 py-0.5 text-[11.5px] font-bold">—</span>}
                        <span className="hidden text-muted sm:inline">{l ? langLabel(l, lang) : ""}</span>
                      </span>
                      {my.signedIn && l && <OwnedBadge owned={my.ownedIn(cardId, langKey(l)) > 0} />}
                    </td>
                    <td className="border-b border-line py-2.5 pr-3 font-semibold" title={o.condition ? t(`pdp.cond${o.condition}`) : undefined}>
                      <Link to="/conditions" className="hover:text-link">{cond}</Link>
                      <span className="mt-0.5 block sm:hidden"><FinishBadge finish={finishOf(o.variant)} label={o.variant} /></span>
                    </td>
                    <td className="hidden border-b border-line py-2.5 pr-3 sm:table-cell"><FinishBadge finish={finishOf(o.variant)} label={o.variant} /></td>
                    <td className="border-b border-line py-2.5 text-center"><PhotoButton offer={o} label={label} /></td>
                    <td className="border-b border-line py-2.5 text-right">
                      <Link to={`/product/${o.slug}`} className="font-extrabold hover:text-link">{formatPrice(o.price_cents, lang)}</Link>
                      <span className="block sm:hidden">{stock}</span>
                    </td>
                    <td className="hidden border-b border-line py-2.5 pl-4 sm:table-cell">{stock}</td>
                    <td className="border-b border-line py-2.5 pl-2 text-right"><AddButton offer={o} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {all.length > OFFER_PAGE && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <p className="text-muted" aria-live="polite">{t("pdp.showing", { n: offers.length, total: all.length })}</p>
          {left > 0 && (
            <button type="button" disabled={pageState === "loading"} onClick={() => setShown(all.length)}
              className="inline-flex h-9 items-center gap-2 rounded-[8px] border border-line bg-surface px-3.5 font-semibold text-ink hover:border-brand/40 hover:bg-tint disabled:opacity-60">
              {pageState === "loading" && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
              {t("pdp.showAll", { n: all.length })}
            </button>
          )}
          {pageState === "error" && (
            <p role="alert" className="w-full text-sale">{t("net.errorText")} <button type="button" onClick={() => { setPageState("idle"); setAttempt((n) => n + 1); }} className="font-semibold underline">{t("net.reload")}</button></p>
          )}
        </div>
      )}
      {all.length > 0 && <p className="mt-3 text-[12px] text-faint">{t("pdp.photoNote")} <Link to="/conditions" className="font-semibold text-link hover:underline">{t("cond.howWeGrade")}</Link></p>}
    </section>
  );
}
