// Account → Settings: the customer's saved shipping / billing address (shop38.sql). Fills the checkout form.
import { useEffect, useState } from "react";
import { isNetworkError } from "../../lib/net";
import { LuLoaderCircle, LuMapPin, LuX } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { cn } from "../../lib/cn";
import { button } from "../ui/Button";
import { AddressFields, Field, addressErrors, toAddress, type Address } from "../shop/AddressForm";

type Saved = { ship: Address; bill: Address | null };

export function SavedAddress() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [saved, setSaved] = useState<Saved | null | "missing">(null); // "missing" = shop38.sql not run yet
  const [edit, setEdit] = useState<{ ship: Address; bill: Address; same: boolean } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState("");

  useEffect(() => {
    if (!user || !supabase) return;
    let alive = true;
    void supabase.from("profiles").select("first_name,last_name,phone,shipping_address,billing_address").eq("id", user.id).maybeSingle().then(({ data, error }) => {
      if (!alive) return;
      if (error) return setSaved("missing");
      const d = (data ?? {}) as { first_name?: string | null; last_name?: string | null; phone?: string | null; shipping_address?: unknown; billing_address?: unknown };
      const ship = toAddress(d.shipping_address);
      ship.first_name ||= d.first_name ?? "";
      ship.last_name ||= d.last_name ?? "";
      ship.phone ||= d.phone ?? "";
      setSaved({ ship, bill: d.billing_address ? toAddress(d.billing_address) : null });
    });
    return () => { alive = false; };
  }, [user]);

  useEffect(() => {
    if (!edit) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setEdit(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [edit]);

  if (!user || saved === "missing") return null;
  const country = (c: string) => { try { return new Intl.DisplayNames([lang], { type: "region" }).of(c) ?? c; } catch { return c; } };
  const lines = (a: Address) => [`${a.first_name} ${a.last_name}`.trim(), a.company, a.street, a.extra, `${a.zip} ${a.city}`.trim(), a.street ? country(a.country) : ""].filter(Boolean);
  const has = saved && saved.ship.street.trim();

  const save = async () => {
    if (!edit || !supabase) return;
    const errs = { ...addressErrors(edit.ship, "ship", t("cart.required")), ...(edit.same ? {} : addressErrors(edit.bill, "bill", t("cart.required"))) };
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setFail("");
    const clean = (a: Address) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    const { error } = await supabase.from("profiles").update({
      first_name: edit.ship.first_name.trim(),
      last_name: edit.ship.last_name.trim(),
      full_name: `${edit.ship.first_name} ${edit.ship.last_name}`.trim(),
      phone: edit.ship.phone.trim() || null,
      shipping_address: clean(edit.ship),
      billing_address: edit.same ? null : clean(edit.bill),
    }).eq("id", user.id);
    setBusy(false);
    if (error) return setFail(isNetworkError(error) ? t("net.offlineTitle") : t("net.errorText"));
    setSaved({ ship: edit.ship, bill: edit.same ? null : edit.bill });
    setEdit(null);
  };

  return (
    <div className="rounded-[10px] border border-line bg-surface p-3 text-[13.5px]">
      <b className="flex items-center gap-1.5"><LuMapPin aria-hidden="true" className="size-4 text-link" /> {t("auth.addressTitle")}</b>
      {saved === null ? (
        <p className="mt-1 h-10 animate-pulse rounded bg-sunken" aria-busy="true" />
      ) : has ? (
        <div className="mt-1 grid gap-2 text-muted">
          <address className="not-italic">{lines(saved.ship).map((l) => <span key={l} className="block">{l}</span>)}</address>
          {saved.bill && (
            <address className="not-italic">
              <span className="block font-semibold text-ink">{t("auth.billingTitle")}</span>
              {lines(saved.bill).map((l) => <span key={l} className="block">{l}</span>)}
            </address>
          )}
        </div>
      ) : (
        <p className="mt-0.5 text-muted">{t("auth.addressSub")}</p>
      )}
      {saved !== null && (
        <button type="button" onClick={() => { setErrors({}); setFail(""); setEdit({ ship: { ...saved.ship }, bill: saved.bill ? { ...saved.bill } : toAddress(null), same: !saved.bill }); }} className={cn(button({ variant: "outline", size: "sm" }), "mt-2.5")}>
          {t("account.addressChange")}
        </button>
      )}

      {edit && (
        <div role="dialog" aria-modal="true" aria-labelledby="addr-title" className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-night/60 p-4" onClick={() => setEdit(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[640px] rounded-tile border border-line bg-surface p-5 shadow-pop">
            <div className="flex items-start justify-between gap-3">
              <h2 id="addr-title" className="text-[18px] font-bold">{t("auth.addressTitle")}</h2>
              <button type="button" onClick={() => setEdit(null)} aria-label={t("header.close")} className="grid size-9 place-items-center rounded-full hover:bg-sunken"><LuX className="size-5" /></button>
            </div>
            <div className="mt-3 space-y-3">
              <AddressFields a={edit.ship} set={(ship) => setEdit({ ...edit, ship })} errors={errors} prefix="ship" />
              <Field label={t("cart.phone")} type="tel" value={edit.ship.phone} onChange={(v) => setEdit({ ...edit, ship: { ...edit.ship, phone: v } })} autoComplete="tel" />
              <label className="flex cursor-pointer items-center gap-2.5 text-[14px]">
                <input type="checkbox" checked={edit.same} onChange={(e) => setEdit({ ...edit, same: e.target.checked })} className="size-[18px] accent-brand" />
                {t("cart.billingSame")}
              </label>
              {!edit.same && (
                <div className="border-t border-line pt-3">
                  <p className="mb-3 text-[15px] font-bold">{t("auth.billingTitle")}</p>
                  <AddressFields a={edit.bill} set={(bill) => setEdit({ ...edit, bill })} errors={errors} prefix="bill" />
                </div>
              )}
            </div>
            {fail && <p role="alert" className="mt-3 rounded-[8px] bg-sale/10 px-3 py-2 text-sale">{fail}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setEdit(null)} className={button({ variant: "outline" })}>{t("account.cancel")}</button>
              <button type="button" onClick={() => void save()} disabled={busy} className={button()}>
                {busy && <LuLoaderCircle className="size-4 animate-spin" />}{t("account.save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
