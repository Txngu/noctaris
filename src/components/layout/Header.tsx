import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { LuSearch, LuUser, LuHeart, LuShoppingCart, LuMenu, LuLoaderCircle } from "react-icons/lu";
import { pick, useI18n } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { fetchSuggestions, type Suggestion } from "../../data/shop";
import { productImage } from "../../data/types";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";
import { Link, navigate } from "../../lib/router";
import { useStore } from "../../lib/store";
import { Logo } from "./Logo";
import { MobileMenu } from "./MobileMenu";

function SearchBox({ className, autoFocus }: { className?: string; autoFocus?: boolean }) {
  const { t, lang } = useI18n();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [res, setRes] = useState<{ term: string; items: Suggestion[]; meant: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef<HTMLFormElement>(null);
  // ask the shop while typing (short pause first, so not every key press is a request)
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2 || !supabase) { setRes(null); return; }
    let alive = true;
    setLoading(true);
    const id = window.setTimeout(() => {
      fetchSuggestions(supabase!, term, lang).then((r) => { if (alive) { setRes({ term, ...r }); setActive(-1); } }).catch(() => undefined).finally(() => alive && setLoading(false));
    }, 180);
    return () => { alive = false; window.clearTimeout(id); };
  }, [q, lang]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const go = (to: string) => { setOpen(false); setQ(""); navigate(to); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const pickItem = active >= 0 ? res?.items[active] : null;
    if (pickItem) return go(`/product/${pickItem.slug}`);
    const v = q.trim();
    if (v) go(`/search?q=${encodeURIComponent(v)}`);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const n = res?.items.length ?? 0;
    if (e.key === "ArrowDown" && n) { e.preventDefault(); setOpen(true); setActive((a) => (a + 1) % n); }
    else if (e.key === "ArrowUp" && n) { e.preventDefault(); setActive((a) => (a <= 0 ? n - 1 : a - 1)); }
    else if (e.key === "Escape") setOpen(false);
  };
  const show = open && q.trim().length >= 2;
  return (
    <form ref={boxRef} role="search" onSubmit={submit} className={cn("relative", className)}>
      <label className="group flex h-12 items-center rounded-[10px] border border-line bg-sunken pl-4 pr-1.5 transition focus-within:border-brand/50 focus-within:bg-surface focus-within:ring-4 focus-within:ring-brand/10">
        <span className="sr-only">{t("header.search")}</span>
        <input
          type="search"
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder={t("header.search")}
          role="combobox"
          aria-expanded={show}
          aria-autocomplete="list"
          className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
        {loading && show && <LuLoaderCircle className="mr-1 size-4 animate-spin text-faint" />}
        <button type="submit" aria-label={t("header.search")} className="grid size-9 place-items-center rounded-lg text-ink hover:bg-line/60">
          <LuSearch className="size-5" />
        </button>
      </label>
      {show && res && (
        <div role="listbox" className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-[12px] border border-line bg-surface shadow-pop">
          {res.meant && (
            <button type="button" onClick={() => setQ(res.meant!)} className="block w-full border-b border-line px-4 py-2 text-left text-[12.5px] text-muted hover:bg-sunken">
              {t("search.meant")} <b className="text-link">{res.meant}</b>?
            </button>
          )}
          {res.items.length === 0 ? (
            <p className="px-4 py-3 text-[13.5px] text-muted">{t("search.noneYet", { q: res.term })}</p>
          ) : (
            <ul className="max-h-[60vh] overflow-auto py-1" onMouseLeave={() => setActive(-1)}>
              {res.items.map((p, i) => {
                const img = productImage(p);
                return (
                  <li key={p.slug} role="option" aria-selected={i === active}>
                    <button type="button" onMouseEnter={() => setActive(i)} onClick={() => go(`/product/${p.slug}`)}
                      className={cn("flex w-full items-center gap-3 px-3 py-2 text-left", i === active ? "bg-sunken" : "hover:bg-sunken")}>
                      <span className="grid h-12 w-9 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-sunken">
                        {img ? <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-semibold"><Highlight text={pick(p, "name", lang)} part={res.term} /></span>
                        <span className="block truncate text-[12px] text-muted">{[p.set_name, p.card_number && `#${p.card_number}`].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[13.5px] font-bold">{formatPrice(p.price_cents, lang)}</span>
                        <span className={cn("block text-[11px] font-semibold", p.stock > 0 ? "text-ok" : "text-faint")}>{p.stock > 0 ? t("search.inStock") : t("search.soldOut")}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {/* Always the full results page – never the item the mouse passed last (bug: it opened the last card). */}
          <button type="button" onMouseEnter={() => setActive(-1)} onClick={() => go(`/search?q=${encodeURIComponent(q.trim())}`)} className="block w-full border-t border-line px-4 py-2.5 text-left text-[13px] font-semibold text-link hover:bg-sunken">
            {t("search.all", { q: res.term })} ↵
          </button>
        </div>
      )}
    </form>
  );
}

/** The typed letters in bold inside a name ("Vi" → **Vi**ctini). */
function Highlight({ text, part }: { text: string; part: string }) {
  const i = text.toLowerCase().indexOf(part.toLowerCase());
  if (i < 0 || !part) return <>{text}</>;
  return <>{text.slice(0, i)}<b className="text-link">{text.slice(i, i + part.length)}</b>{text.slice(i + part.length)}</>;
}

function HeaderAction({ to, icon, label, badge }: { to: string; icon: ReactNode; label: string; badge?: number }) {
  return (
    <Link
      to={to}
      className="relative flex items-center gap-2 rounded-lg px-2 py-2 text-[13.5px] font-semibold text-ink hover:text-link"
      aria-label={badge !== undefined ? `${label} (${badge})` : label}
    >
      {icon}
      <span className="hidden xl:inline">{label}</span>
      {badge !== undefined && (
        <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[11px] font-bold leading-none text-white ring-2 ring-surface xl:-right-2.5 xl:-top-1.5">
          {badge}
        </span>
      )}
    </Link>
  );
}

export function Header() {
  const { t } = useI18n();
  const { cartCount, wishlist } = useStore();
  const [menu, setMenu] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);

  return (
    <header className="bg-surface">
      <div className="container-x flex h-[64px] items-center gap-3 md:h-[76px] md:gap-4 lg:gap-8">
        <button
          className="-ml-1 grid size-10 place-items-center rounded-lg text-ink hover:bg-sunken lg:hidden"
          onClick={() => setMenu(true)}
          aria-label={t("header.menu")}
        >
          <LuMenu className="size-6" />
        </button>

        <Link to="/" aria-label="Noctaris – Startseite" className="shrink-0">
          <span className="md:hidden"><Logo compact /></span>
          <span className="hidden md:inline"><Logo /></span>
        </Link>

        <SearchBox className="hidden min-w-0 flex-1 md:block md:max-w-[560px] lg:ml-6" />

        <div className="ml-auto flex shrink-0 items-center gap-0.5 md:gap-1 lg:gap-3 xl:gap-5">
          <button
            className="grid size-10 place-items-center rounded-lg text-ink hover:bg-sunken md:hidden"
            onClick={() => setMobileSearch((s) => !s)}
            aria-label={t("header.search")}
            aria-expanded={mobileSearch}
          >
            <LuSearch className="size-[22px]" />
          </button>
          <span className="hidden sm:contents">
            <HeaderAction to="/account" icon={<LuUser className="size-[22px]" />} label={t("header.account")} />
            <HeaderAction to="/wishlist" icon={<LuHeart className="size-[22px]" />} label={t("header.wishlist")} badge={wishlist.length || undefined} />
          </span>
          <HeaderAction to="/cart" icon={<LuShoppingCart className="size-[22px]" />} label={t("header.cart")} badge={cartCount} />
        </div>
      </div>

      {mobileSearch && (
        <div className="container-x pb-3 md:hidden">
          <SearchBox autoFocus />
        </div>
      )}

      <MobileMenu open={menu} onClose={() => setMenu(false)} />
    </header>
  );
}
