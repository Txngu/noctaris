import { useCallback, useEffect, useState } from "react";
import { LuArrowLeft, LuArrowRight, LuCheck, LuLoaderCircle, LuSearch, LuUnlink, LuExternalLink, LuCircleCheck, LuImageOff, LuTriangleAlert } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate, Link } from "../../../lib/router";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { displayCardName } from "../../../lib/displayName";
import { diagnose, fetchCard, linkProduct, searchCatalogue, setLinkLock, LEVEL_LABEL, PRODUCT_FIELDS, type Diagnosis, type LinkCard, type LinkProduct, type LinkSet } from "../../../data/cardLink";
import { StateBadge, useLinkContext } from "./LinkPanel";
import { fetchIssues, ISSUES, type Issue } from "./Attention";

/**
 * Admin → Card fixer (owner, 30 Dec 2026: "a helper that shows how my card looks and what the API thinks it is").
 * One problem card at a time: your photo/scan and Excel data on the left, the card the database linked on the right,
 * the best other cards below. One click links the right card (locked against later imports); ← → walks the queue.
 * Nothing is changed without a click. Prices and stock are never touched (admin_link_product only sets the link).
 */

const CARD_ISSUES = new Set(["unlinked_card", "wrong_card_link", "reference_picture_only", "missing_product_image", "legacy_condition", "missing_info"]);
type Full = LinkProduct & { sku: string | null; condition: string | null };
/** Where the physical copy is (admin-only data: stock_locations from the Excel imports, product_private.location). */
type Place = { lagerplatz: string | null; batch: string | null; scan_no: number | null; sheet: string | null; qty: number; csv_file: string | null };

function Big({ src, label }: { src: string | null | undefined; label: string }) {
  return src
    ? <img src={src} alt={label} className="mx-auto aspect-[63/88] w-full max-w-[260px] rounded-[10px] bg-sunken object-contain shadow-tile" />
    : <div className="mx-auto grid aspect-[63/88] w-full max-w-[260px] place-items-center rounded-[10px] bg-sunken text-center text-[13px] text-faint"><span><LuImageOff aria-hidden="true" className="mx-auto mb-1 size-6" />{label}</span></div>;
}

function Row({ k, v, warn }: { k: string; v: string | null | undefined; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-1.5 text-[13px] last:border-0">
      <dt className="text-muted">{k}</dt>
      <dd className={cn("text-right font-semibold", warn && "text-low")}>{warn && <LuTriangleAlert aria-hidden="true" className="mr-1 inline size-3.5" />}{v || "—"}</dd>
    </div>
  );
}

export function CardFixer() {
  const ctx = useLinkContext();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [product, setProduct] = useState<Full | null>(null);
  const [diag, setDiag] = useState<Diagnosis | null>(null);
  const [linked, setLinked] = useState<LinkCard | null>(null);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState({ name: "", set: "", number: "" });
  const [found, setFound] = useState<{ card: LinkCard; set: LinkSet }[] | null>(null);

  const load = useCallback((fresh = false) => {
    setIssues(null);
    fetchIssues(fresh).then((all) => {
      // one entry per product; single cards only (the fixer is about which card it is)
      const seen = new Set<string>();
      setIssues(all.filter((x) => x.category === "single" && CARD_ISSUES.has(x.issue) && !seen.has(x.item_id) && seen.add(x.item_id)));
    }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(() => load(), [load]);

  const queue = issues ?? [];
  const cur = queue[i] ?? null;

  // Load the current product, its linked card and the diagnosis.
  useEffect(() => {
    if (!cur || !ctx || !supabase) return;
    let live = true;
    setProduct(null); setDiag(null); setLinked(null); setFound(null); setPlaces(null);
    (async () => {
      const { data } = await supabase!.from("products").select(`${PRODUCT_FIELDS},sku,condition`).eq("id", cur.item_id).maybeSingle();
      if (!live || !data) return;
      const p = data as unknown as Full;
      setProduct(p);
      void Promise.all([
        supabase!.from("stock_locations").select("lagerplatz,batch,scan_no,sheet,qty,csv_file").eq("product_id", p.id).eq("active", true).order("lagerplatz"),
        supabase!.from("product_private").select("location").eq("product_id", p.id).maybeSingle(),
      ]).then(([a, b]) => {
        if (!live) return;
        const list = ((a.data ?? []) as Place[]).filter((x) => x.lagerplatz || x.batch || x.scan_no != null);
        const loc = (b.data as { location: string | null } | null)?.location;
        if (!list.length && loc) list.push({ lagerplatz: loc, batch: null, scan_no: null, sheet: null, qty: p.stock, csv_file: null });
        setPlaces(list);
      });
      setSearch({ name: p.name_en ?? p.name_de ?? "", set: p.set_code ?? p.set_name ?? "", number: p.card_number ?? "" });
      const [d, c] = await Promise.all([diagnose(p, ctx).catch(() => null), p.card_id ? fetchCard(ctx.db, p.card_id) : Promise.resolve(null)]);
      if (!live) return;
      setDiag(d); setLinked(c);
    })();
    return () => { live = false; };
  }, [cur, ctx]);

  const go = useCallback((d: number) => setI((n) => Math.min(Math.max(0, n + d), Math.max(0, queue.length - 1))), [queue.length]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [go]);

  const finish = (id: string) => {
    setDone((s) => new Set(s).add(id));
    window.dispatchEvent(new Event("attention-changed"));
    window.setTimeout(() => go(1), 350);
  };
  const pick = async (card: LinkCard) => {
    if (!product || !ctx) return;
    setBusy(`c${card.id}`);
    try { await linkProduct(ctx.db, product.id, card.id, false, { price_cents: product.price_cents, stock: product.stock }); finish(product.id); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };
  const confirmLinked = async () => {
    if (!product?.card_id || !ctx) return;
    setBusy("ok");
    try { await setLinkLock(ctx.db, product.id, product.card_id); finish(product.id); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };
  const unlink = async () => {
    if (!product || !supabase) return;
    setBusy("unlink");
    const { error } = await supabase.from("products").update({ card_id: null }).eq("id", product.id);
    if (error) setErr(error.message);
    else { await setLinkLock(supabase, product.id, null); finish(product.id); }
    setBusy(null);
  };
  const find = async () => {
    if (!product || !ctx) return;
    setBusy("search");
    try { setFound(await searchCatalogue(ctx, product.game, { ...search, lang: product.card_language })); }
    finally { setBusy(null); }
  };

  if (err) return <div className="rounded-tile border border-sale/30 bg-sale/5 p-4 text-[14px] text-sale">{err} <button onClick={() => { setErr(null); load(true); }} className="ml-2 font-semibold underline">Try again</button></div>;
  if (!issues || !ctx) return <div className="h-64 animate-pulse rounded-tile bg-sunken" aria-busy="true" />;
  if (!queue.length) return (
    <div className="rounded-tile border border-line bg-surface p-10 text-center shadow-tile">
      <LuCircleCheck aria-hidden="true" className="mx-auto size-10 text-ok" />
      <p className="mt-3 text-[17px] font-bold">No card problems right now</p>
      <p className="mt-1 text-[14px] text-muted">Every single card is linked to a card that fits.</p>
    </div>
  );

  const set = linked ? ctx.sets.find((s) => s.id === linked.set_id) : null;
  const issueTypes = issues.filter((x) => x.item_id === cur?.item_id).map((x) => ISSUES[x.issue] ?? x.issue);
  const suggestions = (found ?? diag?.suggestions.map((s) => ({ card: s.card, set: s.set, level: s.level, conflicting: s.conflicting })) ?? []) as { card: LinkCard; set: LinkSet; level?: keyof typeof LEVEL_LABEL; conflicting?: string[] }[];

  return (
    <div className="space-y-4">
      {/* Queue bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-tile border border-line bg-surface px-4 py-3 shadow-tile">
        <div className="min-w-0 flex-1">
          <h1 className="text-[18px] font-extrabold">Card fixer</h1>
          <p className="text-[13px] text-muted">{i + 1} of {queue.length} cards to check · {done.size} fixed this session · use ← → to move</p>
        </div>
        <div className="h-2 w-40 overflow-hidden rounded-full bg-sunken" aria-hidden="true"><div className="h-full bg-ok transition-all" style={{ width: `${(done.size / queue.length) * 100}%` }} /></div>
        <button onClick={() => go(-1)} disabled={i === 0} className={button({ variant: "outline", size: "sm" })} aria-label="Previous card"><LuArrowLeft className="size-4" /></button>
        <button onClick={() => go(1)} disabled={i >= queue.length - 1} className={button({ variant: "outline", size: "sm" })} aria-label="Next card"><LuArrowRight className="size-4" /></button>
      </div>

      {!product ? <div className="h-[420px] animate-pulse rounded-tile bg-sunken" aria-busy="true" /> : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {issueTypes.map((x) => <span key={x} className="rounded-full bg-low/15 px-2.5 py-1 font-semibold text-low">{x}</span>)}
            {diag && <StateBadge s={diag.state} />}
            {done.has(product.id) && <span className="rounded-full bg-ok/12 px-2.5 py-1 font-semibold text-ok"><LuCheck aria-hidden="true" className="mr-1 inline size-3.5" />Fixed</span>}
            {diag?.summary && <span className="text-muted">{diag.summary}</span>}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Your card */}
            <section className="rounded-tile border-2 border-brand/30 bg-surface p-4 shadow-tile">
              <p className="mb-3 text-[12px] font-bold uppercase tracking-wide text-link">Your card (Excel / scan)</p>
              <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
                <Big src={product.images?.[0]} label="No own photo yet" />
                <dl>
                  <Row k="Name" v={product.name_en || product.name_de} />
                  <Row k="Set" v={[product.set_name, product.set_code].filter(Boolean).join(" · ")} />
                  <Row k="Number" v={product.card_number} />
                  <Row k="Language" v={product.card_language?.toUpperCase()} />
                  <Row k="Rarity" v={product.rarity} />
                  <Row k="Variant" v={product.variant} />
                  <Row k="Condition" v={product.condition} />
                  <Row k="Price · stock" v={`${formatPrice(product.price_cents, "de")} · ${product.stock}`} />
                  <Row k="SKU" v={product.sku} />
                </dl>
              </div>
              {/* Where to find the physical card – to check by hand which card it really is */}
              <div className="mt-3 rounded-[10px] bg-sunken px-3 py-2.5 text-[13px]">
                <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Where it is</p>
                {places == null ? <p className="text-faint">Loading…</p> : places.length === 0 ? (
                  <p className="text-muted">No storage place saved – import the Excel (Lagerplatz) to see it here.</p>
                ) : (
                  <ul className="mt-1 space-y-0.5">
                    {places.slice(0, 6).map((x, k) => (
                      <li key={k} className="font-semibold">
                        {x.lagerplatz ? `Lagerplatz ${x.lagerplatz}` : "—"}
                        {x.batch ? ` · Batch ${x.batch}` : ""}{x.scan_no != null ? ` · Scan No ${x.scan_no}` : ""}
                        <span className="font-normal text-muted">{x.qty ? ` · ${x.qty}×` : ""}{x.sheet ? ` · sheet ${x.sheet}` : ""}{x.csv_file ? ` · ${x.csv_file}` : ""}</span>
                      </li>
                    ))}
                    {places.length > 6 && <li className="text-muted">+{places.length - 6} more places</li>}
                  </ul>
                )}
              </div>
              <Link to={`/admin?tab=products&open=${product.id}`} className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-link hover:underline">Edit product (name, set, number …) <LuExternalLink aria-hidden="true" className="size-3.5" /></Link>
            </section>

            {/* What the database thinks */}
            <section className="rounded-tile border border-line bg-surface p-4 shadow-tile">
              <p className="mb-3 text-[12px] font-bold uppercase tracking-wide text-muted">Card database thinks it is</p>
              {linked ? (
                <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
                  <Big src={linked.image_large ?? linked.image_small} label="No picture" />
                  <div>
                    <dl>
                      <Row k="Name" v={displayCardName(linked.name, undefined, linked.names)} warn={!!diag?.wrongName} />
                      <Row k="Set" v={set ? `${set.name} (${set.lang.toUpperCase()})` : "—"} />
                      <Row k="Number" v={linked.number} />
                      <Row k="Rarity" v={linked.rarity} />
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button onClick={() => void confirmLinked()} disabled={!!busy} className={button({ size: "sm" })}>{busy === "ok" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />} This is correct</button>
                      <button onClick={() => void unlink()} disabled={!!busy} className={button({ variant: "outline", size: "sm" })}>{busy === "unlink" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuUnlink className="size-4" />} Wrong – unlink</button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid h-full place-items-center rounded-[10px] bg-sunken p-8 text-center text-[14px] text-muted">
                  <span>Not linked to any card yet.<br />Pick the right card below.</span>
                </div>
              )}
            </section>
          </div>

          {/* Candidates + search */}
          <section className="rounded-tile border border-line bg-surface p-4 shadow-tile">
            <div className="flex flex-wrap items-end gap-2">
              <h2 className="mr-auto text-[15px] font-bold">{found ? "Search results" : "Cards that could fit"} <span className="font-normal text-muted">– click the right one</span></h2>
              <form onSubmit={(e) => { e.preventDefault(); void find(); }} className="flex flex-wrap gap-2">
                <input aria-label="Name" value={search.name} onChange={(e) => setSearch({ ...search, name: e.target.value })} placeholder="Name" className="h-9 w-40 rounded-[8px] border border-line bg-surface px-2.5 text-[13px]" />
                <input aria-label="Set" value={search.set} onChange={(e) => setSearch({ ...search, set: e.target.value })} placeholder="Set" className="h-9 w-28 rounded-[8px] border border-line bg-surface px-2.5 text-[13px]" />
                <input aria-label="Number" value={search.number} onChange={(e) => setSearch({ ...search, number: e.target.value })} placeholder="#" className="h-9 w-20 rounded-[8px] border border-line bg-surface px-2.5 text-[13px]" />
                <button className={button({ variant: "outline", size: "sm" })} disabled={busy === "search"}>{busy === "search" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSearch className="size-4" />} Search</button>
              </form>
            </div>
            {!diag && !found ? <div className="mt-3 h-40 animate-pulse rounded-[10px] bg-sunken" /> : suggestions.length === 0 ? (
              <p className="mt-3 text-[14px] text-muted">No card found. Check name, set and number above, or fix them in the product.</p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
                {suggestions.slice(0, 18).map(({ card, set: s, level, conflicting }) => (
                  <li key={card.id}>
                    <button onClick={() => void pick(card)} disabled={!!busy} className={cn("flex w-full flex-col items-center gap-1 rounded-[10px] border-2 bg-surface p-2 text-center text-[12px] transition hover:border-brand/60", product.card_id === card.id ? "border-ok" : "border-line")}>
                      {card.image_small ? <img src={card.image_small} alt="" loading="lazy" className="aspect-[63/88] w-full rounded-[6px] bg-sunken object-contain" /> : <span className="grid aspect-[63/88] w-full place-items-center rounded-[6px] bg-sunken text-faint"><LuImageOff className="size-5" /></span>}
                      <b className="line-clamp-1">{displayCardName(card.name, undefined, card.names)}</b>
                      <span className="text-muted">#{card.number}{card.rarity ? ` · ${card.rarity}` : ""}</span>
                      <span className="line-clamp-1 text-faint">{s.name} ({s.lang.toUpperCase()})</span>
                      {level && <span className={cn("line-clamp-2 text-[11px]", level === "exact" ? "text-ok" : "text-low")}>{LEVEL_LABEL[level]}</span>}
                      {conflicting && conflicting.length > 0 && <span className="text-[11px] text-low">differs: {conflicting.join(", ")}</span>}
                      <span className="mt-1 inline-flex items-center gap-1 font-semibold text-link">{busy === `c${card.id}` ? <LuLoaderCircle className="size-3.5 animate-spin" /> : <LuCheck className="size-3.5" />} This is it</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="text-[12.5px] text-muted">Linking only sets which card it is (picture + card page). Price and stock never change. Hand-picked links stay when you import again. <button onClick={() => navigate(`/admin?tab=linking&product=${product.id}`)} className="font-semibold text-link hover:underline">Advanced linking tool</button></p>
        </>
      )}
    </div>
  );
}
