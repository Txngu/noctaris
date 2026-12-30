import { LuChevronRight, LuPackage, LuLayers, LuDatabase, LuSparkles, LuClock } from "react-icons/lu";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { localName, type TcgGame } from "../../data/catalog";
import { GAME_STYLE, GAME_PATTERN as PATTERN, NOCTARIS_BANNER } from "../db/games";
import { CardImage } from "../ui/CardImage";
import { cn } from "../../lib/cn";
import { BackButton } from "../ui/BackButton";
import { formatPrice } from "../../lib/format";

type Featured = { slug: string; name: string; price_cents: number; stock: number; image: string };
type Showcase = {
  cards: { id: number; name: string; names: Record<string, string>; image_large: string | null; image_small: string | null }[];
  /** Our three most expensive single cards of this game that can be bought right now (real stock, our own prices). */
  featured: Featured[] | null;
  sets: { id: number; name: string; names: Record<string, string>; logo_url: string | null; symbol_url: string | null; release_date: string | null; code: string | null }[];
  stats: { set_count: number; card_count: number } | null;
};

/**
 * Real card art for the hero: the highest-priced cards with an image from the game's
 * newest sets (from the card database). Nothing is hard-coded or invented.
 */
async function fetchShowcase(db: SupabaseClient, game: TcgGame, lang: string): Promise<Showcase> {
  const region = game === "pokemon" ? "eu" : "global";
  const SET_FIELDS = "id,name,names,name_noctaris,logo_url,symbol_url,release_date,code";
  const { data: dated } = await db
    .from("tcg_sets")
    .select(SET_FIELDS)
    .eq("game", game)
    .eq("region", region)
    .gt("cards_available", 0)
    .not("release_date", "is", null)
    .order("release_date", { ascending: false })
    .limit(6);
  let sets = (dated ?? []) as Showcase["sets"];
  // Some games (One Piece) have no release dates in the card database: then the sets of our newest products.
  if (sets.length < 3) {
    const { data: recent } = await db.from("product_cards").select("set_name").eq("game", game).neq("status", "draft").not("set_name", "is", null).order("created_at", { ascending: false }).limit(300);
    const names = [...new Set(((recent ?? []) as { set_name: string }[]).map((r) => r.set_name))].slice(0, 6);
    if (names.length) {
      const { data: bySet } = await db.from("tcg_sets").select(SET_FIELDS).eq("game", game).eq("region", region).in("name", names).limit(12);
      const found = (bySet ?? []) as Showcase["sets"];
      const ordered = names.map((n) => found.find((x) => x.name === n)).filter((x): x is Showcase["sets"][number] => !!x);
      sets = [...sets, ...ordered.filter((x) => !sets.some((y) => y.id === x.id))].slice(0, 6);
    }
  }
  const latest = sets.map((s) => s.id);
  let cards: Showcase["cards"] = [];
  let featured: Featured[] | null = null;
  {
    // Every game (owner, 30 Dec 2026: "do what you did with Pokémon for the others"):
    // only active single cards in stock, with a picture, by our current selling price (no market prices).
    // Several copies of the same printing count once, so three different cards are shown.
    const { data } = await db
      .from("product_cards")
      .select("slug,name_de,name_en,name_fr,price_cents,stock,card_id,variant,set_name,card_number,card_image,card_image_large,images")
      .eq("game", game).eq("kind", "single").eq("status", "active").gt("stock", 0).gt("price_cents", 0)
      .order("price_cents", { ascending: false }).limit(40);
    const seen = new Set<string>();
    featured = [];
    type Row = { slug: string; name_de: string | null; name_en: string | null; name_fr: string | null; price_cents: number; stock: number; card_id: number | null; variant: string | null; set_name: string | null; card_number: string | null; card_image: string | null; card_image_large: string | null; images: string[] | null };
    for (const r of (data ?? []) as Row[]) {
      const key = r.card_id ? `${r.card_id}|${r.variant ?? ""}` : `${r.name_en}|${r.set_name}|${r.card_number}`;
      const image = r.card_image_large ?? r.card_image ?? r.images?.[0] ?? null;
      if (seen.has(key) || !image) continue;
      seen.add(key);
      const name = (lang === "de" ? r.name_de : lang === "fr" ? r.name_fr : r.name_en) ?? r.name_en ?? r.name_de ?? "";
      featured.push({ slug: r.slug, name, price_cents: r.price_cents, stock: r.stock, image });
      if (featured.length === 3) break;
    }
    if (!featured.length) featured = null; // nothing in stock yet → card art from the card database instead
  }
  if (latest.length && !featured) {
    const { data } = await db
      .from("tcg_card_list")
      .select("id,name,names,image_large,image_small")
      .in("set_id", latest.slice(0, 3))
      .not("image_large", "is", null)
      .order("number_sort", { ascending: false, nullsFirst: false }) // highest numbers = secret rares; no market prices
      .limit(3);
    cards = (data ?? []) as Showcase["cards"];
  }
  const { data: st } = await db.from("tcg_game_stats").select("set_count,card_count").eq("id", game).maybeSingle();
  return { cards, featured, sets, stats: (st as Showcase["stats"]) ?? null };
}


/** Shop sections shown as the big buttons; the current one is highlighted on list pages. */
export type HeroSection = "sealed" | "singles" | "sets" | "new" | "preorders";

/**
 * Game banner = the top of every shop page for a game (owner, 22 Dec 2026): the overview (/spiel/<game>) and the
 * section pages (Sealed, Single cards, New, Pre-orders) share it; on a section page its button is highlighted.
 * `game = null` → the same banner for all games (Noctaris colours). Switching games: the game row below the banner.
 */
export function GameHero({ game, productCount, active }: { game: TcgGame | null; productCount?: number; active?: HeroSection }) {
  const { t, lang } = useI18n();
  const q = useQuery(game ? `showcase-${game}-${lang}` : "showcase-none", (db) => (game ? fetchShowcase(db, game, lang) : Promise.resolve(null)));
  const s = game ? GAME_STYLE[game] : null;
  const data = q.status === "ok" ? q.data : null;
  // Bright backdrops (Pokémon yellow) need dark text to stay readable.
  const light = game === "pokemon";
  const qs = game ? `?game=${game}` : "";
  const links: { key: HeroSection; to: string; label: string; icon: typeof LuPackage }[] = [
    { key: "sealed", to: `/sealed${qs}`, label: t("nav.sealed"), icon: LuPackage },
    { key: "singles", to: `/singles${qs}`, label: t("nav.singles"), icon: LuLayers },
    { key: "sets", to: game ? `/cards/${game}` : "/cards", label: t("db.nav"), icon: LuDatabase },
    { key: "new", to: `/new${qs}`, label: t("nav.new"), icon: LuSparkles },
    { key: "preorders", to: `/pre-orders${qs}`, label: t("nav.preorders"), icon: LuClock },
  ];
  const btn = (on: boolean) =>
    active === undefined || on
      ? light ? "bg-[#2a1700] text-[#ffd75e] hover:bg-[#3d2300] shadow-[0_8px_20px_-12px_rgba(0,0,0,0.55)]" : "bg-black/55 text-white ring-1 ring-inset ring-white/15 hover:bg-black/70 shadow-[0_8px_20px_-12px_rgba(0,0,0,0.55)]"
      : light ? "bg-[#2a1700]/10 text-[#2a1700] ring-1 ring-inset ring-[#2a1700]/25 hover:bg-[#2a1700]/20" : "bg-white/10 text-white ring-1 ring-inset ring-white/30 hover:bg-white/20";
  const activeLabel = active ? links.find((l) => l.key === active)?.label : undefined;
  const showCards = !!game && (!!data?.featured || !!data?.cards.length || q.status === "loading");

  return (
    <section className={cn("relative isolate overflow-hidden", light ? "text-[#2a1700]" : "text-white")} style={{ background: s?.bg ?? NOCTARIS_BANNER.bg }}>
      <div className="absolute inset-0 -z-10" style={game ? PATTERN[game] : NOCTARIS_BANNER.pattern} aria-hidden="true" />
      {!light && <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(8,6,25,0.45),rgba(8,6,25,0.1)_55%,transparent)]" aria-hidden="true" />}
      <div className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-black/30 to-transparent" aria-hidden="true" />
      <div className={cn("container-x grid items-center gap-6 py-7 md:py-10", showCards && "md:grid-cols-[1.1fr_0.9fr]")}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <BackButton fallback="/" tone={light ? "onBright" : "onDark"} />
          <nav aria-label="Breadcrumb" className={cn("flex items-center gap-1.5 text-[13px]", light ? "text-[#2a1700]/70" : "text-white/75")}>
            <Link to="/" className="hover:underline">{t("list.home")}</Link>
            <LuChevronRight className="size-3.5" />
            {game ? (
              <>
                <Link to="/sealed" className="hover:underline">{t("nav.games")}</Link>
                <LuChevronRight className="size-3.5" />
                {activeLabel ? <Link to={`/game/${game}`} className="hover:underline">{t(`games.${game}`)}</Link> : <span className={light ? "text-[#2a1700]" : "text-white"}>{t(`games.${game}`)}</span>}
              </>
            ) : (
              <span>{t("singles.all")}</span>
            )}
            {activeLabel && (
              <>
                <LuChevronRight className="size-3.5" />
                <span className={light ? "text-[#2a1700]" : "text-white"}>{activeLabel}</span>
              </>
            )}
          </nav>
          </div>
          {game && s ? (
            <h1 className={cn("mt-4 text-[44px] leading-[0.95] md:text-[64px]", !light && "drop-shadow-[0_2px_12px_rgba(0,0,0,0.25)]", s.markClass)} style={s.serif ? { fontFamily: '"Cinzel", Georgia, serif' } : undefined}>
              {activeLabel && <span className="sr-only">{activeLabel} – </span>}
              {s.mark}
            </h1>
          ) : (
            <h1 className="display mt-4 text-[40px] leading-[0.95] md:text-[56px]">
              {activeLabel && <span className="sr-only">{activeLabel} – </span>}
              {t("singles.all")}
            </h1>
          )}
          <p className={cn("mt-3 max-w-xl text-[15.5px] leading-relaxed", light ? "text-[#2a1700]/85" : "text-white/90")}>{t(game ? `gameHero.${game}` : "gameHero.all")}</p>
          {(data?.stats || productCount != null) && (
            <p className={cn("mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-semibold", light ? "text-[#2a1700]/75" : "text-white/80")}>
              {productCount != null && <span>{t(productCount === 1 ? "gameHero.product1" : "gameHero.products", { n: productCount })}</span>}
              {data?.stats && data.stats.set_count > 0 && <span>{t("gameHero.inDb", { sets: data.stats.set_count.toLocaleString(lang), cards: data.stats.card_count.toLocaleString(lang) })}</span>}
            </p>
          )}
          {/* The ways into this game – the current section is the solid one (sealed, singles, card sets, new, pre-orders) */}
          <ul className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {links.map(({ key, to, label, icon: Icon }, i) => (
              <li key={key} className={i === 0 ? "col-span-2 sm:col-span-1" : undefined}>
                <Link to={to} aria-current={active === key ? "page" : undefined} className={cn("flex h-14 items-center gap-2.5 rounded-[10px] px-4 text-[15px] font-bold transition active:scale-[0.98] motion-reduce:transition-none", btn(active === key))}>
                  <Icon className="size-5 shrink-0" /> <span className="leading-tight">{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {!showCards ? null : data?.featured ? (
          // Pokémon: only cards we really have, linked to their product page, with our price.
          <div className="relative hidden h-[320px] md:block">
            {data.featured.map((c, i, all) => {
              const spots = all.length === 3 ? [44, 22, 0] : all.length === 2 ? [30, 4] : [16];
              const tilt = all.length === 3 ? [-10, 2, 11] : all.length === 2 ? [-6, 7] : [3];
              return (
                <Link key={c.slug} to={`/product/${c.slug}`} title={c.name}
                  className="group absolute top-1/2 aspect-[63/88] h-[86%] rounded-[4.5%/3.2%] shadow-[0_28px_50px_-16px_rgba(0,0,0,0.6)] transition-[filter] duration-200 hover:brightness-110 focus-visible:outline-2"
                  style={{ right: `${spots[i]}%`, transform: `translateY(-50%) rotate(${tilt[i]}deg)`, zIndex: i === 1 ? 2 : 1 }}>
                  <CardImage src={c.image} alt={c.name} fit="cover" className="size-full rounded-[inherit] bg-transparent" />
                  <span className="sr-only">{c.name} · {t("gameHero.inStock", { n: c.stock })}</span>
                </Link>
              );
            })}
            {/* Prices in their own layer above all cards, at each card's top edge – never hidden behind another card. */}
            {data.featured.map((c, i, all) => {
              const spots = all.length === 3 ? [44, 22, 0] : all.length === 2 ? [30, 4] : [16];
              const tilt = all.length === 3 ? [-10, 2, 11] : all.length === 2 ? [-6, 7] : [3];
              const half = 0.43 * 320; // half the card height (86 % of the 320 px box)
              const w = (0.86 * 320 * 63) / 88; // card width
              const rad = (tilt[i] * Math.PI) / 180;
              return (
                <Link key={`p-${c.slug}`} to={`/product/${c.slug}`} tabIndex={-1} aria-hidden="true"
                  className="absolute z-10 whitespace-nowrap rounded-full bg-accent px-3 py-1.5 text-[14px] font-extrabold text-on-accent shadow-[0_6px_16px_-6px_rgba(0,0,0,0.55)] ring-2 ring-white/80 transition hover:bg-accent-hover"
                  style={{ right: `calc(${spots[i]}% + ${w / 2 - half * Math.sin(rad)}px)`, top: `calc(50% - ${half * Math.cos(rad)}px)`, transform: "translate(50%, -70%)" }}>
                  {formatPrice(c.price_cents, lang)}
                </Link>
              );
            })}
          </div>
        ) : (
        <div className="relative hidden h-[300px] md:block" aria-hidden={!data?.cards.length}>
          {data?.cards.slice(0, 3).map((c, i) => (
            <Link
              key={c.id}
              to={`/cards/card/${c.id}`}
              aria-label={localName(c, lang)}
              title={localName(c, lang)}
              className="absolute top-1/2 aspect-[63/88] h-[92%] rounded-[4.5%/3.2%] shadow-[0_28px_50px_-16px_rgba(0,0,0,0.6)] transition-[filter] duration-200 hover:brightness-110"
              style={{ right: `${[44, 22, 0][i]}%`, transform: `translateY(-50%) rotate(${[-10, 2, 11][i]}deg)`, zIndex: i === 1 ? 2 : 1 }}
            >
              <CardImage src={c.image_large ?? c.image_small} alt="" fit="cover" className="size-full rounded-[inherit] bg-transparent" />
            </Link>
          ))}
          {q.status === "loading" && <span className="absolute right-[22%] top-1/2 aspect-[63/88] h-[92%] -translate-y-1/2 animate-pulse rounded-[12px] bg-white/15" />}
        </div>
        )}
      </div>

      {!active && data && data.sets.length > 0 && (
        <div className={cn("border-t", light ? "border-[#2a1700]/10 bg-[#2a1700]/10" : "border-white/15 bg-black/15")}>
          <div className="container-x flex items-center gap-3 overflow-x-auto py-3 no-scrollbar">
            <span className={cn("shrink-0 text-[12px] font-bold uppercase tracking-[0.14em]", light ? "text-[#2a1700]/70" : "text-white/70")}>{t("gameHero.latestSets")}</span>
            {data.sets.map((set) => (
              <Link key={set.id} to={`/cards/set/${set.id}`} className={cn("flex h-11 shrink-0 items-center gap-2 rounded-[8px] px-3 text-[13px] font-semibold ring-1", light ? "bg-white/45 ring-[#2a1700]/10 hover:bg-white/70" : "bg-white/10 ring-white/15 hover:bg-white/20")}>
                {(set.logo_url || set.symbol_url) && <img src={set.logo_url ?? set.symbol_url!} alt="" className="h-6 w-auto max-w-[70px] object-contain" loading="lazy" />}
                <span className="whitespace-nowrap">{localName(set, lang)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
