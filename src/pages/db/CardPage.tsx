import { useMemo, useState } from "react";
import { LuHeart, LuMinus, LuPlus, LuInfo, LuExternalLink } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { CONDITIONS, asNameInfo, fetchCard, localName, type Condition, type PriceRow } from "../../data/catalog";
import { DbHeader } from "../../components/db/DbHeader";
import { formatDate } from "../../components/db/Price";
import { useMyCards } from "../../components/db/useMyCards";
import { langLabel } from "../../components/db/games";
import { NoTranslation } from "../../components/db/NoTranslation";
import { CardOffers } from "../../components/shop/CardOffers";
import { AddToBinder } from "../../components/db/AddToBinder";
import { useIsAdmin } from "../../lib/useIsAdmin";
import { term } from "../../data/terms";
import { FinishBadge, FinishSheen, printingsOf } from "../../components/ui/Finish";
import { StateNotice } from "../../components/ui/StateNotice";
import { CardImage } from "../../components/ui/CardImage";
import { Select } from "../../components/ui/Field";
import { button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { Placeholder } from "../Placeholder";

function euro(v: number | null | undefined, lang: Parameters<typeof formatPrice>[1]) {
  return v == null ? null : formatPrice(Math.round(Number(v) * 100), lang);
}

function PricePanel({ price, game }: { price: PriceRow | null; game: string }) {
  const { t, lang } = useI18n();
  if (!price) {
    return (
      <div className="rounded-tile border border-line bg-surface p-5">
        <p className="flex items-center justify-between gap-2 text-[13px] font-semibold uppercase tracking-wide text-faint">{t("db.marketPrice")} <span className="rounded bg-low/20 px-1.5 py-0.5 text-[10.5px] normal-case text-[#a16207]">{t("db.internalOnly")}</span></p>
        <p className="mt-1 text-[18px] font-bold text-muted">{t("db.noPrice")}</p>
      </div>
    );
  }
  const rows: [string, string | null][] = [
    [t("db.lowPrice"), euro(price.eur_low, lang)],
    [t("db.avgPrice"), euro(price.eur_avg, lang)],
    [t("db.foilPrice"), euro(price.eur_foil, lang)],
  ];
  const source = price.source === "cardmarket" ? "Cardmarket" : price.source === "tcgplayer" ? "TCGplayer" : price.source === "lorcast" ? "Lorcast" : price.source;
  return (
    <div className="rounded-tile border border-line bg-surface p-5">
      <p className="flex items-center justify-between gap-2 text-[13px] font-semibold uppercase tracking-wide text-faint">{t("db.marketPrice")} <span className="rounded bg-low/20 px-1.5 py-0.5 text-[10.5px] normal-case text-[#a16207]">{t("db.internalOnly")}</span></p>
      <p className="mt-1 text-[32px] font-extrabold leading-none tracking-tight">
        {price.eur_market != null ? (
          <>
            {price.converted && "≈ "}
            {euro(price.eur_market, lang)}
          </>
        ) : (
          <span className="text-[18px] text-muted">{t("db.noPrice")}</span>
        )}
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-4 text-[13px]">
        {rows.map(([label, v]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="mt-0.5 font-bold">{v ?? "—"}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 space-y-1.5 rounded-[8px] bg-sunken px-3 py-2.5 text-[12.5px] text-muted">
        <p>
          <b className="text-ink">{t("db.priceSource")}:</b> {source}
          {game === "magic" && " (via Scryfall)"}
          {price.converted && ` – ${t("db.convertedFrom", { cur: price.original_currency })}`}
        </p>
        <p>
          {price.source_updated_at ? (
            <><b className="text-ink">{t("db.priceUpdated")}:</b> {formatDate(price.source_updated_at, lang)}</>
          ) : (
            <><b className="text-ink">{t("db.priceFetched")}:</b> {formatDate(price.fetched_at, lang)}</>
          )}
        </p>
        {price.scope === "card_name" && (
          <p className="flex gap-1.5"><LuInfo className="mt-0.5 size-3.5 shrink-0" /> {t("db.perNameLong")}</p>
        )}
      </div>
    </div>
  );
}

/** Weekly EUR history as a small line chart. */
function History({ points }: { points: { week: string; eur_market: number | null }[] }) {
  const { t, lang } = useI18n();
  const data = points.filter((p) => p.eur_market != null).map((p) => ({ x: p.week, y: Number(p.eur_market) }));
  return (
    <div className="rounded-tile border border-line bg-surface p-5">
      <p className="text-[15px] font-bold">{t("db.history")}</p>
      {data.length < 2 ? (
        <p className="mt-2 text-[13px] text-muted">{t("db.historyEmpty")}</p>
      ) : (
        (() => {
          const W = 560, H = 150, P = 8;
          const ys = data.map((d) => d.y);
          const min = Math.min(...ys), max = Math.max(...ys);
          const sx = (i: number) => P + (i / (data.length - 1)) * (W - 2 * P);
          const sy = (y: number) => (max === min ? H / 2 : H - P - ((y - min) / (max - min)) * (H - 2 * P));
          const d = data.map((p, i) => `${i ? "L" : "M"}${sx(i).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
          return (
            <figure className="mt-3">
              <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full" role="img" aria-label={t("db.history")}>
                <path d={`${d} L${sx(data.length - 1)},${H} L${sx(0)},${H} Z`} className="fill-brand/10" />
                <path d={d} className="fill-none stroke-brand" strokeWidth="2.5" strokeLinejoin="round" />
                {data.map((p, i) => (
                  <circle key={p.x} cx={sx(i)} cy={sy(p.y)} r="3" className="fill-brand">
                    <title>{`${formatDate(p.x, lang)}: ${euro(p.y, lang)}`}</title>
                  </circle>
                ))}
              </svg>
              <figcaption className="mt-1 flex justify-between text-[12px] text-muted">
                <span>{formatDate(data[0].x, lang)}</span>
                <span>min {euro(min, lang)} · max {euro(max, lang)}</span>
                <span>{formatDate(data[data.length - 1].x, lang)}</span>
              </figcaption>
            </figure>
          );
        })()
      )}
    </div>
  );
}

function CollectionBox({ cardId }: { cardId: number }) {
  const { t } = useI18n();
  const ids = useMemo(() => [cardId], [cardId]);
  const my = useMyCards(ids);
  const [cond, setCond] = useState<Condition>("NM");
  const [foil, setFoil] = useState(false);

  if (!my.signedIn) {
    return (
      <div className="rounded-tile border border-dashed border-line bg-surface p-5 text-center">
        <p className="text-[14px] text-muted">{t("db.loginToCollect")}</p>
        <Link to="/konto" className={cn(button({ size: "sm" }), "mt-3")}>{t("db.login")}</Link>
      </div>
    );
  }
  const mine = my.items.filter((i) => i.card_id === cardId);
  const wanted = my.wants.has(cardId);
  const existing = mine.find((i) => i.condition === cond && i.foil === foil);

  return (
    <div className="rounded-tile border border-line bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px] font-bold">{t("db.inCollection")}</p>
        <button
          onClick={() => my.toggleWant(cardId)}
          aria-pressed={wanted}
          className={cn(button({ variant: "outline", size: "sm" }), wanted && "border-brand/50 text-brand")}
        >
          <LuHeart className={cn("size-4", wanted && "fill-brand")} />
          {wanted ? t("db.wanted") : t("db.markWanted")}
        </button>
      </div>

      {mine.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-[8px] border border-line">
          {mine.map((i) => (
            <li key={`${i.condition}-${i.foil}`} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-[13.5px] font-semibold">
                {i.condition}
                {i.foil && <span className="ml-1.5 rounded bg-tint px-1.5 py-0.5 text-[11px] text-tint-ink">{t("db.foil")}</span>}
              </span>
              <span className="flex items-center gap-1">
                <button onClick={() => my.save({ ...i, quantity: i.quantity - 1 })} aria-label="−1" className="grid size-8 place-items-center rounded-[7px] border border-line hover:bg-sunken">
                  <LuMinus className="size-4" />
                </button>
                <span className="w-8 text-center text-[14px] font-bold" aria-label={t("db.quantity")}>{i.quantity}</span>
                <button onClick={() => my.save({ ...i, quantity: i.quantity + 1 })} aria-label="+1" className="grid size-8 place-items-center rounded-[7px] border border-line hover:bg-sunken">
                  <LuPlus className="size-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Select label={t("db.condition")} value={cond} onChange={(v) => setCond(v as Condition)} className="w-28">
          {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <label className="flex h-11 items-center gap-2 rounded-[8px] border border-line px-3 text-[14px] font-medium">
          <input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} className="size-4 accent-[#6d3bf5]" />
          {t("db.foil")}
        </label>
        <button
          onClick={() => my.save({ card_id: cardId, condition: cond, foil, quantity: (existing?.quantity ?? 0) + 1 })}
          className={cn(button({ size: "md" }), "flex-1")}
        >
          <LuPlus className="size-4" /> {t("db.add")}
        </button>
      </div>
      <Link to="/zustaende" className="mt-2 inline-block text-[12.5px] font-semibold text-brand hover:underline">{t("cond.whichMine")}</Link>
      {my.error && <p className="mt-2 text-[12.5px] text-sale">{t("db.saveError")}</p>}
      <div className="mt-4 border-t border-line pt-4"><AddToBinder cardId={cardId} /></div>
    </div>
  );
}

const DETAIL_LABELS: Record<string, string> = {
  hp: "HP", types: "Types", stage: "Stage", illustrator: "Illustrator", artist: "Artist", mana_cost: "Mana",
  attribute: "Attribute", race: "Race", atk: "ATK", def: "DEF", level: "Level", archetype: "Archetype",
  color: "Color", cost: "Cost", power: "Power", counter: "Counter", sub_types: "Sub types",
  ink: "Ink", strength: "Strength", willpower: "Willpower", lore: "Lore", illustrators: "Illustrators",
  dp: "DP", play_cost: "Play cost", digi_type: "Type", domain: "Domain", energy: "Energy", might: "Might",
};

export function CardPage({ id }: { id: number }) {
  const { t, lang } = useI18n();
  const isAdmin = useIsAdmin();
  const q = useQuery(`card-${id}`, (db) => fetchCard(db, id));

  if (q.status === "ok" && !q.data) return <Placeholder notFound />;
  if (q.status === "offline") return <div className="container-x py-10"><StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} /></div>;
  if (q.status === "error") return <div className="container-x py-10"><StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} /></div>;
  if (q.status === "loading" || !q.data) {
    return (
      <div className="container-x grid gap-8 py-10 md:grid-cols-[380px_1fr]" aria-busy="true">
        <div className="aspect-[63/88] animate-pulse rounded-tile bg-sunken" />
        <div className="space-y-3"><div className="h-8 w-2/3 animate-pulse rounded bg-sunken" /><div className="h-40 animate-pulse rounded-tile bg-sunken" /></div>
      </div>
    );
  }

  const { card, set, price, history } = q.data;
  const name = localName(card, lang);
  const as = asNameInfo(card, lang);
  const details = Object.entries(card.details ?? {}).filter(([k, v]) => DETAIL_LABELS[k] && v != null && v !== "" && !(Array.isArray(v) && !v.length));
  const browseUrl = set ? (set.game === "pokemon" ? `/karten/pokemon?region=${set.region}${set.region === "as" ? `&lang=${set.lang}` : ""}` : `/karten/${set.game}`) : "/karten";
  const scryfall = typeof card.details?.scryfall_uri === "string" ? (card.details.scryfall_uri as string) : null;

  return (
    <>
      <DbHeader
        crumbs={[
          { label: t("db.nav"), to: "/karten" },
          { label: t(`games.${card.game}`), to: browseUrl },
          ...(set ? [{ label: localName(set, lang), to: `/karten/set/${set.id}` }] : []),
          { label: `${name} #${card.number ?? ""}` },
        ]}
        title={name}
      >
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-muted">
          {set && <Link to={`/karten/set/${set.id}`} className="font-semibold text-brand hover:underline">{localName(set, lang)}</Link>}
          {card.number && <span>#{card.number}</span>}
          {card.rarity && <span>{term("rarity", card.rarity, lang, card.game)}</span>}
          {card.category && <span>{term("category", card.category, lang, card.game)}</span>}
          {set?.region === "as" && <span>{langLabel(set.lang, lang)}</span>}
        </p>
        {as && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-[13.5px] text-muted">
            {as.translated ? (
              <span>{t("db.originalName")}: <b className="text-ink" lang={as.origLang}>{as.original}</b> <span className="text-faint">· {t("db.nameSource")}</span></span>
            ) : (
              <NoTranslation />
            )}
          </p>
        )}
      </DbHeader>

      <div className="container-x grid gap-8 py-8 md:grid-cols-[340px_1fr] lg:grid-cols-[400px_1fr] lg:gap-10">
        <div>
          <div className="relative overflow-hidden rounded-[4.5%/3.2%] shadow-[0_30px_60px_-20px_rgb(30_20_80/0.45)]">
            <CardImage src={card.image_large ?? card.image_small} alt={name} label={`${name} · #${card.number ?? "—"}`} eager fit="cover" className="aspect-[63/88]" />
            {printingsOf(card.details).length === 1 && <FinishSheen finish={printingsOf(card.details)[0]} />}
          </div>
          {card.image_note?.startsWith("lang:") && (
            <p className="mt-2 flex items-start gap-1.5 rounded-[8px] bg-tint px-2.5 py-1.5 text-[12.5px] font-semibold text-tint-ink">
              <LuInfo className="mt-0.5 size-3.5 shrink-0" /> {t("db.imageOtherLang", { lang: langLabel(card.image_note.slice(5), lang) })}
            </p>
          )}
          {card.image_note === "pokemontcg" && <p className="mt-2 text-[11.5px] text-faint">{t("db.imageSourcePtcg")}</p>}
          {printingsOf(card.details).length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">{t("finish.exists")}: {printingsOf(card.details).map((f) => <FinishBadge key={f} finish={f} />)}</p>
          )}
          {scryfall && (
            <a href={scryfall} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-brand">
              Scryfall <LuExternalLink className="size-3.5" />
            </a>
          )}
        </div>
        <div className="space-y-4">
          <CardOffers cardId={card.id} region={set?.region ?? null} game={card.game} />
          {/* Market data is for the shop team only – customers only ever see our own prices. */}
          {isAdmin && <PricePanel price={price} game={card.game} />}
          <CollectionBox cardId={card.id} />
          {isAdmin && <History points={history} />}
          {details.length > 0 && (
            <div className="rounded-tile border border-line bg-surface p-5">
              <p className="text-[15px] font-bold">{t("db.details")}</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-[13.5px] sm:grid-cols-3">
                {details.map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted">{t(`detail.${k}`) === `detail.${k}` ? DETAIL_LABELS[k] : t(`detail.${k}`)}</dt>
                    <dd className="font-semibold">{Array.isArray(v) ? v.map((x) => (k === "types" ? term("type", String(x), lang, card.game) : String(x))).join(", ") : typeof v === "object" ? "" : k === "stage" ? term("stage", String(v), lang, card.game) : String(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
