import { FUNCTIONS } from "../../config";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  LuTrash2, LuMinus, LuPlus, LuX, LuTruck, LuPercent, LuUser, LuClipboardList, LuCreditCard, LuLock,
  LuCircleCheck, LuShoppingCart, LuLoaderCircle, LuCircleHelp,
} from "react-icons/lu";
import { useI18n, pick } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useStore, type CartLine, type CartNotice } from "../../lib/store";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { useSettings } from "../../data/useSettings";
import { checkDiscount, fetchProductsByIds, fetchShippingRates } from "../../data/shop";
import { productImage, availability, canBuy, type Product, type ShippingRate } from "../../data/types";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { TrustRow } from "../../components/home/TrustRow";
import { ButtonLink, button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";

const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

type Address = { first_name: string; last_name: string; company: string; vat_id: string; street: string; extra: string; zip: string; city: string; country: string; phone: string };
const emptyAddress = (): Address => ({ first_name: "", last_name: "", company: "", vat_id: "", street: "", extra: "", zip: "", city: "", country: "LU", phone: "" });
const DRAFT_KEY = "noctaris-checkout";
/** The pieces sent to the payment page (removed from the cart once the payment is confirmed). */
const CHECKOUT_KEY = "noctaris-paying";

function Steps({ step }: { step: number }) {
  const { t } = useI18n();
  const labels = [t("cart.step1"), t("cart.step2"), t("cart.step3"), t("cart.step4")];
  return (
    <ol className="mx-auto flex max-w-3xl items-start justify-between">
      {labels.map((l, i) => (
        <li key={l} className="relative flex flex-1 flex-col items-center gap-1.5">
          {i > 0 && <span className={cn("absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2", i < step ? "bg-brand" : "bg-line")} aria-hidden="true" />}
          <span className={cn("relative z-10 grid size-8 place-items-center rounded-full text-[13px] font-bold", i < step ? "bg-brand text-white" : "bg-sunken text-muted ring-1 ring-line")}>{i + 1}</span>
          <span className={cn("text-[12.5px] font-semibold", i < step ? "text-link" : "text-muted")}>{l}</span>
        </li>
      ))}
    </ol>
  );
}

function Box({ icon, title, sub, side, children, className }: { icon: ReactNode; title: ReactNode; sub?: string; side?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-tile border border-line bg-surface p-5 shadow-tile md:p-6", className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 text-ink">{icon}</span>
          <div>
            <h2 className="text-[19px] font-extrabold tracking-tight">{title}</h2>
            {sub && <p className="text-[13px] text-muted">{sub}</p>}
          </div>
        </div>
        {side}
      </div>
      {children}
    </section>
  );
}

function Field({ label, value, onChange, error, required, type = "text", placeholder, autoComplete, className }: {
  label: string; value: string; onChange: (v: string) => void; error?: string; required?: boolean; type?: string; placeholder?: string; autoComplete?: string; className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1 block text-[13px] font-semibold">{label}{required && <span className="text-link"> *</span>}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={!!error}
        className={cn("h-11 w-full rounded-[8px] border bg-surface px-3 text-[14px] outline-none transition focus:border-brand/60 focus:ring-4 focus:ring-brand/10", error ? "border-sale" : "border-line")}
      />
      {error && <span className="mt-1 block text-[12px] text-sale">{error}</span>}
    </label>
  );
}

function AddressFields({ a, set, errors, prefix }: { a: Address; set: (a: Address) => void; errors: Record<string, string>; prefix: string }) {
  const { t, lang } = useI18n();
  const names = useMemo(() => new Intl.DisplayNames([lang], { type: "region" }), [lang]);
  const f = (k: keyof Address) => (v: string) => set({ ...a, [k]: v });
  const e = (k: string) => errors[`${prefix}.${k}`];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t("cart.firstName")} required value={a.first_name} onChange={f("first_name")} error={e("first_name")} autoComplete="given-name" />
      <Field label={t("cart.lastName")} required value={a.last_name} onChange={f("last_name")} error={e("last_name")} autoComplete="family-name" />
      <Field label={t("cart.street")} required value={a.street} onChange={f("street")} error={e("street")} autoComplete="address-line1" />
      <Field label={t("cart.extra")} value={a.extra} onChange={f("extra")} placeholder={t("cart.extraPh")} autoComplete="address-line2" />
      <div className="grid grid-cols-[110px_1fr] gap-3">
        <Field label={t("cart.zip")} required value={a.zip} onChange={f("zip")} error={e("zip")} autoComplete="postal-code" />
        <Field label={t("cart.city")} required value={a.city} onChange={f("city")} error={e("city")} autoComplete="address-level2" />
      </div>
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold">{t("cart.country")}<span className="text-link"> *</span></span>
        <select value={a.country} onChange={(ev) => set({ ...a, country: ev.target.value })} autoComplete="country" className="h-11 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60">
          {EU.map((c) => ({ c, n: names.of(c) ?? c })).sort((x, y) => x.n.localeCompare(y.n, lang)).map(({ c, n }) => <option key={c} value={c}>{n}</option>)}
        </select>
      </label>
    </div>
  );
}

export function Cart() {
  const { t, lang } = useI18n();
  const { cart, setQty, removeFromCart, clearCart, cartNotices, dismissCartNotices, addCartNotices } = useStore();
  const { user } = useAuth();
  const settings = useSettings();
  const ids = cart.map((l) => l.productId);
  const q = useQuery(`cart-${ids.join(",")}`, (db) => fetchProductsByIds(db, ids), { cache: false });
  const ratesQ = useQuery("shipping-rates", fetchShippingRates);

  // Form state survives a reload (never contains payment data).
  const draft = useMemo(() => {
    try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}"); } catch { return {}; }
  }, []);
  const [email, setEmail] = useState<string>(draft.email ?? user?.email ?? "");
  const [ship, setShip] = useState<Address>(draft.ship ?? emptyAddress());
  const [bill, setBill] = useState<Address>(draft.bill ?? emptyAddress());
  const [sameBilling, setSameBilling] = useState<boolean>(draft.sameBilling ?? true);
  const [asCompany, setAsCompany] = useState<boolean>(draft.asCompany ?? false);
  const [rateCode, setRateCode] = useState<string>(draft.rateCode ?? "standard");
  const [terms, setTerms] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [discount, setDiscount] = useState<{ code: string; percent: number | null; amount_cents: number | null } | null>(null);
  const [codeMsg, setCodeMsg] = useState<"" | "bad">("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState("");

  useEffect(() => {
    if (user?.email && !email) setEmail(user.email);
  }, [user, email]);
  useEffect(() => {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ email, ship, bill, sameBilling, asCompany, rateCode })); } catch { /* ignore */ }
  }, [email, ship, bill, sameBilling, asCompany, rateCode]);

  const products = q.status === "ok" ? new Map(q.data.map((p) => [p.id, p])) : new Map<string, Product>();
  const lines = cart.map((l) => ({ ...l, p: products.get(l.productId) })).filter((l) => q.status !== "ok" || l.p);
  const subtotal = lines.reduce((n, l) => n + (l.p ? l.p.price_cents * l.qty : 0), 0);
  const discountCents = discount ? (discount.percent ? Math.round((subtotal * discount.percent) / 100) : Math.min(subtotal, discount.amount_cents ?? 0)) : 0;
  const rates = (ratesQ.status === "ok" ? ratesQ.data : []).filter((r) => r.countries.includes(ship.country));
  const freeOk = subtotal >= settings.free_shipping_from_cents;
  const rateUsable = (r: ShippingRate) => r.price_cents > 0 || freeOk;
  const rate = rates.find((r) => r.code === rateCode && rateUsable(r)) ?? rates.find(rateUsable);
  const shipping = rate?.price_cents ?? 0;
  const total = subtotal - discountCents + shipping;
  const problems = lines.filter((l) => l.p && (!canBuy(l.p) || l.qty > l.p.stock));
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const addressDone = EMAIL.test(email.trim()) && (["first_name", "last_name", "street", "zip", "city"] as const).every((k) => ship[k].trim());
  const step = !lines.length ? 1 : addressDone && rate ? 3 : 2;

  // Drop items that no longer exist; more in the cart than in stock → lowered to the stock (with a notice).
  useEffect(() => {
    if (q.status !== "ok") return;
    const lowered: CartNotice[] = [];
    for (const l of cart) {
      const p = products.get(l.productId);
      if (!p) { removeFromCart(l.productId); continue; }
      if (p.status === "active" && p.stock > 0 && l.qty > p.stock) { setQty(l.productId, p.stock); lowered.push({ productId: l.productId, kind: "reduced", qty: p.stock }); }
    }
    if (lowered.length) addCartNotices(lowered);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.status, q.status === "ok" ? q.data : null]);

  const redeem = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !codeInput.trim()) return;
    try {
      const d = await checkDiscount(supabase, codeInput);
      if (d) { setDiscount(d); setCodeMsg(""); setCodeInput(""); } else setCodeMsg("bad");
    } catch { setCodeMsg("bad"); }
  };

  const validate = () => {
    const err: Record<string, string> = {};
    if (!EMAIL.test(email.trim())) err.email = t("cart.invalidEmail");
    const req = (a: Address, prefix: string) =>
      (["first_name", "last_name", "street", "zip", "city"] as const).forEach((k) => { if (!a[k].trim()) err[`${prefix}.${k}`] = t("cart.required"); });
    req(ship, "ship");
    if (!sameBilling) req(bill, "bill");
    if (!terms) err.terms = t("cart.termsMissing");
    return err;
  };

  const pay = async () => {
    setPayError("");
    const err = validate();
    setErrors(err);
    if (Object.keys(err).length) {
      document.querySelector("[aria-invalid='true']")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!supabase || !rate) return;
    setBusy(true);
    const clean = (a: Address) => ({ ...a, company: asCompany ? a.company : "", vat_id: asCompany ? a.vat_id : "" });
    const base = `${window.location.origin}${window.location.pathname}`;
    const { data, error } = await supabase.functions.invoke(FUNCTIONS.checkout, {
      body: {
        items: lines.map((l) => ({ id: l.productId, qty: l.qty })),
        email: email.trim(),
        shipping_address: clean(ship),
        billing_address: sameBilling ? null : clean(bill),
        shipping_code: rate.code,
        discount_code: discount?.code ?? null,
        lang,
        success_url: `${base}#/bestellung/erfolg`,
        cancel_url: `${base}#/bestellung/abbruch`,
      },
    });
    if (error || !data?.url) {
      setBusy(false);
      let msg = (data as { error?: string } | null)?.error ?? "";
      try { msg = msg || (await (error as { context?: Response })?.context?.json())?.error || ""; } catch { /* ignore */ }
      // Someone else is paying for / just bought the last copies: show how many are still free.
      const stock = /^stock:([^:]+):(\d+)$/.exec(msg);
      if (stock) {
        const p = products.get(stock[1]);
        setPayError(t("cart.stockGone", { name: p ? pick(p, "name", lang) : "", n: Number(stock[2]) }));
        return;
      }
      setPayError(msg === "not_configured" || /not found|404|Failed to send/i.test(String(error?.message ?? msg)) ? t("cart.notSetUp") : t("cart.payError", { msg: msg || String(error?.message ?? "") }));
      return;
    }
    // Remember what is being paid for: after the payment exactly these pieces leave the cart (not items added later).
    try { sessionStorage.setItem(CHECKOUT_KEY, JSON.stringify(lines.map((l) => ({ productId: l.productId, qty: l.qty })))); } catch { /* ignore */ }
    window.location.href = data.url as string;
  };

  if (!cart.length) {
    return (
      <div className="container-x py-12">
        <Steps step={1} />
        <StateNotice kind="empty" className="mt-8" title={t("cart.empty")} text={t("cart.emptyText")} action={<ButtonLink to="/einzelkarten">{t("cart.continue")}</ButtonLink>} />
      </div>
    );
  }

  return (
    <>
      <div className="container-x py-6 md:py-8">
        <Steps step={step} />
        {cartNotices.length > 0 && (
          <div role="status" className="mt-5 flex items-start justify-between gap-3 rounded-tile border border-low/40 bg-low/10 px-4 py-3 text-[13.5px]">
            <div>
              <p className="font-bold">{t("cart.mergedTitle")}</p>
              {cartNotices.some((n) => n.kind === "removed") && <p className="mt-0.5">{t("cart.mergedRemoved", { n: cartNotices.filter((n) => n.kind === "removed").length })}</p>}
              {cartNotices.some((n) => n.kind === "reduced") && <p className="mt-0.5">{t("cart.mergedReduced", { n: cartNotices.filter((n) => n.kind === "reduced").length })}</p>}
            </div>
            <button onClick={dismissCartNotices} className="text-[13px] font-semibold text-link hover:underline">{t("cart.ok")}</button>
          </div>
        )}

        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_400px]">
          <div className="space-y-5">
            <Box
              icon={<LuShoppingCart className="size-6" />}
              title={<>{t("cart.title")} <span className="text-[15px] font-semibold text-muted">{t("cart.items", { n: count })}</span></>}
              side={<button onClick={clearCart} className="flex items-center gap-1.5 text-[13px] font-semibold text-link hover:underline"><LuTrash2 className="size-4" /> {t("cart.clear")}</button>}
            >
              {q.status === "loading" && <div className="h-28 animate-pulse rounded-[10px] bg-sunken" />}
              {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
              <ul className="divide-y divide-line">
                {lines.map(({ productId, qty, p }) => {
                  if (!p) return null;
                  const a = availability(p);
                  const bad = !canBuy(p) || qty > p.stock;
                  return (
                    <li key={productId} className="relative grid grid-cols-[84px_1fr] gap-4 py-4 first:pt-0 sm:grid-cols-[100px_1fr_auto_auto_auto] sm:items-center">
                      <Link to={`/produkt/${p.slug}`} className="block rounded-[10px] border border-line bg-surface">
                        <CardImage src={productImage(p)} alt="" className="aspect-square w-full" imgClassName="p-1.5" />
                      </Link>
                      <div className="min-w-0">
                        <p className="text-[12px] text-faint">{t(`games.${p.game}`)}</p>
                        <Link to={`/produkt/${p.slug}`} className="line-clamp-2 text-[14.5px] font-bold hover:text-link">{pick(p, "name", lang)}</Link>
                        <p className="text-[12.5px] text-muted">{[t(`kinds.${p.kind}`), p.card_language ?? p.product_language, p.condition].filter(Boolean).join(" | ")}</p>
                        <p className={cn("mt-1 flex items-center gap-1.5 text-[12.5px] font-semibold", bad ? "text-sale" : a === "low" ? "text-low dark:text-low" : "text-ok")}>
                          <span className={cn("size-2 rounded-full", bad ? "bg-sale" : a === "low" ? "bg-low" : "bg-ok")} />
                          {bad ? t("cart.unavailable") : a === "low" ? t("pdp.lowStock", { n: p.stock }) : a === "preorder" ? t("pdp.preorder") : t("pdp.inStock")}
                          {!bad && <span className="ml-2 flex items-center gap-1 font-normal text-muted"><LuTruck className="size-3.5" /> {t("cart.delivery")}</span>}
                        </p>
                      </div>
                      <div className="col-start-2 flex h-10 w-fit items-center rounded-[8px] border border-line sm:col-start-auto" role="group" aria-label={t("pdp.qty")}>
                        <button onClick={() => setQty(productId, qty - 1)} aria-label="−" className="grid h-full w-9 place-items-center text-muted hover:text-ink"><LuMinus className="size-4" /></button>
                        <span className="w-8 text-center text-[14px] font-bold">{qty}</span>
                        <button disabled={qty >= p.stock} onClick={() => setQty(productId, qty + 1)} aria-label="+" className="grid h-full w-9 place-items-center text-muted hover:text-ink disabled:opacity-40"><LuPlus className="size-4" /></button>
                      </div>
                      <p className="col-start-2 text-[16px] font-extrabold sm:col-start-auto sm:w-24 sm:text-right">{formatPrice(p.price_cents * qty, lang)}</p>
                      <button onClick={() => removeFromCart(productId)} aria-label={`${t("cart.remove")}: ${pick(p, "name", lang)}`} className="absolute right-0 grid size-9 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink sm:static">
                        <LuX className="size-5" />
                      </button>
                    </li>
                  );
                })}
              </ul>

              <form onSubmit={redeem} className="mt-4 flex flex-col gap-3 rounded-[12px] bg-tint/70 p-4 sm:flex-row sm:items-end">
                <span className="hidden size-12 shrink-0 place-items-center rounded-full bg-surface text-link sm:grid"><LuPercent className="size-6" /></span>
                <label className="flex-1">
                  <span className="mb-1 block text-[13px] font-bold text-tint-ink">{t("cart.coupon")}</span>
                  <input value={codeInput} onChange={(e) => { setCodeInput(e.target.value); setCodeMsg(""); }} placeholder={t("cart.couponPh")} className="h-11 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] uppercase outline-none placeholder:normal-case focus:border-brand/60" />
                </label>
                <button className={button({ size: "md" })}>{t("cart.redeem")}</button>
              </form>
              {codeMsg === "bad" && <p className="mt-2 text-[13px] text-sale">{t("cart.couponBad")}</p>}
              {discount && (
                <p className="mt-2 flex items-center gap-2 text-[13px] font-semibold text-ok">
                  <LuCircleCheck className="size-4" /> {t("cart.couponOk", { code: discount.code })}
                  <button onClick={() => setDiscount(null)} className="font-normal text-muted underline">{t("cart.couponRemove")}</button>
                </p>
              )}
            </Box>

            <Box
              icon={<LuUser className="size-6" />}
              title={t("cart.address")}
              sub={t("cart.addressSub")}
              side={<button onClick={() => setAsCompany((c) => !c)} className="text-[13px] font-semibold text-link hover:underline">{t("cart.company")}</button>}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("cart.email")} required type="email" value={email} onChange={setEmail} error={errors.email} autoComplete="email" />
                <Field label={t("cart.phone")} type="tel" value={ship.phone} onChange={(v) => setShip({ ...ship, phone: v })} autoComplete="tel" />
                {asCompany && (
                  <>
                    <Field label={t("cart.companyName")} value={ship.company} onChange={(v) => setShip({ ...ship, company: v })} autoComplete="organization" />
                    <Field label={t("cart.vat")} value={ship.vat_id} onChange={(v) => setShip({ ...ship, vat_id: v })} />
                  </>
                )}
              </div>
              <div className="mt-3"><AddressFields a={ship} set={setShip} errors={errors} prefix="ship" /></div>
              <label className="mt-4 flex items-center gap-2.5 text-[14px]">
                <input type="checkbox" checked={sameBilling} onChange={(e) => setSameBilling(e.target.checked)} className="size-[18px] accent-brand" />
                {t("cart.billingSame")}
              </label>
              {!sameBilling && (
                <div className="mt-4 border-t border-line pt-4">
                  <p className="mb-3 text-[15px] font-bold">{t("cart.billing")}</p>
                  <AddressFields a={bill} set={setBill} errors={errors} prefix="bill" />
                </div>
              )}
            </Box>
          </div>

          <div className="space-y-5 lg:sticky lg:top-[130px] lg:self-start">
            <Box icon={<LuClipboardList className="size-6" />} title={t("cart.summary")}>
              <ul className="space-y-3">
                {lines.map(({ productId, qty, p }) => p && (
                  <li key={productId} className="flex items-center gap-3">
                    <CardImage src={productImage(p)} alt="" className="size-14 shrink-0 rounded-[8px] border border-line" imgClassName="p-1" />
                    <div className="min-w-0 flex-1 text-[13px]">
                      <p className="text-faint">{t(`games.${p.game}`)}</p>
                      <p className="truncate font-semibold">{pick(p, "name", lang)}</p>
                      <p className="text-muted">{qty} × {formatPrice(p.price_cents, lang)}</p>
                    </div>
                    <p className="text-[14px] font-bold">{formatPrice(p.price_cents * qty, lang)}</p>
                  </li>
                ))}
              </ul>
              <dl className="mt-4 space-y-1.5 border-t border-line pt-4 text-[14px]">
                <div className="flex justify-between"><dt className="text-muted">{t("cart.subtotal")}</dt><dd>{formatPrice(subtotal, lang)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="flex items-center gap-1 text-muted">{t("cart.shipping")} <LuCircleHelp className="size-3.5" title={rate ? t("cart.days", { d: rate.days }) : ""} /></dt><dd className="text-right">{rate ? (shipping ? formatPrice(shipping, lang) : t("cart.free")) : <span className="text-muted">{t("cart.shippingLater")}</span>}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">{t("cart.discount")}</dt><dd className={discountCents ? "text-ok" : ""}>- {formatPrice(discountCents, lang)}</dd></div>
              </dl>
              <div className="mt-3 flex items-end justify-between border-t border-line pt-3">
                <div><p className="text-[17px] font-extrabold">{t("cart.total")}</p><p className="text-[12px] text-muted">{t("cart.vatNote")}</p></div>
                <p className="text-[26px] font-extrabold tracking-tight">{formatPrice(total, lang)}</p>
              </div>
            </Box>

            <Box icon={<LuTruck className="size-6" />} title={t("cart.shipMethod")} sub={t("cart.shipMethodSub")}>
              {ratesQ.status === "ok" && rates.length === 0 && <p className="text-[13.5px] text-sale">{t("cart.noShip")}</p>}
              <div className="space-y-2" role="radiogroup" aria-label={t("cart.shipMethod")}>
                {rates.map((r) => {
                  const usable = rateUsable(r);
                  const on = rate?.code === r.code;
                  return (
                    <label key={r.code} className={cn("flex cursor-pointer items-center gap-3 rounded-[10px] border p-3.5 transition", on ? "border-brand bg-tint/60" : "border-line hover:border-brand/40", !usable && "cursor-not-allowed opacity-55")}>
                      <input type="radio" name="ship" disabled={!usable} checked={on} onChange={() => setRateCode(r.code)} className="size-[18px] accent-brand" />
                      <span className="flex-1 text-[14px]">
                        <b className="block">{pick(r, "name", lang)}</b>
                        <span className="text-[12.5px] text-muted">
                          {r.price_cents === 0 ? (usable ? t("cart.days", { d: r.days }) : t("cart.freeMissing", { amount: formatPrice(settings.free_shipping_from_cents - subtotal, lang) })) : t("cart.days", { d: r.days })}
                        </span>
                      </span>
                      <span className={cn("text-[14px] font-bold", r.price_cents === 0 && "text-ok")}>{r.price_cents === 0 ? t("cart.free") : formatPrice(r.price_cents, lang)}</span>
                    </label>
                  );
                })}
              </div>
            </Box>

            <Box icon={<LuCreditCard className="size-6" />} title={t("cart.payment")}>
              {/* Stripe shows the payment methods on its own page (whatever is switched on in the Stripe dashboard). */}
              <p className="flex items-start gap-2 text-[13.5px] text-muted"><LuLock className="mt-0.5 size-4 shrink-0 text-ok" />{t("cart.stripeChoose")}</p>
              <label className="mt-4 flex items-start gap-2.5 text-[13px]">
                <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} aria-invalid={!!errors.terms} className="mt-0.5 size-[18px] shrink-0 accent-brand" />
                <span>
                  {t("cart.terms", { agb: "\u0000", widerruf: "\u0001" }).split(/(\u0000|\u0001)/).map((part, i) =>
                    part === "\u0000" ? <Link key={i} to="/info/agb" className="font-semibold text-link underline">{t("cart.termsAgb")}</Link>
                      : part === "\u0001" ? <Link key={i} to="/info/widerruf" className="font-semibold text-link underline">{t("cart.termsWiderruf")}</Link>
                        : part,
                  )}
                </span>
              </label>
              {errors.terms && <p className="mt-1 text-[12px] text-sale">{errors.terms}</p>}
              <button
                onClick={pay}
                disabled={busy || !rate || problems.length > 0 || q.status !== "ok"}
                className={cn(button({ variant: "accent", size: "lg" }), "mt-4 w-full")}
              >
                {busy && <LuLoaderCircle className="size-5 animate-spin" />}
                {busy ? t("cart.redirecting") : t("cart.toPayment")}
              </button>
              {payError && <p role="alert" className="mt-3 rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale">{payError}</p>}
            </Box>
          </div>
        </div>
      </div>
      <TrustRow />
    </>
  );
}

/** /bestellung/erfolg and /bestellung/abbruch */
export function OrderResult({ ok, orderNo }: { ok: boolean; orderNo?: string | null }) {
  const { t } = useI18n();
  const { clearCart, removeBought } = useStore();
  // Never trust the address bar: ask the shop whether Stripe really confirmed THIS payment.
  const session = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("session_id");
  const [state, setState] = useState<{ status: string; number: number | null; test: boolean } | null>(null);
  useEffect(() => {
    if (!ok || !session || !supabase) return;
    let alive = true, tries = 0;
    const ask = async () => {
      const { data, error } = await supabase!.rpc("order_check", { p_session: session });
      const row = Array.isArray(data) ? (data[0] as { number: number; status: string; test_mode: boolean } | undefined) : undefined;
      if (!alive) return;
      if (error) { setState({ status: "unknown", number: null, test: false }); return; } // before shop33.sql
      setState({ status: row?.status ?? "missing", number: row?.number ?? null, test: !!row?.test_mode });
      // Stripe usually confirms within seconds – keep asking for up to ~1 minute
      if ((row?.status ?? "pending") === "pending" && ++tries < 20) window.setTimeout(ask, 3000);
    };
    void ask();
    return () => { alive = false; };
  }, [ok, session]);
  const paid = ok && (state?.status === "paid" || state?.status === "shipped" || state?.status === "unknown");
  const waiting = ok && session && (!state || state.status === "pending");
  const failed = !ok || !session || (state && ["cancelled", "refunded", "missing"].includes(state.status));
  useEffect(() => {
    if (paid) {
      // The account cart was already cleaned by the database when Stripe confirmed (shop36.sql); this is the browser copy.
      let bought: CartLine[] | null = null;
      try { bought = JSON.parse(sessionStorage.getItem(CHECKOUT_KEY) ?? "null") as CartLine[] | null; } catch { /* ignore */ }
      if (Array.isArray(bought) && bought.length) removeBought(bought); else clearCart();
      try { sessionStorage.removeItem(DRAFT_KEY); sessionStorage.removeItem(CHECKOUT_KEY); } catch { /* ignore */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paid]);
  return (
    <div className="container-x py-10">
      <Steps step={paid ? 4 : 3} />
      <div className="mx-auto mt-10 max-w-lg rounded-tile border border-line bg-surface p-8 text-center shadow-tile">
        <span className={cn("mx-auto grid size-14 place-items-center rounded-full", paid ? "bg-ok/15 text-ok" : "bg-tint text-tint-ink")}>
          {paid ? <LuCircleCheck className="size-8" /> : waiting ? <LuLoaderCircle className="size-7 animate-spin" /> : <LuShoppingCart className="size-7" />}
        </span>
        <h1 className="mt-4 text-[26px] font-extrabold tracking-tight">{paid ? t("cart.thanksTitle") : waiting ? t("cart.checkingTitle") : t("cart.cancelTitle")}</h1>
        <p className="mt-2 text-muted">{paid ? t("cart.thanksText") : waiting ? t("cart.checkingText") : t("cart.cancelText")}</p>
        {paid && state?.test && <p className="mt-3 rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] font-semibold text-sale">{t("cart.testPayment")}</p>}
        {paid && (state?.number ?? orderNo) && <p className="mt-4 text-[15px]">{t("cart.orderNo")}: <b>#{state?.number ?? orderNo}</b></p>}
        {!waiting && <ButtonLink to={paid ? "/" : "/warenkorb"} className="mt-6">{paid ? t("page.home") : t("cart.toCart")}</ButtonLink>}
        {paid && (state?.number ?? orderNo) && <p className="mt-3"><Link to={`/bestellung/verfolgen?order=${state?.number ?? orderNo}`} className="text-[13.5px] font-semibold text-link hover:underline">{t("footer.trackOrder")}</Link></p>}
        {failed && ok && <p className="mt-3 text-[12.5px] text-faint">{t("cart.notConfirmed")}</p>}
      </div>
    </div>
  );
}
