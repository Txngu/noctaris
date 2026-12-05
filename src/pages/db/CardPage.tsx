import { useMemo, useState } from "react";
import { LuHeart, LuMinus, LuPlus, LuInfo, LuExternalLink } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { CONDITIONS, asNameInfo, fetchCard, localName, type Condition } from "../../data/catalog";
import { DbHeader } from "../../components/db/DbHeader";
import { useMyCards } from "../../components/db/useMyCards";
import { langLabel } from "../../components/db/games";
import { NoTranslation } from "../../components/db/NoTranslation";
import { CardOffers } from "../../components/shop/CardOffers";
import { AddToBinder } from "../../components/db/AddToBinder";
import { useShopStock } from "../../components/db/useShopStock";
import { LangFlag, cardLanguages } from "../../components/ui/LangFlag";
import { term } from "../../data/terms";
import { FinishBadge, FinishSheen, finishOf, printingsOf } from "../../components/ui/Finish";
import { StateNotice } from "../../components/ui/StateNotice";
import { CardImage } from "../../components/ui/CardImage";
import { Select } from "../../components/ui/Field";
import { button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { Placeholder } from "../Placeholder";

/** Our own price for this card: cheapest copy we have in stock (never a market price). */
function OurPricePanel({ cardId }: { cardId: number }) {
  const { t, lang } = useI18n();
  const ids = useMemo(() => [cardId], [cardId]);
  const { ready, stock } = useShopStock(ids);
  const s = stock.get(cardId);
  return (
    <div className="rounded-tile border border-line bg-surface p-5">
      <p className="text-[13px] font-semibold uppercase tracking-wide text-faint">{t("db.ourPriceTitle")}</p>
      {!ready ? (
        <div className="mt-2 h-9 w-32 animate-pulse rounded bg-sunken" />
      ) : s ? (
        <>
          <p className="mt-1 text-[32px] font-extrabold tracking-tight">{t("db.fromPrice", { price: formatPrice(s.minCents, lang) })}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[13.5px]">
            <span className="font-semibold text-ok">{t("db.inStockShort", { n: s.units })}</span>
            {s.finishes.map((v) => <FinishBadge key={v} finish={finishOf(v)} label={v} />)}
          </p>
          <p className="mt-3 border-t border-line pt-3 text-[12.5px] text-muted">{t("db.ourPriceNote")}</p>
        </>
      ) : (
        <>
          <p className="mt-1 text-[22px] font-extrabold tracking-tight text-muted">{t("db.notInStock")}</p>
          <p className="mt-1 text-[13px] text-muted">{t("db.notInStockNote")}</p>
        </>
      )}
    </div>
  );
}

function CollectionBox({ cardId, langs }: { cardId: number; langs: string[] }) {
  const { t, lang } = useI18n();
  const [cardLang, setCardLang] = useState(() => (langs.includes(lang) ? lang : langs[0] ?? ""));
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
  const existing = mine.find((i) => i.condition === cond && i.foil === foil && (i.lang ?? "") === cardLang);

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
            <li key={`${i.condition}-${i.foil}-${i.lang}`} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                {i.lang ? <LangFlag code={i.lang} /> : (
                  <select
                    value=""
                    aria-label={t("coll.setLanguage")}
                    onChange={async (e) => {
                      const l = e.target.value;
                      if (!l) return;
                      const into = mine.find((x) => x.condition === i.condition && x.foil === i.foil && x.lang === l);
                      await my.save({ ...i, quantity: 0 });
                      await my.save({ ...i, lang: l, quantity: i.quantity + (into?.quantity ?? 0) });
                    }}
                    className="h-7 rounded-[6px] border border-dashed border-line bg-surface px-1 text-[12px] font-normal text-muted"
                  >
                    <option value="">{t("coll.langUnknown")} – {t("coll.setLanguage")}</option>
                    {langs.map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
                  </select>
                )}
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
        {langs.length > 1 && (
          <Select label={t("coll.cardLanguage")} value={cardLang} onChange={setCardLang} className="w-28">
            {langs.map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
          </Select>
        )}
        <Select label={t("db.condition")} value={cond} onChange={(v) => setCond(v as Condition)} className="w-28">
          {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <label className="flex h-11 items-center gap-2 rounded-[8px] border border-line px-3 text-[14px] font-medium">
          <input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} className="size-4 accent-[#6d3bf5]" />
          {t("db.foil")}
        </label>
        <button
          onClick={() => my.save({ card_id: cardId, condition: cond, foil, lang: cardLang, quantity: (existing?.quantity ?? 0) + 1 })}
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

  const { card, set } = q.data;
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
          {/* Only our own prices are ever shown – no market prices, not even for admins. */}
          <OurPricePanel cardId={card.id} />
          <CardOffers cardId={card.id} region={set?.region ?? null} game={card.game} />
          <CollectionBox cardId={card.id} langs={cardLanguages(card.game, set?.region, set?.lang)} />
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
