// Single cards and Graded cards: catalogue tile (grid view) and catalogue table (list view).
// Redesign 22 Dec 2026: the card artwork carries the colour; text in a fixed order – name, set · number,
// language, rarity · condition, price + cart. Thin borders instead of shadows, full names instead of codes.
import { useState } from "react";
import { LuShoppingCart, LuHeart, LuCheck, LuGlobe } from "react-icons/lu";
import { useI18n, pick } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useStore } from "../../lib/store";
import { formatPrice } from "../../lib/format";
import { productImage, canBuy, type Product } from "../../data/types";
import { CONDITION_DOT, languageName, rarityName, variantLabel } from "../../data/cardLabels";
import { LangFlag } from "../ui/LangFlag";
import { FinishSheen, finishOf } from "../ui/Finish";
import { CardImage } from "../ui/CardImage";
import { cn } from "../../lib/cn";
import { langRegion, type CardGroup } from "../../data/cardGroups";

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

/** "Brilliant Stars · TG23/TG30" */
const setLine = (p: Product) => [p.set_name, p.card_number].filter(Boolean).join(" · ");

/** Flag + full language name ("German", "Japanese" …) in the website language. */
export function CardLanguage({ code, className }: { code: string | null | undefined; className?: string }) {
  const { lang } = useI18n();
  const name = languageName(code, lang);
  if (!name) return null;
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <LangFlag code={code} showCode={false} />
      <span>{name}</span>
    </span>
  );
}

/** EU flag (12 gold stars on blue) – European prints in several languages. Fixed colours like the language flags. */
function EuFlag() {
  return (
    <svg viewBox="0 0 30 20" aria-hidden="true" className="h-[13px] w-[19.5px] shrink-0 rounded-[2px] shadow-[0_0_0_1px_rgba(42,15,46,0.12)]">
      <rect width="30" height="20" fill="#003399" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return <circle key={i} cx={15 + 6 * Math.sin(a)} cy={10 - 6 * Math.cos(a)} r="1.05" fill="#FFCC00" />;
      })}
    </svg>
  );
}

/**
 * Copies in several languages (owner, 30 Dec 2026): EU flag for European prints, an "Asia" mark for Asian prints
 * (there is no official Asian flag), then the language codes – one language shows its flag and name as before.
 */
export function GroupLanguages({ langs }: { langs: string[] }) {
  const { t, lang } = useI18n();
  if (langs.length <= 1) return <CardLanguage code={langs[0]} />;
  const eu = langs.filter((l) => langRegion(l) === "eu"), asia = langs.filter((l) => langRegion(l) === "asia");
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
      {eu.length > 0 && (
        <span className="inline-flex items-center gap-1.5" title={t("singles.euPrints")}>
          <EuFlag /><span>{eu.length > 1 ? eu.join(" · ") : languageName(eu[0], lang)}</span>
        </span>
      )}
      {asia.length > 0 && (
        <span className="inline-flex items-center gap-1" title={t("singles.asiaPrints")}>
          <span className="inline-flex items-center gap-0.5 rounded-[3px] bg-sunken px-1 text-[10.5px] font-bold leading-[13px] text-ink"><LuGlobe aria-hidden="true" className="size-2.5" />{t("singles.asia")}</span>
          <span>{asia.join(" · ")}</span>
        </span>
      )}
    </span>
  );
}

/** Condition with its grade colour: "● Near Mint". Graded cards: grader + grade. */
export function CardCondition({ p, className }: { p: Product; className?: string }) {
  const { t } = useI18n();
  if (p.kind === "graded") return p.grader ? <span className={className}>{p.grader} {p.grade}</span> : null;
  if (!p.condition) return null;
  const full = t(`condName.${p.condition}`);
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", CONDITION_DOT[p.condition] ?? "bg-faint")} />
      {full !== `condName.${p.condition}` ? full : p.condition}
    </span>
  );
}

function CartButton({ p, name, className }: { p: Product; name: string; className?: string }) {
  const { t } = useI18n();
  const a = useSingleActions(p);
  return (
    <button onClick={a.add} disabled={!a.ok} aria-label={`${t("product.addToCart")}: ${name}`}
      className={cn("relative z-10 grid size-9 shrink-0 place-items-center rounded-[6px] transition disabled:cursor-not-allowed disabled:bg-sunken disabled:text-faint motion-reduce:transition-none", a.added ? "bg-ok text-white" : "bg-accent text-on-accent hover:bg-accent-hover", className)}>
      {a.added ? <LuCheck className="size-[18px]" /> : <LuShoppingCart className="size-[18px]" />}
    </button>
  );
}

function WishButton({ p, className }: { p: Product; className?: string }) {
  const { t } = useI18n();
  const a = useSingleActions(p);
  return (
    <button onClick={a.toggleWish} aria-pressed={a.wished} aria-label={a.wished ? t("product.wishRemove") : t("product.wishAdd")}
      className={cn("relative z-10 grid size-8 place-items-center rounded-full text-ink transition hover:text-link", className)}>
      <LuHeart className={cn("size-[17px]", a.wished && "fill-brand text-link")} />
    </button>
  );
}

export function SingleTile({ p, eager, group }: { p: Product; eager?: boolean; group?: CardGroup }) {
  const { t, lang } = useI18n();
  const many = !!group && group.copies > 1;
  const name = pick(p, "name", lang);
  const rarity = p.kind === "graded" ? (p.cert_number ? `Cert #${p.cert_number}` : null) : rarityName(p.rarity, p.game, lang);
  const variant = variantLabel(p.variant);
  return (
    <article className="group relative flex w-full min-w-0 flex-col rounded-[8px] border border-line bg-surface p-2.5 transition-colors hover:border-brand/40 motion-reduce:transition-none">
      <WishButton p={p} className="absolute right-3.5 top-3.5 bg-surface/90 shadow-[0_1px_3px_rgba(42,15,46,0.18)]" />
      <Link to={`/product/${p.slug}`} tabIndex={-1} aria-hidden="true" className="relative block overflow-hidden rounded-[4.5%/3.2%] bg-sunken">
        <CardImage src={productImage(p)} alt="" eager={eager} fit="contain" className="aspect-[63/88]" />
        <FinishSheen finish={finishOf(p.variant)} />
        {variant && <span className="absolute bottom-1.5 left-1.5 rounded-[4px] bg-night/80 px-1.5 py-0.5 text-[10.5px] font-semibold text-night-ink">{variant}</span>}
      </Link>
      <div className="mt-2.5 flex flex-1 flex-col gap-1 px-0.5 text-[12.5px]">
        <h3 className="line-clamp-2 min-h-[2.6em] text-[14px] font-bold leading-[1.3]">
          <Link to={`/product/${p.slug}`} className="after:absolute after:inset-0 hover:text-link">{name}</Link>
        </h3>
        <p className="line-clamp-1 text-muted">{setLine(p) || "\u00a0"}</p>
        <p className="line-clamp-1 min-h-[1.4em]">{many ? <GroupLanguages langs={group!.langs} /> : p.card_language ? <CardLanguage code={p.card_language} /> : "\u00a0"}</p>
        <p className="flex min-h-[1.4em] flex-wrap items-center gap-x-1.5 text-muted">
          {rarity && <span>{rarity}</span>}
          {rarity && (p.condition || p.grader) && <span aria-hidden="true">·</span>}
          <CardCondition p={p} className="text-ink" />
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1.5">
          <span className="min-w-0">
            {many && <span className="block text-[11.5px] font-medium leading-tight text-muted">{t("singles.from")}</span>}
            <span className="block truncate text-[17px] font-extrabold leading-tight tracking-tight">{formatPrice(p.price_cents, lang)}</span>
            {many && <Link to={`/product/${p.slug}`} className="relative z-[1] block text-[11.5px] font-semibold leading-tight text-link hover:underline">{t("singles.copies", { n: group!.copies })}</Link>}
          </span>
          <CartButton p={p} name={name} />
        </div>
      </div>
    </article>
  );
}

/**
 * List view: a catalogue table for comparing and buying several cards quickly.
 * Wide screens: one row per card with column headings; phones: compact rows (thumbnail, name, details, price).
 */
export function SinglesTable({ items, groups }: { items: Product[]; groups?: Map<string, CardGroup> }) {
  const { t, lang } = useI18n();
  const th = "px-2 py-2.5 text-left text-[11.5px] font-bold uppercase tracking-[0.06em] text-muted";
  return (
    <div className="overflow-hidden rounded-[8px] border border-line bg-surface">
      <table className="w-full border-collapse text-[13px]">
        <thead className="hidden border-b border-line bg-sunken/60 md:table-header-group">
          <tr>
            <th className={cn(th, "w-[64px] pl-3")}><span className="sr-only">{t("pdp.photo")}</span></th>
            <th className={th}>{t("singles.colCard")}</th>
            <th className={cn(th, "hidden xl:table-cell")}>{t("list.set")}</th>
            <th className={th}>{t("singles.rarity")}</th>
            <th className={th}>{t("singles.language")}</th>
            <th className={th}>{t("singles.condition")}</th>
            <th className={cn(th, "hidden 2xl:table-cell")}>{t("singles.colVariant")}</th>
            <th className={cn(th, "text-right")}>{t("singles.colQty")}</th>
            <th className={cn(th, "text-right")}>{t("list.price")}</th>
            <th className={cn(th, "w-[52px] pr-3")}><span className="sr-only">{t("product.addToCart")}</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((p) => {
            const name = pick(p, "name", lang);
            const rarity = p.kind === "graded" ? (p.cert_number ? `Cert #${p.cert_number}` : "") : rarityName(p.rarity, p.game, lang) ?? "";
            const g = groups?.get(p.id);
            const many = !!g && g.copies > 1;
            return (
              <tr key={p.id} className="relative border-b border-line last:border-0 hover:bg-sunken/40">
                <td className="py-2 pl-3 pr-2 align-middle">
                  <CardImage src={productImage(p)} alt="" fit="contain" className="aspect-[63/88] w-11 rounded-[3px] bg-sunken" />
                </td>
                <td className="min-w-0 px-2 py-2 align-middle">
                  <Link to={`/product/${p.slug}`} className="line-clamp-2 font-bold hover:text-link">{name}</Link>
                  <span className="block text-[12px] text-muted">
                    {p.card_number}
                    <span className="xl:hidden">{p.card_number && p.set_name ? " · " : ""}{p.set_name}</span>
                  </span>
                  {many && <span className="block text-[12px] font-semibold text-link">{t("singles.copies", { n: g!.copies })}</span>}
                  {/* phones: the details under the name */}
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted md:hidden">
                    {rarity && <span>{rarity}</span>}
                    {many ? <GroupLanguages langs={g!.langs} /> : <CardLanguage code={p.card_language} />}
                    <CardCondition p={p} className="text-ink" />
                  </span>
                </td>
                <td className="hidden px-2 py-2 align-middle text-muted xl:table-cell">{p.set_name}</td>
                <td className="hidden px-2 py-2 align-middle md:table-cell">{rarity}</td>
                <td className="hidden whitespace-nowrap px-2 py-2 align-middle md:table-cell">{many ? <GroupLanguages langs={g!.langs} /> : <CardLanguage code={p.card_language} />}</td>
                <td className="hidden whitespace-nowrap px-2 py-2 align-middle md:table-cell"><CardCondition p={p} /></td>
                <td className="hidden px-2 py-2 align-middle text-muted 2xl:table-cell">{variantLabel(p.variant) ?? "—"}</td>
                <td className="hidden px-2 py-2 text-right align-middle tabular-nums md:table-cell">{g ? g.units : p.stock}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right align-middle text-[14.5px] font-extrabold tabular-nums">
                  {many && <span className="block text-[11px] font-medium text-muted">{t("singles.from")}</span>}
                  {formatPrice(p.price_cents, lang)}
                </td>
                <td className="py-2 pl-2 pr-3 align-middle"><CartButton p={p} name={name} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
