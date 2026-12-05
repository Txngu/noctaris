import { useMemo, useState } from "react";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useAuth } from "../../lib/auth";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { fetchMyCollection, localName, TCG_GAMES, type CollectionEntry } from "../../data/catalog";
import { DbHeader } from "../../components/db/DbHeader";
import { useShopStock } from "../../components/db/useShopStock";
import { CardImage } from "../../components/ui/CardImage";
import { Select, Segmented } from "../../components/ui/Field";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";

type Status = "owned" | "duplicates" | "wanted";
type Row = { card: CollectionEntry["card"]; qty: number; wanted: boolean };

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-tile border border-line bg-surface p-4">
      <p className="text-[12.5px] font-semibold text-muted">{label}</p>
      <p className="mt-1 text-[24px] font-extrabold tracking-tight">{value}</p>
      {note && <p className="mt-1 text-[11.5px] leading-snug text-faint">{note}</p>}
    </div>
  );
}

export function Collection() {
  const { t, lang } = useI18n();
  const { user, ready } = useAuth();
  const q = useQuery(`my-collection-${user?.id ?? "anon"}`, async (db) => (user ? fetchMyCollection(db) : null), { cache: false });
  const [game, setGame] = useState("");
  const [setId, setSetId] = useState("");
  const [rarity, setRarity] = useState("");
  const [status, setStatus] = useState<Status>("owned");

  // One row per card (quantities of all conditions/foils summed).
  const rows = useMemo(() => {
    if (q.status !== "ok" || !q.data) return [] as Row[];
    const map = new Map<number, Row>();
    for (const i of q.data.items) {
      const r = map.get(i.card_id) ?? { card: i.card, qty: 0, wanted: false };
      r.qty += i.quantity;
      map.set(i.card_id, r);
    }
    for (const w of q.data.wants) {
      const r = map.get(w.card_id) ?? { card: w.card, qty: 0, wanted: false };
      r.wanted = true;
      map.set(w.card_id, r);
    }
    return [...map.values()];
  }, [q]);

  const owned = rows.filter((r) => r.qty > 0);
  const totalCards = owned.reduce((n, r) => n + r.qty, 0);
  const dupes = owned.reduce((n, r) => n + Math.max(0, r.qty - 1), 0);
  // Only our own shop prices are shown (cheapest copy in stock) – never market prices.
  const ids = useMemo(() => rows.map((r) => r.card.id), [rows]);
  const { ready: stockReady, stock } = useShopStock(ids);
  const inShop = owned.filter((r) => stock.has(r.card.id)).length;

  const sets = useMemo(() => {
    const m = new Map<number, { set: Row["card"]["set"]; owned: number }>();
    for (const r of owned) {
      const e = m.get(r.card.set.id) ?? { set: r.card.set, owned: 0 };
      e.owned++;
      m.set(r.card.set.id, e);
    }
    return [...m.values()].sort((a, b) => b.owned / (b.set.cards_available || 1) - a.owned / (a.set.cards_available || 1));
  }, [owned]);

  const rarities = useMemo(() => [...new Set(rows.map((r) => r.card.rarity).filter(Boolean) as string[])].sort(), [rows]);
  const filtered = rows.filter(
    (r) =>
      (!game || r.card.game === game) &&
      (!setId || String(r.card.set.id) === setId) &&
      (!rarity || r.card.rarity === rarity) &&
      (status === "owned" ? r.qty > 0 : status === "duplicates" ? r.qty > 1 : r.wanted),
  );

  const header = <DbHeader crumbs={[{ label: t("db.nav"), to: "/karten" }, { label: t("db.collection") }]} title={t("db.collection")} side={<span />} />;

  if (!ready) return header;
  if (!user) {
    return (
      <>
        {header}
        <div className="container-x py-10">
          <StateNotice kind="empty" title={t("db.loginToCollect")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} />
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="container-x space-y-8 py-8">
        {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
        {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
        {q.status === "loading" && <div className="h-28 animate-pulse rounded-tile bg-sunken" aria-busy="true" />}

        {q.status === "ok" && rows.length === 0 && (
          <StateNotice kind="empty" title={t("db.emptyCollection")} text={t("db.emptyCollectionText")} action={<ButtonLink to="/karten">{t("db.openDatabase")}</ButtonLink>} />
        )}

        {q.status === "ok" && rows.length > 0 && (
          <>
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Stat label={t("db.statsCards")} value={String(totalCards)} />
              <Stat label={t("db.statsUnique")} value={String(owned.length)} />
              <Stat label={t("db.statsDupes")} value={String(dupes)} />
              <Stat label={t("db.statsWanted")} value={String(rows.filter((r) => r.wanted).length)} />
              <Stat label={t("db.statsInShop")} value={stockReady ? String(inShop) : "…"} note={t("db.statsInShopNote")} />
            </section>

            {sets.length > 0 && (
              <section>
                <h2 className="text-[18px] font-extrabold tracking-tight">{t("db.setProgress")}</h2>
                <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {sets.slice(0, 12).map(({ set, owned: o }) => {
                    const pct = set.cards_available ? Math.round((o / set.cards_available) * 100) : 0;
                    return (
                      <li key={set.id}>
                        <Link to={`/karten/set/${set.id}`} className="block rounded-tile border border-line bg-surface p-3.5 transition hover:border-brand/30">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-[14px] font-bold">{localName(set, lang)}</span>
                            <span className="shrink-0 text-[12.5px] font-semibold text-muted">{pct}%</span>
                          </span>
                          <span className="mt-0.5 block text-[12px] text-faint">{t(`games.${set.game}`)} · {t("db.progress", { a: o, b: set.cards_available })}</span>
                          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-sunken">
                            <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section>
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                <Segmented
                  label={t("db.status")}
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: "owned", label: t("db.owned") },
                    { value: "duplicates", label: t("db.duplicates") },
                    { value: "wanted", label: t("db.wanted") },
                  ]}
                />
                <Select label={t("db.allGames")} value={game} onChange={(v) => { setGame(v); setSetId(""); }} className="lg:w-48">
                  <option value="">{t("db.allGames")}</option>
                  {TCG_GAMES.map((g) => <option key={g} value={g}>{t(`games.${g}`)}</option>)}
                </Select>
                <Select label={t("db.filterSet")} value={setId} onChange={setSetId} className="lg:w-56">
                  <option value="">{t("db.allSets")}</option>
                  {[...new Map(rows.filter((r) => !game || r.card.game === game).map((r) => [r.card.set.id, r.card.set])).values()].map((s) => (
                    <option key={s.id} value={s.id}>{localName(s, lang)}</option>
                  ))}
                </Select>
                <Select label={t("db.rarity")} value={rarity} onChange={setRarity} className="lg:w-48">
                  <option value="">{t("db.allRarities")}</option>
                  {rarities.map((r) => <option key={r} value={r}>{r}</option>)}
                </Select>
                <p className="text-[13.5px] font-semibold text-muted lg:ml-auto">{t("db.cardsFound", { n: filtered.length })}</p>
              </div>

              {filtered.length === 0 ? (
                <StateNotice kind="empty" title={t("db.noCardsFound")} className="mt-4" />
              ) : (
                <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {filtered.map((r) => (
                    <li key={r.card.id}>
                      <Link to={`/karten/karte/${r.card.id}`} className="group block rounded-tile border border-line bg-surface p-2.5 shadow-tile transition hover:shadow-pop">
                        <span className="relative block">
                          <CardImage src={r.card.image_small} alt="" label={`${localName(r.card, lang)} · #${r.card.number ?? "—"}`} fit="cover" className="aspect-[63/88] rounded-[4.5%/3.2%]" />
                          {r.qty > 0 && <span className="absolute left-1.5 top-1.5 rounded-[6px] bg-brand px-1.5 py-0.5 text-[11.5px] font-bold text-white">×{r.qty}</span>}
                        </span>
                        <span className="mt-2 block truncate text-[11.5px] text-faint">{localName(r.card.set, lang)} · #{r.card.number}</span>
                        <span className="block truncate text-[13.5px] font-bold group-hover:text-brand">{localName(r.card, lang)}</span>
                        {!stockReady ? (
                          <span className="mt-1 block h-4 w-14 animate-pulse rounded bg-sunken" />
                        ) : stock.get(r.card.id) ? (
                          <span className="mt-1 block">
                            <span className="block text-[11px] font-semibold text-ok">{t("db.ourPrice")}</span>
                            <span className="block text-[15px] font-extrabold tracking-tight">{t("db.fromPrice", { price: formatPrice(stock.get(r.card.id)!.minCents, lang) })}</span>
                          </span>
                        ) : (
                          <span className="mt-1 block text-[12px] font-semibold text-faint">{t("db.notInStock")}</span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
