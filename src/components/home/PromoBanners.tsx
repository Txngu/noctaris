import { useI18n } from "../../lib/i18n";
import { useQuery } from "../../data/useQuery";
import { fetchWithPhotos } from "../../data/shop";
import { Link } from "../../lib/router";
import { ButtonLink } from "../ui/Button";

/** Our own slab photos (graded products with a picture), most expensive first – no drawn placeholder slabs. */
function SlabPhotos() {
  const q = useQuery("home-slab-photos", (db) => fetchWithPhotos(db, ["graded"], 2));
  const list = q.status === "ok" ? q.data : [];
  return (
    <div className="absolute inset-y-0 right-0 hidden w-[48%] sm:block">
      {list.map((p, i) => (
        <Link key={p.id} to={`/product/${p.slug}`} tabIndex={-1} aria-hidden="true"
          className={`absolute top-[12%] h-[76%] w-[38%] overflow-hidden rounded-[10px] bg-white/90 p-1.5 shadow-[0_24px_40px_-12px_rgb(30_20_80/0.45)] ${i === 0 ? "right-[42%] -rotate-[7deg]" : "right-[6%] rotate-[6deg]"}`}>
          <img src={p.images![0]} alt="" loading="lazy" className="size-full rounded-[6px] object-contain" />
        </Link>
      ))}
    </div>
  );
}

/** Our accessory photos; until there are any, the simple deck-box shapes. */
function AccessoryPhotos() {
  const q = useQuery("home-acc-photos", (db) => fetchWithPhotos(db, ["sleeves", "toploader", "binder", "deckbox", "playmat", "storage_box", "card_protection"], 2));
  const list = q.status === "ok" ? q.data : [];
  if (!list.length) return <DeckBoxes />;
  return (
    <div aria-hidden="true" className="absolute inset-y-0 right-0 w-[48%]">
      {list.map((p, i) => (
        <span key={p.id} className={`absolute top-[14%] grid h-[72%] w-[40%] place-items-center overflow-hidden rounded-[12px] bg-white p-2 shadow-[0_24px_40px_-14px_rgb(0_0_0/0.4)] ${i === 0 ? "right-[40%] -rotate-[5deg]" : "right-[6%] rotate-[5deg]"}`}>
          <img src={p.images![0]} alt="" loading="lazy" className="size-full object-contain" />
        </span>
      ))}
    </div>
  );
}

/** Deck boxes drawn as simple shapes – placeholder until real product photos exist. */
function DeckBoxes() {
  const box = "absolute rounded-[10px] shadow-[0_24px_40px_-14px_rgb(0_0_0/0.55)]";
  return (
    <div aria-hidden="true" className="absolute inset-y-0 right-0 w-[52%]">
      <div className={`${box} bottom-[16%] right-[38%] h-[46%] w-[34%] bg-gradient-to-br from-night-3 to-night`}>
        <div className="absolute inset-x-0 top-[22%] h-px bg-white/10" />
      </div>
      <div className={`${box} bottom-[10%] right-[10%] h-[62%] w-[38%] bg-gradient-to-br from-brand to-night-3`}>
        <div className="absolute inset-x-0 top-[20%] h-px bg-white/25" />
        <svg viewBox="0 0 64 64" className="absolute left-1/2 top-[52%] size-10 -translate-x-1/2 -translate-y-1/2 opacity-40">
          <path fill="#fff" d="M32 4l3.6 24.4L60 32l-24.4 3.6L32 60l-3.6-24.4L4 32l24.4-3.6z" />
        </svg>
      </div>
      <div className={`${box} bottom-[6%] right-[48%] h-[30%] w-[30%] bg-gradient-to-br from-night-2 to-night`} />
    </div>
  );
}

export function PromoBanners() {
  const { t } = useI18n();
  return (
    <section className="container-x grid gap-4 lg:grid-cols-2 lg:gap-5">
      <article className="relative isolate min-h-[250px] overflow-hidden rounded-banner border border-line surface-night shadow-tile">
        <div className="relative z-10 sm:max-w-[52%] p-7 md:p-9">
          <p className="kicker text-white/80">{t("promo.gradedKicker")}</p>
          <h2 className="mt-2 text-[24px] font-extrabold leading-tight tracking-tight text-white md:text-[27px]">{t("promo.gradedTitle")}</h2>
          <p className="mt-2 text-[14px] text-night-ink/80">{t("promo.gradedText")}</p>
          <ButtonLink to="/graded" variant="light" className="mt-6">
            {t("promo.gradedCta")}
          </ButtonLink>
        </div>
        <SlabPhotos />
      </article>

      <article className="relative isolate min-h-[250px] overflow-hidden rounded-banner border border-line surface-soft shadow-tile">
        <div className="relative z-10 sm:max-w-[56%] p-7 md:p-9">
          <p className="kicker">{t("promo.accKicker")}</p>
          <h2 className="mt-2 text-[24px] font-extrabold leading-tight tracking-tight md:text-[27px]">{t("promo.accTitle")}</h2>
          <p className="mt-2 text-[14px] text-muted">{t("promo.accText")}</p>
          <ButtonLink to="/accessories" variant="light" className="mt-6">
            {t("promo.accCta")}
          </ButtonLink>
        </div>
        <div className="hidden sm:block">
          <AccessoryPhotos />
        </div>
      </article>
    </section>
  );
}
