import { LuHammer, LuCompass } from "react-icons/lu";
import { useI18n } from "../lib/i18n";
import { ButtonLink } from "../components/ui/Button";
import { IssuePage } from "../components/ui/IssuePage";

/** Shown for routes that are planned but not built yet, and for unknown routes. */
export function Placeholder({ notFound }: { notFound?: boolean }) {
  const { t } = useI18n();
  if (notFound) return <IssuePage kind="notFound" />;
  const Icon = notFound ? LuCompass : LuHammer;
  return (
    <section className="container-x py-20 md:py-28">
      <div className="mx-auto max-w-lg text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-tint text-tint-ink">
          <Icon className="size-7" />
        </span>
        <h1 className="mt-5 text-[28px] font-extrabold tracking-tight">{notFound ? t("page.notFoundTitle") : t("page.soonTitle")}</h1>
        <p className="mt-2 text-muted">{notFound ? t("page.notFoundText") : t("page.soonText")}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {notFound && <ButtonLink to="/einzelkarten">{t("cart.continue")}</ButtonLink>}
          <ButtonLink to="/" variant={notFound ? "outline" : undefined}>{t("page.home")}</ButtonLink>
        </div>
      </div>
    </section>
  );
}
