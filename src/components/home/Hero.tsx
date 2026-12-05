import { useCallback, useEffect, useRef, useState } from "react";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";
import { ART } from "../../data/art";
import { ButtonLink } from "../ui/Button";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "../layout/Logo";
import { Link } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { fetchTopHitsBySet, localName, type TopHitSet } from "../../data/catalog";

type Card = { src: string; alt: string };
type Slide = { key: string; to: string; cards: [Card, Card, Card] };

// Text comes from i18n (hero.*, hero.s2*, hero.s3*). Artwork is placeholder card art.
const SLIDES: Slide[] = [
  { key: "", to: "/spiele", cards: [ART.mew, ART.charizard, ART.pikachu] },
  { key: "s2", to: "/einzelkarten", cards: [ART.blackLotus, ART.charizard, ART.theOneRing] },
  { key: "s3", to: "/events", cards: [ART.pikachu, ART.blackLotus, ART.mew] },
];

/** The hero's placeholder scene: a soft dusk backdrop and a fan of three cards. */
function Scene({ cards, active }: { cards: Slide["cards"]; active: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {/* backdrop */}
      <div className="absolute inset-0 bg-[radial-gradient(90%_120%_at_78%_40%,#efe6ff_0%,#f7f1ff_38%,#fdf5f8_70%,#faf9fd_100%)] dark:bg-[radial-gradient(70%_110%_at_75%_45%,#3a1f8a_0%,#1a1042_42%,#0d0b1f_75%,#0b0a16_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#f3ecff]/70 to-transparent dark:from-[#0b0a16]" />
      <LogoMark className="absolute -right-[6%] top-1/2 size-[560px] -translate-y-1/2 text-[#6d3bf5] opacity-[0.06] dark:opacity-[0.12]" />

      {/* card fan */}
      <div className="absolute right-[4%] top-1/2 hidden h-[78%] w-[46%] -translate-y-1/2 md:block lg:right-[7%]">
        {cards.map((c, i) => (
          <div
            key={i}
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
            <CardImage src={c.src} alt={c.alt} eager className="size-full rounded-[inherit] bg-transparent" fit="cover" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Hero() {
  const { t, lang } = useI18n();
  // Real top hits: the 3 best cards of each of the 3 newest Pokémon sets (one set per slide). Placeholder art until loaded.
  const hits = useQuery("hero-top-hits", (db) => fetchTopHitsBySet(db));
  const sets: TopHitSet[] = hits.status === "ok" ? hits.data : [];
  const cardsOf = (n: number): Slide["cards"] => {
    const h = sets[n];
    if (!h) return SLIDES[n].cards;
    return h.cards.map((c, k) => ({ src: c.image_large ?? c.image_small ?? SLIDES[n].cards[k].src, alt: localName(c, lang) })) as Slide["cards"];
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

      {sets[i] && (
        <Link
          to={`/karten/set/${sets[i].set.id}`}
          className="absolute bottom-12 right-[7%] z-20 hidden items-center gap-2 rounded-full bg-surface/90 px-3.5 py-1.5 text-[12.5px] font-semibold text-ink shadow-tile backdrop-blur transition hover:bg-surface md:flex"
        >
          <span className="text-brand">{t("hero.topHits")}</span> {localName(sets[i].set, lang)}
        </Link>
      )}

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
