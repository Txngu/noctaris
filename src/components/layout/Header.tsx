import { useState, type FormEvent, type ReactNode } from "react";
import { LuSearch, LuUser, LuHeart, LuShoppingCart, LuMenu } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link, navigate } from "../../lib/router";
import { useStore } from "../../lib/store";
import { Logo } from "./Logo";
import { MobileMenu } from "./MobileMenu";

function SearchBox({ className, autoFocus }: { className?: string; autoFocus?: boolean }) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = q.trim();
    if (v) navigate(`/suche?q=${encodeURIComponent(v)}`);
  };
  return (
    <form role="search" onSubmit={submit} className={className}>
      <label className="group flex h-12 items-center rounded-[10px] border border-line bg-sunken pl-4 pr-1.5 transition focus-within:border-brand/50 focus-within:bg-surface focus-within:ring-4 focus-within:ring-brand/10">
        <span className="sr-only">{t("header.search")}</span>
        <input
          type="search"
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("header.search")}
          className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
        <button type="submit" aria-label={t("header.search")} className="grid size-9 place-items-center rounded-lg text-ink hover:bg-line/60">
          <LuSearch className="size-5" />
        </button>
      </label>
    </form>
  );
}

function HeaderAction({ to, icon, label, badge }: { to: string; icon: ReactNode; label: string; badge?: number }) {
  return (
    <Link
      to={to}
      className="relative flex items-center gap-2 rounded-lg px-2 py-2 text-[13.5px] font-semibold text-ink hover:text-brand"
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

export function Header({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const { cartCount, wishlist } = useStore();
  const [menu, setMenu] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);

  return (
    <header className="bg-surface">
      <div className={`container-x flex items-center gap-3 transition-[height] duration-200 md:gap-8 ${compact ? "h-[60px] md:h-[64px]" : "h-[68px] md:h-24"}`}>
        <button
          className="-ml-1 grid size-10 place-items-center rounded-lg text-ink hover:bg-sunken lg:hidden"
          onClick={() => setMenu(true)}
          aria-label={t("header.menu")}
        >
          <LuMenu className="size-6" />
        </button>

        <Link to="/" aria-label="Noctaris – Startseite" className="shrink-0">
          <span className={compact ? "" : "md:hidden"}><Logo compact /></span>
          {!compact && <span className="hidden md:inline"><Logo /></span>}
        </Link>

        <SearchBox className="hidden flex-1 md:block md:max-w-[560px] lg:ml-6" />

        <div className="ml-auto flex items-center gap-0.5 md:gap-3 xl:gap-5">
          <button
            className="grid size-10 place-items-center rounded-lg text-ink hover:bg-sunken md:hidden"
            onClick={() => setMobileSearch((s) => !s)}
            aria-label={t("header.search")}
            aria-expanded={mobileSearch}
          >
            <LuSearch className="size-[22px]" />
          </button>
          <span className="hidden sm:contents">
            <HeaderAction to="/konto" icon={<LuUser className="size-[22px]" />} label={t("header.account")} />
            <HeaderAction to="/wunschliste" icon={<LuHeart className="size-[22px]" />} label={t("header.wishlist")} badge={wishlist.length || undefined} />
          </span>
          <HeaderAction to="/warenkorb" icon={<LuShoppingCart className="size-[22px]" />} label={t("header.cart")} badge={cartCount} />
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
