import { LuHeart, LuPlus } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { cn } from "../../lib/cn";
import { asNameInfo, localName, type TcgCard } from "../../data/catalog";
import { NoTranslation } from "./NoTranslation";
import { CardImage } from "../ui/CardImage";
import { PriceTag } from "./Price";

export function CardTile({
  card,
  owned,
  wanted,
  signedIn,
  onAdd,
  onWant,
}: {
  card: TcgCard;
  owned: number;
  wanted: boolean;
  signedIn: boolean;
  onAdd: () => void;
  onWant: () => void;
}) {
  const { t, lang } = useI18n();
  const name = localName(card, lang);
  const as = asNameInfo(card, lang);
  return (
    <article className={cn("group relative flex flex-col rounded-tile border bg-surface p-2.5 shadow-tile transition hover:shadow-pop", owned ? "border-brand/40" : "border-line")}>
      <Link to={`/karten/karte/${card.id}`} className="relative block" aria-label={name}>
        <CardImage
          src={card.image_small}
          alt=""
          fit="cover"
          className={cn("aspect-[63/88] rounded-[4.5%/3.2%] transition-transform duration-300 group-hover:-translate-y-0.5", !owned && signedIn && "opacity-90")}
        />
        {owned > 0 && (
          <span className="absolute left-1.5 top-1.5 rounded-[6px] bg-brand px-1.5 py-0.5 text-[11.5px] font-bold text-white shadow">×{owned}</span>
        )}
      </Link>

      <div className="mt-2.5 flex flex-1 flex-col px-0.5">
        <p className="flex items-center justify-between gap-2 text-[11.5px] text-faint">
          <span className="truncate font-semibold">#{card.number ?? "—"}</span>
          {card.rarity && <span className="truncate">{card.rarity}</span>}
        </p>
        <h3 className="mt-0.5 line-clamp-2 text-[13.5px] font-bold leading-snug">
          <Link to={`/karten/karte/${card.id}`} className="hover:text-brand">{name}</Link>
        </h3>
        {as && (as.translated ? <p className="truncate text-[11.5px] text-faint" lang={as.origLang}>{as.original}</p> : <NoTranslation compact className="mt-1 self-start" />)}
        <div className="mt-auto flex items-end justify-between gap-1.5 pt-2">
          <PriceTag card={card} className="min-w-0" />
          {signedIn && (
            <span className="flex shrink-0 gap-1">
              <button
                onClick={onWant}
                aria-pressed={wanted}
                aria-label={wanted ? t("db.unmarkWanted") : t("db.markWanted")}
                title={wanted ? t("db.unmarkWanted") : t("db.markWanted")}
                className="grid size-8 place-items-center rounded-[7px] text-ink transition hover:bg-sunken"
              >
                <LuHeart className={cn("size-[17px]", wanted && "fill-brand text-brand")} />
              </button>
              <button
                onClick={onAdd}
                aria-label={`${t("db.add")}: ${name}`}
                title={t("db.add")}
                className="grid size-8 place-items-center rounded-[7px] bg-brand text-white transition hover:bg-brand-hover active:bg-brand-press"
              >
                <LuPlus className="size-[18px]" />
              </button>
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
