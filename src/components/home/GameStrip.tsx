import { useMemo } from "react";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { fetchTopHits, localName } from "../../data/catalog";
import { useShopStock } from "../db/useShopStock";
import { CardImage } from "../ui/CardImage";

/** Games Noctaris sells – typographic placeholders for the official game logos. */
const ITEMS = [
  { name: "Pokémon", to: "/spiel/pokemon", font: "font-extrabold tracking-tight" },
  { name: "ONE PIECE", to: "/spiel/onepiece", font: "font-extrabold tracking-[0.02em]" },
  { name: "MAGIC", to: "/spiel/magic", font: "font-semibold tracking-[0.12em]", serif: true },
  { name: "Yu-Gi-Oh!", to: "/spiel/yugioh", font: "font-extrabold italic tracking-tight" },
  { name: "Lorcana", to: "/spiel/lorcana", font: "font-semibold italic tracking-[0.02em]", serif: true },
  { name: "DIGIMON", to: "/spiel/digimon", font: "font-extrabold tracking-[0.06em]" },
  { name: "RIFTBOUND", to: "/spiel/riftbound", font: "font-bold tracking-[0.14em]" },
];

/**
 * Endless scrolling row: the content is rendered twice and moved by half its width, so it loops without a jump.
 * Pauses on hover/focus; stands still for people who prefer reduced motion.
 */
function Marquee({ children, seconds, reverse, label, repeat = 1 }: { children: React.ReactNode; seconds: number; reverse?: boolean; label: string; repeat?: number }) {
  // Each half must be wider than the screen, otherwise a gap shows – short lists are repeated.
  const half = Array.from({ length: repeat }, (_, i) => <div key={i} className="flex shrink-0 items-center">{children}</div>);
  return (
    <div className="marquee group relative overflow-hidden" aria-label={label}>
      <div className="marquee-track flex w-max" style={{ animationDuration: `${seconds}s`, animationDirection: reverse ? "reverse" : "normal" }}>
        <div className="flex shrink-0">{half}</div>
        <div className="flex shrink-0" aria-hidden="true" inert>{half}</div>
      </div>
    </div>
  );
}

/** Top hits of the newest Pokémon sets, scrolling. Our price where we have the card. */
function TopHits() {
  const { t, lang } = useI18n();
  const q = useQuery("top-hits", (db) => fetchTopHits(db));
  const cards = q.status === "ok" ? q.data : [];
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const shop = useShopStock(ids);
  if (cards.length < 4) return null; // nothing real to show yet
  return (
    <div className="mt-6">
      <p className="container-x text-[12px] font-bold uppercase tracking-[0.18em] text-faint">{t("brands.topHits")}</p>
      <Marquee seconds={Math.max(40, cards.length * 4) * Math.ceil(16 / cards.length)} repeat={Math.ceil(16 / cards.length)} reverse label={t("brands.topHits")}>
        {cards.map((c) => {
          const offer = shop.stock.get(c.id);
          return (
            <Link key={c.id} to={`/karten/karte/${c.id}`} className="mx-2.5 my-3 flex w-[132px] shrink-0 flex-col rounded-[10px] p-1.5 transition hover:-translate-y-1 hover:bg-surface hover:shadow-tile">
              <CardImage src={c.image_small} alt={localName(c, lang)} fit="cover" className="aspect-[63/88] rounded-[5px] shadow-[0_8px_16px_-10px_rgba(20,10,60,0.5)]" />
              <span className="mt-1.5 truncate text-[12.5px] font-bold">{localName(c, lang)}</span>
              <span className="truncate text-[11px] text-muted">{localName(c.set, lang)}</span>
              {offer && <span className="text-[12px] font-extrabold text-ok">{t("db.fromPrice", { price: formatPrice(offer.minCents, lang) })}</span>}
            </Link>
          );
        })}
      </Marquee>
    </div>
  );
}

export function GameStrip() {
  const { t } = useI18n();
  return (
    <section className="border-y border-line py-6" aria-label={t("nav.games")}>
      <Marquee seconds={64} repeat={2} label={t("nav.games")}>
        {ITEMS.map((g) => (
          <Link
            key={g.name}
            to={g.to}
            className={`mx-8 whitespace-nowrap text-[22px] text-faint transition-colors hover:text-ink md:mx-12 md:text-[26px] ${g.font}`}
            style={g.serif ? { fontFamily: '"Cinzel", Georgia, serif' } : undefined}
          >
            {g.name}
          </Link>
        ))}
      </Marquee>
      <TopHits />
    </section>
  );
}
