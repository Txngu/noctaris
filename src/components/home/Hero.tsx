import { useCallback, useEffect, useRef, useState } from "react";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";
import { useQuery } from "../../data/useQuery";
import { fetchTopPerGame } from "../../data/shop";
import { productImage } from "../../data/types";
import { pick } from "../../lib/i18n";
import { ButtonLink } from "../ui/Button";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "../layout/Logo";
import { useHeroCards } from "../../data/heroCards";
import { Link } from "../../lib/router";

type Card = { src: string; alt: string; to?: string };
type Slide = { key: string; to: string; cards: Card[] };

// Text comes from i18n (hero.*, hero.s2*, hero.s3*). Slide 1 shows the featured cards (Admin → Featured cards,
// empty slots automatic) – never placeholder art; slides 2 and 3 keep their fixed placeholder artwork.
// Slide 2 (Single cards): our own single cards – one Pokémon, one Yu-Gi-Oh, one Riftbound (owner, 30 Dec 2026).
// Slide 3 (Community): no cards – the backdrop only, until the owner decides what goes there.
const SLIDES: Slide[] = [
  { key: "", to: "/sealed", cards: [] },
  { key: "s2", to: "/singles", cards: [] },
  { key: "s3", to: "/events", cards: [] },
];

/** The hero's placeholder scene: a soft dusk backdrop and a fan of three cards. */
function Scene({ cards, active }: { cards: Card[] | null; active: boolean }) {
  // 3 cards: left, middle (biggest), right · 2 cards: left + right · 1 card: middle.
  const n = cards?.length ?? 0;
  const slots = n >= 3 ? [0, 1, 2] : n === 2 ? [0, 2] : [1];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {/* backdrop */}
      <div className="hero-glow absolute inset-0" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-tint/70 to-transparent dark:from-night" />
      <LogoMark className="absolute -right-[6%] top-1/2 size-[560px] -translate-y-1/2 text-link opacity-[0.06] dark:opacity-[0.12]" />

      {/* card fan */}
      <div className="absolute right-[4%] top-1/2 hidden h-[78%] w-[46%] -translate-y-1/2 lg:block xl:right-[7%]">
        {/* still loading: three neutral card shapes in the same places (no wrong cards, no layout shift) */}
        {cards === null && [0, 1, 2].map((i) => (
          <div
            key={i}
            className={cn("absolute top-1/2 aspect-[63/88] h-[88%] rounded-[4.5%/3.2%] bg-surface/55 ring-1 ring-line", i === 0 && "left-[6%]", i === 1 && "left-1/2 z-10 h-full", i === 2 && "right-[6%]")}
            style={{ transform: `translate(${i === 1 ? "-50%" : "0"}, -50%) rotate(${[-11, 4, 13][i]}deg)`, opacity: active ? 1 : 0 }}
          />
        ))}
        {(cards ?? []).slice(0, 3).map((c, k) => {
          const i = slots[k];
          const img = <CardImage src={c.src} alt={c.alt} label={c.alt} eager className="size-full rounded-[inherit] bg-transparent" fit="cover" />;
          return (
          <div
            key={k}
            className={cn(
              "absolute top-1/2 aspect-[63/88] h-[88%] rounded-[4.5%/3.2%] shadow-[0_30px_60px_-12px_rgb(42_15_46/0.45)] transition-all duration-700 ease-out",
              i === 0 && "left-[6%] z-0",
              i === 1 && "left-1/2 z-10 h-full",
              i === 2 && "right-[6%] z-0",
            )}
            style={{
              transform: active
                ? `translate(${i === 1 ? "-50%" : "0"}, -50%) rotate(${[-11, 4, 13][i]}deg)`
                : `translate(${i === 1 ? "-50%" : "0"}, -46%) rotate(${[-6, 2, 7][i]}deg)`,
              opacity: active ? 1 : 0,
            }}
          >
            {c.to ? <Link to={c.to} tabIndex={-1} className="pointer-events-auto block size-full rounded-[inherit] transition hover:brightness-105">{img}</Link> : img}
          </div>
          );
        })}
      </div>
    </div>
  );
}

export function Hero() {
  const { t } = useI18n();
  // Slide 1: featured cards (admin slots first, empty slots automatic). Until they are known: neutral shapes.
  const hero = useHeroCards();
  const { lang } = useI18n();
  const singlesQ = useQuery("home-singles-slide", (db) => fetchTopPerGame(db, "single", ["pokemon", "yugioh", "riftbound", "onepiece", "magic"], 3));
  const cardsOf = (n: number): Card[] | null => {
    if (n === 1) {
      if (singlesQ.status === "loading") return null;
      const c = (singlesQ.status === "ok" ? singlesQ.data : []).map((p) => ({ src: productImage(p) ?? "", alt: pick(p, "name", lang), to: `/product/${p.slug}` })).filter((x) => x.src);
      return c.length >= 3 ? [c[1], c[0], c[2]] : c;
    }
    if (n !== 0) return SLIDES[n].cards;
    if (hero.status !== "ok") return hero.status === "loading" ? null : [];
    // first pick = the big card in the middle
    const c = hero.cards.map((p) => ({ src: p.src, alt: p.alt, to: p.to }));
    return c.length >= 3 ? [c[1], c[0], c[2]] : c;
  };

  const [i, setI] = useState(0);
  const paused = useRef(false);
  const go = useCallback((n: number) => setI((n + SLIDES.length) % SLIDES.length), []);

  useEffect(() => {
    const id = window.setInterval(() => !paused.current && setI((x) => (x + 1) % SLIDES.length), 7000);
    return () => window.clearInterval(id);
  }, []);

  const k = (name: string) => t(`hero.${SLIDES[i].key}${name}`);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Noctaris"
      className="relative isolate h-[440px] overflow-hidden md:h-[420px] lg:h-[440px]"
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
    >
      {SLIDES.map((s, n) => (
        <div key={n} className={cn("absolute inset-0 transition-opacity duration-700", n === i ? "opacity-100" : "opacity-0")}>
          <Scene cards={cardsOf(n)} active={n === i} />
        </div>
      ))}

      <div className="container-x relative flex h-full items-center">
        <div key={i} className="max-w-[560px] animate-[heroIn_.6s_ease-out] md:pl-[3.5%] lg:max-w-[47%]" aria-live="polite">
          <p className="kicker">{k("kicker")}</p>
          <h1 className="display mt-3 text-[42px] text-ink sm:text-[54px] lg:text-[56px] xl:text-[64px]">
            {k("title1")}
            <br />
            {k("title2a")}
            <span className="text-link dark:text-link">{k("title2b")}</span>
          </h1>
          <p className="mt-5 max-w-[500px] text-[15.5px] leading-relaxed text-muted md:text-[16.5px]">{k("text")}</p>
          <ButtonLink to={SLIDES[i].to} size="lg" className="mt-7">
            {k("cta")}
          </ButtonLink>
        </div>
      </div>

      <button
        onClick={() => go(i - 1)}
        aria-label={t("hero.prev")}
        className="absolute left-4 top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-ink shadow-tile backdrop-blur transition hover:bg-surface lg:grid"
      >
        <LuChevronLeft className="size-5" />
      </button>
      <button
        onClick={() => go(i + 1)}
        aria-label={t("hero.next")}
        className="absolute right-4 top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full bg-surface/90 text-ink shadow-tile backdrop-blur transition hover:bg-surface lg:grid"
      >
        <LuChevronRight className="size-5" />
      </button>

      <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-2">
        {SLIDES.map((_, n) => (
          <button
            key={n}
            onClick={() => go(n)}
            aria-label={t("hero.goto", { n: n + 1 })}
            aria-current={n === i}
            className={cn("h-2.5 rounded-full transition-all", n === i ? "w-6 bg-brand" : "w-2.5 bg-ink/20 hover:bg-ink/35")}
          />
        ))}
      </div>
    </section>
  );
}
