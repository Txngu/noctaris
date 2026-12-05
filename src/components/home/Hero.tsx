import { useCallback, useEffect, useRef, useState } from "react";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";
import { ART } from "../../data/art";
import { ButtonLink } from "../ui/Button";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "../layout/Logo";
import { useQuery } from "../../data/useQuery";
import { fetchHeroCards } from "../../data/catalog";
import { Link } from "../../lib/router";

type Card = { src: string; alt: string; to?: string };
type Slide = { key: string; to: string; cards: Card[] };

// Text comes from i18n (hero.*, hero.s2*, hero.s3*). Artwork is placeholder card art.
const SLIDES: Slide[] = [
  { key: "", to: "/spiele", cards: [ART.mew, ART.charizard, ART.pikachu] },
  { key: "s2", to: "/einzelkarten", cards: [ART.blackLotus, ART.charizard, ART.theOneRing] },
  { key: "s3", to: "/events", cards: [ART.pikachu, ART.blackLotus, ART.mew] },
];

/** The hero's placeholder scene: a soft dusk backdrop and a fan of three cards. */
function Scene({ cards, active }: { cards: Card[]; active: boolean }) {
  // 3 cards: left, middle (biggest), right · 2 cards: left + right · 1 card: middle.
  const slots = cards.length >= 3 ? [0, 1, 2] : cards.length === 2 ? [0, 2] : [1];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {/* backdrop */}
      <div className="absolute inset-0 bg-[radial-gradient(90%_120%_at_78%_40%,#efe6ff_0%,#f7f1ff_38%,#fdf5f8_70%,#faf9fd_100%)] dark:bg-[radial-gradient(70%_110%_at_75%_45%,#3a1f8a_0%,#1a1042_42%,#0d0b1f_75%,#0b0a16_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#f3ecff]/70 to-transparent dark:from-[#0b0a16]" />
      <LogoMark className="absolute -right-[6%] top-1/2 size-[560px] -translate-y-1/2 text-[#6d3bf5] opacity-[0.06] dark:opacity-[0.12]" />

      {/* card fan */}
      <div className="absolute right-[4%] top-1/2 hidden h-[78%] w-[46%] -translate-y-1/2 md:block lg:right-[7%]">
        {cards.slice(0, 3).map((c, k) => {
          const i = slots[k];
          const img = <CardImage src={c.src} alt={c.alt} eager className="size-full rounded-[inherit] bg-transparent" fit="cover" />;
          return (
          <div
            key={k}
            className={cn(
              "absolute top-1/2 aspect-[63/88] h-[88%] rounded-[4.5%/3.2%] shadow-[0_30px_60px_-12px_rgb(40_20_110/0.45)] transition-all duration-700 ease-out",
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
  // Slide 1: featured cards picked in admin – or our most expensive cards in stock (≥ €75, no bulk, no gold).
  // Slides 2 and 3 keep their cards from other games.
  const hero = useQuery("hero-cards", (db) => fetchHeroCards(db));
  const picks = hero.status === "ok" ? hero.data : [];
  const cardsOf = (n: number): Card[] => {
    if (n !== 0 || !picks.length) return SLIDES[n].cards;
    // first pick = the big card in the middle
    const c = picks.map((p) => ({ src: p.src, alt: p.alt, to: p.to }));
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
        <div key={i} className="max-w-[560px] animate-[heroIn_.6s_ease-out] md:pl-[3.5%]" aria-live="polite">
          <p className="kicker">{k("kicker")}</p>
          <h1 className="display mt-3 text-[42px] text-ink sm:text-[54px] lg:text-[64px]">
            {k("title1")}
            <br />
            {k("title2a")}
            <span className="text-brand dark:text-[#a98bff]">{k("title2b")}</span>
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
