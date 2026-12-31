import { productImage } from "../../data/types";
import { useI18n, pick } from "../../lib/i18n";
import { useQuery } from "../../data/useQuery";
import { fetchNewestSetCards } from "../../data/shop";
import { Link } from "../../lib/router";
import { ButtonLink } from "../ui/Button";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "../layout/Logo";

/**
 * Right side (owner, 30 Dec 2026): 3 real cards we have, each from the NEWEST set of its game
 * (Pokémon, One Piece, then Yu-Gi-Oh / Riftbound / Magic). Nothing in stock yet → nothing drawn (no random art).
 */
function Showcase() {
  const { lang } = useI18n();
  const q = useQuery("home-newest-cards", (db) => fetchNewestSetCards(db));
  const cards = q.status === "ok" ? q.data : [];
  if (!cards.length) return null;
  return (
    <div className="relative h-full">
      {cards.map((p, i) => (
        <Link key={p.id} to={`/product/${p.slug}`} aria-label={pick(p, "name", lang)}
          className="absolute bottom-[-12%] aspect-[63/88] h-[112%] rounded-[4.5%/3.2%] shadow-[0_24px_40px_-10px_rgb(42_15_46/0.4)] transition hover:-translate-y-1"
          style={{ right: `${8 + i * 22}%`, transform: `rotate(${[10, -2, -12][i]}deg)`, zIndex: i === 1 ? 2 : 1 }}>
          <CardImage src={productImage(p)} alt="" className="size-full rounded-[inherit] bg-transparent" fit="cover" />
        </Link>
      ))}
    </div>
  );
}

export function ReleasesBanner() {
  const { t } = useI18n();
  return (
    <section className="container-x">
      <div className="relative isolate grid overflow-hidden rounded-banner border border-line bg-[linear-gradient(100deg,#ffffff_0%,#fbf8ff_45%,#f1eaff_100%)] shadow-tile dark:bg-[linear-gradient(100deg,#14132a_0%,#1a1440_55%,#2a1766_100%)] md:min-h-[230px] md:grid-cols-[1fr_1.15fr]">
        <LogoMark className="absolute -left-20 -top-24 -z-10 size-72 text-link opacity-[0.05]" />
        <div className="relative z-10 p-6 md:p-10 md:pr-0">
          <p className="kicker">{t("releases.kicker")}</p>
          <h2 className="mt-2 text-[28px] font-extrabold leading-tight tracking-tight md:text-[32px]">{t("releases.title")}</h2>
          <p className="mt-2 max-w-md text-[14.5px] text-muted">{t("releases.text")}</p>
          <ButtonLink to="/new" variant="light" className="mt-6">
            {t("releases.cta")}
          </ButtonLink>
        </div>
        <div className="relative hidden h-full min-h-[230px] md:block md:pr-8">
          <Showcase />
        </div>
      </div>
    </section>
  );
}
