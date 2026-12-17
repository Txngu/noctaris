import type { CSSProperties } from "react";
import { LuChevronRight, LuPackage, LuLayers, LuDatabase, LuSparkles, LuClock } from "react-icons/lu";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { localName, type TcgGame } from "../../data/catalog";
import { GAME_STYLE } from "../db/games";
import { CardImage } from "../ui/CardImage";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";

type Featured = { slug: string; name: string; price_cents: number; stock: number; image: string };
type Showcase = {
  cards: { id: number; name: string; names: Record<string, string>; image_large: string | null; image_small: string | null }[];
  /** Pokémon: our three most expensive single cards that can be bought right now (real stock, our own prices). */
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
  const { data: sets } = await db
    .from("tcg_sets")
    .select("id,name,names,name_noctaris,logo_url,symbol_url,release_date,code")
    .eq("game", game)
    .eq("region", region)
    .gt("cards_available", 0)
    .not("release_date", "is", null)
    .order("release_date", { ascending: false })
    .limit(6);
  const latest = ((sets ?? []) as Showcase["sets"]).map((s) => s.id);
  let cards: Showcase["cards"] = [];
  let featured: Featured[] | null = null;
  if (game === "pokemon") {
    // Only active single cards in stock, with a picture, by our current selling price (no market prices).
    // Several copies of the same printing count once, so three different cards are shown.
    const { data } = await db
      .from("product_cards")
      .select("slug,name_de,name_en,name_fr,price_cents,stock,card_id,variant,set_name,card_number,card_image,card_image_large,images")
      .eq("game", "pokemon").eq("kind", "single").eq("status", "active").gt("stock", 0).gt("price_cents", 0)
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
  }
  if (latest.length && game !== "pokemon") {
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
  return { cards, featured, sets: (sets ?? []) as Showcase["sets"], stats: (st as Showcase["stats"]) ?? null };
}

/** Each game gets its own backdrop – original patterns, no official logos. */
const PATTERN: Record<TcgGame, CSSProperties> = {
  pokemon: { backgroundImage: "radial-gradient(circle at 18% 120%, rgba(255,255,255,.28) 0 22%, transparent 22.5%), radial-gradient(circle at 18% 120%, transparent 0 26%, rgba(255,255,255,.18) 26.5% 27.5%, transparent 28%), radial-gradient(rgba(255,255,255,.18) 1.2px, transparent 1.6px)", backgroundSize: "100% 100%, 100% 100%, 16px 16px" },
  onepiece: { backgroundImage: "repeating-radial-gradient(circle at 85% 110%, rgba(255,255,255,.10) 0 2px, transparent 2px 34px), linear-gradient(0deg, rgba(0,0,0,.25), transparent 60%)" },
  yugioh: { backgroundImage: "linear-gradient(60deg, rgba(255,255,255,.06) 25%, transparent 25.5%, transparent 75%, rgba(255,255,255,.06) 75.5%), linear-gradient(-60deg, rgba(255,255,255,.06) 25%, transparent 25.5%, transparent 75%, rgba(255,255,255,.06) 75.5%), radial-gradient(60% 90% at 80% 50%, rgba(255,215,110,.18), transparent 70%)", backgroundSize: "44px 76px, 44px 76px, 100% 100%" },
  magic: { backgroundImage: "radial-gradient(50% 80% at 78% 40%, rgba(255,214,150,.20), transparent 70%), radial-gradient(rgba(255,255,255,.35) 1px, transparent 1.5px)", backgroundSize: "100% 100%, 90px 70px" },
  lorcana: { backgroundImage: "radial-gradient(rgba(255,236,170,.55) 1px, transparent 2px), radial-gradient(rgba(255,255,255,.35) 1px, transparent 1.5px), radial-gradient(60% 90% at 75% 45%, rgba(255,226,140,.25), transparent 70%)", backgroundSize: "70px 70px, 37px 53px, 100% 100%", backgroundPosition: "0 0, 20px 10px, 0 0" },
  digimon: { backgroundImage: "linear-gradient(rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(120deg, transparent 60%, rgba(255,160,60,.25))", backgroundSize: "26px 26px, 26px 26px, 100% 100%" },
  riftbound: { backgroundImage: "linear-gradient(115deg, transparent 0 55%, rgba(255,255,255,.08) 55% 56%, transparent 56% 70%, rgba(255,255,255,.06) 70% 71%, transparent 71%), radial-gradient(50% 80% at 80% 50%, rgba(63,209,196,.25), transparent 70%)" },
};

export function GameHero({ game, productCount }: { game: TcgGame; productCount?: number }) {
  const { t, lang } = useI18n();
  const q = useQuery(`showcase-${game}-${lang}`, (db) => fetchShowcase(db, game, lang));
  const s = GAME_STYLE[game];
  const data = q.status === "ok" ? q.data : null;
  // Bright backdrops (Pokémon yellow) need dark text to stay readable.
  const light = game === "pokemon";
  const links = [
    { to: `/spiel/${game}/sealed`, label: t("nav.sealed"), icon: LuPackage },
    { to: `/einzelkarten?spiel=${game}`, label: t("nav.singles"), icon: LuLayers },
    { to: `/karten/${game}`, label: t("db.nav"), icon: LuDatabase },
    { to: `/neuheiten?spiel=${game}`, label: t("nav.new"), icon: LuSparkles },
    { to: `/pre-orders?spiel=${game}`, label: t("nav.preorders"), icon: LuClock },
  ];

  return (
    <section className={cn("relative isolate overflow-hidden", light ? "text-[#2a1700]" : "text-white")} style={{ background: s.bg }}>
      <div className="absolute inset-0 -z-10" style={PATTERN[game]} aria-hidden="true" />
      {!light && <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(8,6,25,0.45),rgba(8,6,25,0.1)_55%,transparent)]" aria-hidden="true" />}
      <div className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-black/30 to-transparent" aria-hidden="true" />
      <div className="container-x grid items-center gap-6 py-7 md:grid-cols-[1.1fr_0.9fr] md:py-10">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className={cn("flex items-center gap-1.5 text-[13px]", light ? "text-[#2a1700]/70" : "text-white/75")}>
            <Link to="/" className="hover:underline">{t("list.home")}</Link>
            <LuChevronRight className="size-3.5" />
            <Link to="/sealed" className="hover:underline">{t("nav.games")}</Link>
            <LuChevronRight className="size-3.5" />
            <span className={light ? "text-[#2a1700]" : "text-white"}>{t(`games.${game}`)}</span>
          </nav>
          <h1 className={cn("mt-4 text-[44px] leading-[0.95] md:text-[64px]", !light && "drop-shadow-[0_2px_12px_rgba(0,0,0,0.25)]", s.markClass)} style={s.serif ? { fontFamily: '"Cinzel", Georgia, serif' } : undefined}>
            {s.mark}
          </h1>
          <p className={cn("mt-3 max-w-xl text-[15.5px] leading-relaxed", light ? "text-[#2a1700]/85" : "text-white/90")}>{t(`gameHero.${game}`)}</p>
          {(data?.stats || productCount != null) && (
            <p className={cn("mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-semibold", light ? "text-[#2a1700]/75" : "text-white/80")}>
              {productCount != null && <span>{t(productCount === 1 ? "gameHero.product1" : "gameHero.products", { n: productCount })}</span>}
              {data?.stats && data.stats.set_count > 0 && <span>{t("gameHero.inDb", { sets: data.stats.set_count.toLocaleString(lang), cards: data.stats.card_count.toLocaleString(lang) })}</span>}
            </p>
          )}
          {/* The ways into this game – big and solid so nobody misses them (sealed, singles, card sets, new, pre-orders) */}
          <ul className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {links.map(({ to, label, icon: Icon }, i) => (
              <li key={to} className={i === 0 ? "col-span-2 sm:col-span-1" : undefined}>
                <Link to={to} className={cn("flex h-14 items-center gap-2.5 rounded-[10px] px-4 text-[15px] font-bold shadow-[0_8px_20px_-12px_rgba(0,0,0,0.55)] transition active:scale-[0.98]", light ? "bg-[#2a1700] text-[#ffd75e] hover:bg-[#3d2300]" : "bg-white text-[#14122b] hover:bg-white/90")}>
                  <Icon className="size-5 shrink-0" /> <span className="leading-tight">{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {data?.featured ? (
          // Pokémon: only cards we really have, linked to their product page, with our price.
          <div className="relative hidden h-[320px] md:block">
            {data.featured.map((c, i, all) => {
              const spots = all.length === 3 ? [44, 22, 0] : all.length === 2 ? [30, 4] : [16];
              const tilt = all.length === 3 ? [-10, 2, 11] : all.length === 2 ? [-6, 7] : [3];
              return (
                <Link key={c.slug} to={`/produkt/${c.slug}`} title={c.name}
                  className="group absolute top-1/2 aspect-[63/88] h-[86%] rounded-[4.5%/3.2%] shadow-[0_28px_50px_-16px_rgba(0,0,0,0.6)] transition-[filter] duration-200 hover:brightness-110 focus-visible:outline-2"
                  style={{ right: `${spots[i]}%`, transform: `translateY(-50%) rotate(${tilt[i]}deg)`, zIndex: i === 1 ? 2 : 1 }}>
                  <CardImage src={c.image} alt={c.name} fit="cover" className="size-full rounded-[inherit] bg-transparent" />
                  <span className="absolute -bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-accent px-2.5 py-1 text-[12.5px] font-extrabold text-on-accent shadow-lg">
                    {formatPrice(c.price_cents, lang)}
                  </span>
                  <span className="sr-only">{c.name} · {t("gameHero.inStock", { n: c.stock })}</span>
                </Link>
              );
            })}
          </div>
        ) : (
        <div className="relative hidden h-[300px] md:block" aria-hidden={!data?.cards.length}>
          {data?.cards.slice(0, 3).map((c, i) => (
            <Link
              key={c.id}
              to={`/karten/karte/${c.id}`}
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

      {data && data.sets.length > 0 && (
        <div className={cn("border-t", light ? "border-[#2a1700]/10 bg-[#2a1700]/10" : "border-white/15 bg-black/15")}>
          <div className="container-x flex items-center gap-3 overflow-x-auto py-3 no-scrollbar">
            <span className={cn("shrink-0 text-[12px] font-bold uppercase tracking-[0.14em]", light ? "text-[#2a1700]/70" : "text-white/70")}>{t("gameHero.latestSets")}</span>
            {data.sets.map((set) => (
              <Link key={set.id} to={`/karten/set/${set.id}`} className={cn("flex h-11 shrink-0 items-center gap-2 rounded-[8px] px-3 text-[13px] font-semibold ring-1", light ? "bg-white/45 ring-[#2a1700]/10 hover:bg-white/70" : "bg-white/10 ring-white/15 hover:bg-white/20")}>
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
