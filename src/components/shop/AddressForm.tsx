// Address form shared by the checkout (Cart) and the sign-up form (Account).
import { useMemo } from "react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";

export const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];

export type Address = { first_name: string; last_name: string; company: string; vat_id: string; street: string; extra: string; zip: string; city: string; country: string; phone: string };
export const emptyAddress = (): Address => ({ first_name: "", last_name: "", company: "", vat_id: "", street: "", extra: "", zip: "", city: "", country: "LU", phone: "" });
/** A saved address (profile, partial JSON) as a complete form value. */
export const toAddress = (v: unknown): Address => ({ ...emptyAddress(), ...(v && typeof v === "object" ? (v as Partial<Address>) : {}) });
/** Required address fields (same rule in checkout and sign-up). */
export const ADDRESS_REQUIRED = ["first_name", "last_name", "street", "zip", "city"] as const;
/** Error keys ("<prefix>.<field>") for missing required fields. */
export function addressErrors(a: Address, prefix: string, msg: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ADDRESS_REQUIRED) if (!a[k].trim()) out[`${prefix}.${k}`] = msg;
  return out;
}

export function Field({ label, value, onChange, error, required, type = "text", placeholder, autoComplete, className }: {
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

export function AddressFields({ a, set, errors, prefix }: { a: Address; set: (a: Address) => void; errors: Record<string, string>; prefix: string }) {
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

