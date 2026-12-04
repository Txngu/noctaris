import { productImage } from "../../data/types";
import { useI18n, pick } from "../../lib/i18n";
import { useQuery } from "../../data/useQuery";
import { fetchNewReleases } from "../../data/queries";
import { ART } from "../../data/art";
import { ButtonLink } from "../ui/Button";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "../layout/Logo";
import { cn } from "../../lib/cn";

/** Right side: the 3 newest products (real data). Until there are any, a card fan. */
function Showcase() {
  const { lang } = useI18n();
  const q = useQuery("new-releases", (db) => fetchNewReleases(db, 3));
  const products = q.status === "ok" ? q.data : [];

  if (products.length > 0) {
    return (
      <div className="flex h-full items-end justify-end gap-2 lg:gap-4">
        {products.map((p, i) => (
          <CardImage
            key={p.id}
            src={productImage(p)}
            alt={pick(p, "name", lang)}
            className={cn("aspect-square w-1/3 max-w-[230px] bg-transparent drop-shadow-[0_18px_22px_rgb(18_18_42/0.25)]", i === 1 && "-mb-2")}
          />
        ))}
      </div>
    );
  }

  const cards = [ART.mew, ART.charizard, ART.theOneRing];
  return (
    <div className="relative h-full" aria-hidden="true">
      {cards.map((c, i) => (
        <span
          key={i}
          className="absolute bottom-[-12%] aspect-[63/88] h-[112%] rounded-[4.5%/3.2%] shadow-[0_24px_40px_-10px_rgb(40_20_110/0.4)]"
          style={{ right: `${8 + i * 22}%`, transform: `rotate(${[10, -2, -12][i]}deg)`, zIndex: i === 1 ? 2 : 1 }}
        >
          <CardImage src={c.src} alt="" className="size-full rounded-[inherit] bg-transparent" fit="cover" />
        </span>
      ))}
    </div>
  );
}

export function ReleasesBanner() {
  const { t } = useI18n();
  return (
    <section className="container-x">
      <div className="relative isolate grid overflow-hidden rounded-banner border border-line bg-[linear-gradient(100deg,#ffffff_0%,#fbf8ff_45%,#f1eaff_100%)] shadow-tile dark:bg-[linear-gradient(100deg,#14132a_0%,#1a1440_55%,#2a1766_100%)] md:min-h-[230px] md:grid-cols-[1fr_1.15fr]">
        <LogoMark className="absolute -left-20 -top-24 -z-10 size-72 text-brand opacity-[0.05]" />
        <div className="relative z-10 p-6 md:p-10 md:pr-0">
          <p className="kicker">{t("releases.kicker")}</p>
          <h2 className="mt-2 text-[28px] font-extrabold leading-tight tracking-tight md:text-[32px]">{t("releases.title")}</h2>
          <p className="mt-2 max-w-md text-[14.5px] text-muted">{t("releases.text")}</p>
          <ButtonLink to="/neuheiten" variant="light" className="mt-6">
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
