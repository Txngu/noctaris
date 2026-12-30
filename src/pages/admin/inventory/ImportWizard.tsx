import { runRestockMails, type RestockRun } from "../tools/restock";
import { narrowCards } from "../../../data/printing";
import { Fragment, useMemo, useState, type ChangeEvent } from "react";
import {
  LuUpload, LuFileSpreadsheet, LuCircleAlert, LuCircleCheck, LuTriangleAlert, LuLink, LuUnlink, LuEyeOff, LuArrowRight, LuLoaderCircle, LuChevronDown,
} from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { readCsv, readXlsx, type Sheet } from "../../../lib/xlsx";
import { readSetsSheet, sheetIssues, type SheetSet } from "../../../data/setMaster";
import { formatPrice } from "../../../lib/format";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import {
  CATEGORY_LABEL, FIELDS, FIELD_LABEL, candidateCards, candidateSets, duplicatePairs, identityChanged, orphanCandidates, itemsFromSheet, markDuplicateSkus, matchProducts, namesAgree, planSheet, productName,
  type Category, type DbCard, type DbSet, type Field, type Item, type SheetPlan, type ShopProduct,
} from "./model";
import { loadBulkRules, loadCards, loadSets, loadShopProducts, runImport, saveBulkRules, salesSinceLastImport, locationIssueIds, runLocationImport, type ApplyRow, type LocationReport } from "./data";
import { displayCardName } from "../../../lib/displayName";
import { useLinkContext } from "../tools/LinkPanel";
import { RecheckSummary } from "../tools/RecheckSummary";
import { loadRecheckProducts, productIdsBySku, recheckProducts, type RecheckReport } from "../../../data/recheck";
import { loadLinkLocks, setLinkLock } from "../../../data/cardLink";
import { CardChoice, ExcelSide, ProductChoice } from "./ChoicePanel";

/** Fields you can keep from the shop instead of taking them from the Excel (key → product columns). */
const KEEP_FIELDS: { key: string; label: string; cols: string[] }[] = [
  { key: "sku", label: "SKU", cols: ["sku"] },
  { key: "name", label: "Name", cols: ["name_de"] },
  { key: "set", label: "Set", cols: ["set_code", "set_name"] },
  { key: "number", label: "Number", cols: ["card_number"] },
  { key: "language", label: "Language", cols: ["card_language", "product_language"] },
  { key: "condition", label: "Condition", cols: ["condition"] },
  { key: "variant", label: "Variant", cols: ["variant"] },
  { key: "price", label: "Price", cols: ["price_cents"] },
  { key: "card", label: "Card link", cols: ["card_id"] },
];
const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

type Mode = "add" | "update" | "stock" | "sync";
type StockMode = "set" | "add";

const MODES: { id: Mode; title: string; text: string }[] = [
  { id: "add", title: "A · Add new products", text: "Creates products that are not in the shop yet. Existing ones are left alone – no duplicates." },
  { id: "update", title: "B · Update existing products", text: "Matches by SKU (then by card + language + condition) and updates name, price, set, stock … Tick “Also add” to create new rows too." },
  { id: "stock", title: "C · Update stock only", text: "Only the quantity changes. Names, prices and descriptions stay as they are." },
  { id: "sync", title: "D · Full inventory sync", text: "Updates the quantity of everything that matches. Optionally adds new products and sets missing ones to 0 – only if you tick it." },
];

const eur = (c: number | null | undefined) => (c == null ? "—" : formatPrice(c, "de"));

type Decision = {
  item: Item;
  cards: DbCard[]; // candidates in the card database
  card: DbCard | null;
  cardAmbiguous: boolean;
  products: ShopProduct[]; // matching shop products
  product: ShopProduct | null;
  productAmbiguous: boolean;
  action: "create" | "update" | "stock" | "skip" | "error" | "choose";
  bySkuChange?: boolean;
  changed?: boolean;
  /** Matched (or to be matched) to an old product whose SKU is no longer in the file. */
  orphan?: boolean;
  reason?: string;
  status: "active" | "draft";
  priceCents: number | null;
  newStock: number | null;
  soldOnline: number;
};

type Prep = {
  products: ShopProduct[];
  sets: DbSet[];
  cardsBySet: Map<number, DbCard[]>;
  sold: Map<string, number>;
  soldSince: string | null;
  rules: Map<string, string>;
  /** Fields you chose to keep from the shop on earlier imports (product id → field keys). */
  keep: Map<string, Set<string>>;
  /** Card links you set by hand (product id → card id). */
  locks: Map<string, number>;
  /** "game|set code" → set name, so sealed rows with only a set code still get their set name. */
  setNames: Map<string, string>;
};

export function ImportWizard() {
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetSets, setSheetSets] = useState<SheetSet[]>([]);
  const [plans, setPlans] = useState<SheetPlan[]>([]);
  const [openMap, setOpenMap] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState("");

  // Default = the usual case (owner, 30 Dec 2026): update everything from the Excel, add new rows, stock = Excel total.
  const [mode, setMode] = useState<Mode>("update");
  const [stockMode, setStockMode] = useState<StockMode>("set");
  const [clearEmpty, setClearEmpty] = useState(false);
  const [addNew, setAddNew] = useState(true);
  const [zeroMissing, setZeroMissing] = useState(false);

  const [prep, setPrep] = useState<Prep | null>(null);
  const [preparing, setPreparing] = useState("");
  const [prepError, setPrepError] = useState("");
  const [cardChoice, setCardChoice] = useState<Record<string, number | null>>({});
  const [productChoice, setProductChoice] = useState<Record<string, string | null>>({});
  // Rows whose "choose" panel is open (rows that still need a decision open by themselves).
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  // Shop vs Excel per product and field ("shop" = keep my value), and the default for all products.
  const [fieldChoice, setFieldChoice] = useState<Record<string, Record<string, "shop" | "excel">>>({});
  const [globalKeep, setGlobalKeep] = useState<Set<string>>(new Set());
  const [rules, setRules] = useState<Map<string, string>>(new Map());
  const [showRarity, setShowRarity] = useState(false);

  const [filter, setFilter] = useState<string>("changes");
  const [page, setPage] = useState(0);
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; stock_changes: number; skipped: number } | null>(null);
  const [locRep, setLocRep] = useState<LocationReport | null>(null);
  const [runError, setRunError] = useState("");
  const [mails, setMails] = useState<RestockRun | null>(null);
  const linkCtx = useLinkContext();
  const [recheck, setRecheck] = useState<RecheckReport | { error: string } | { progress: [number, number] } | null>(null);
  const [setNames, setSetNames] = useState<{ saved: number; error?: string } | null>(null);

  // ─── 1. Read the file ────────────────────────────────────────
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setReadError("");
    setPrep(null);
    setResult(null);
    setRecheck(null);
    setReading(true);
    try {
      const list = /\.(csv|tsv|txt)$/i.test(f.name) ? [readCsv(await f.text(), f.name)] : await readXlsx(await f.arrayBuffer());
      const p = list.map(planSheet).filter((x): x is SheetPlan => !!x);
      if (!p.length) throw new Error("No sheet with recognisable columns (name, quantity, SKU …) was found.");
      // A file written by a script (openpyxl …) has formulas without results. readXlsx calculates them itself;
      // only if some could not be calculated we stop, instead of importing rows without price (owner, 30 Dec 2026).
      const blank = list.filter((sh) => p.some((x) => x.name === sh.name) && (sh.unsaved ?? 0) > 0);
      if (blank.length) throw new Error(`Some formulas in this file could not be calculated by the website (${blank.map((b) => `${b.name}: ${b.unsaved} cells`).join(", ")}), so SKU, stock or price could be missing. Open the file in Excel, let it calculate, save it, then choose it here again.`);
      setFileName(f.name);
      setSheetSets(readSetsSheet(list)); // "Sets" sheet: Set-Code + Sprache → PokéWallet Set ID
      setSheets(list);
      setPlans(p);
    } catch (err) {
      setReadError(err instanceof Error && err.message !== "not_xlsx" ? err.message : "This file could not be read. Please use .xlsx or .csv.");
    } finally {
      setReading(false);
    }
  };

  const updatePlan = (name: string, patch: Partial<SheetPlan>) => {
    setPlans((ps) => ps.map((p) => (p.name === name ? { ...p, ...patch } : p)));
    setPrep(null);
  };

  const items = useMemo(() => {
    const out = plans.filter((p) => p.selected).flatMap((p) => itemsFromSheet(sheets.find((s) => s.name === p.name)!, p));
    markDuplicateSkus(out);
    return out;
  }, [plans, sheets]);
  // Report only: rows whose set code / name do not fit the "Sets" sheet (the Excel is not changed)
  const excelIssues = useMemo(() => sheetIssues(items, sheetSets), [items, sheetSets]);

  // ─── 2. Load what is needed to compare ───────────────────────
  const check = async () => {
    if (!supabase) return;
    setPrepError("");
    setResult(null);
    setRecheck(null);
    try {
      setPreparing("Loading shop products …");
      const products = await loadShopProducts(supabase);
      const games = [...new Set(items.filter((i) => i.category !== "sealed" && i.category !== "accessory").map((i) => i.game).filter((g): g is string => !!g && g !== "accessories"))];
      setPreparing("Loading card database sets …");
      const sets = await loadSets(supabase, games);
      const needed = new Set<number>();
      // Only load cards of sets that can match (keeps it fast).
      for (const it of items) if (it.category !== "sealed" && it.category !== "accessory") for (const s of candidateSets(it, sets)) needed.add(s.id);
      const ids = [...needed];
      setPreparing(`Loading cards of ${ids.length} sets …`);
      const cardsBySet = await loadCards(supabase, ids, (n) => setPreparing(`Loading cards … ${n}/${ids.length} sets`));
      setPreparing("Checking online sales since the last import …");
      const { since, sold } = await salesSinceLastImport(supabase);
      const r = await loadBulkRules(supabase);
      setRules(r);
      setPreparing("Loading your kept fields and hand-made card links …");
      const pids = products.map((p) => p.id);
      const keep = new Map<string, Set<string>>();
      for (let i = 0; i < pids.length; i += 300) {
        const { data, error } = await supabase.from("product_private").select("product_id,keep_fields").in("product_id", pids.slice(i, i + 300));
        if (error) break; // before shop25.sql
        for (const x of (data ?? []) as { product_id: string; keep_fields: string[] | null }[]) if (x.keep_fields?.length) keep.set(x.product_id, new Set(x.keep_fields));
      }
      const locks = await loadLinkLocks(supabase, pids);
      const setNames = new Map<string, string>();
      const sealedGames = [...new Set(items.filter((i) => i.category === "sealed" && i.setCode && !i.setName).map((i) => i.game).filter(Boolean) as string[])];
      if (sealedGames.length) {
        const { data } = await supabase.from("tcg_sets").select("game,code,external_id,name,name_noctaris,lang").in("game", sealedGames).limit(10000);
        // English/international name first
        for (const x of ((data ?? []) as { game: string; code: string | null; external_id: string; name: string; name_noctaris: string | null; lang: string }[]).sort((a, b) => Number(b.lang === "en") - Number(a.lang === "en")))
          for (const c of [x.code, x.external_id]) if (c) { const k = `${x.game}|${c.toLowerCase().replace(/[^a-z0-9]/g, "")}`; if (!setNames.has(k)) setNames.set(k, x.name_noctaris || x.name); }
      }
      setPrep({ products, sets, cardsBySet, sold, soldSince: since, rules: r, keep, locks, setNames });
      setPage(0);
      setFilter("changes");
    } catch (err) {
      setPrepError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreparing("");
    }
  };

  // ─── 3. Decide what happens to each row ──────────────────────
  const decisions = useMemo<Decision[]>(() => {
    if (!prep) return [];
    const bySku = new Map(prep.products.filter((p) => p.sku).map((p) => [p.sku!, p]));
    const fileSkus = new Set(items.map((i) => i.sku).filter(Boolean) as string[]);
    // Every Excel row is its own product – each physical copy differs (centering, photo, price; owner 30 Dec 2026).
    // An old product found only by name + number (not by its SKU) goes to ONE row: earlier imports kept copies together
    // as one product with the total stock, and the new per-row SKUs must not all update that same product
    // (4 rows × stock 1 would leave stock 1). The first row takes it over, the other rows become new products.
    const claimed = new Set<string>();
    return items.map((it) => {
      const cards = it.category === "sealed" || it.category === "accessory" ? [] : candidateCards(it, prep.sets, prep.cardsBySet);
      // Other games: version / rarity / short names pick the print (One Piece AA, SP …; Yu-Gi-Oh! rarities; Riftbound Signature …)
      const agreeing = it.game && it.game !== "pokemon"
        ? narrowCards(it.game, { name: it.name, rarity: it.rarity, variant: it.variant, number: it.number, setCode: it.setCode }, cards, (c) => namesAgree(it, c))
        : cards.filter((c) => namesAgree(it, c));
      let card: DbCard | null = null;
      let cardAmbiguous = false;
      if (it.key in cardChoice) card = cards.find((c) => c.id === cardChoice[it.key]) ?? null;
      else if (agreeing.length === 1) card = agreeing[0];
      else if (cards.length > 1 || (cards.length === 1 && !agreeing.length)) cardAmbiguous = true;

      const exactSku = !!it.sku && bySku.has(it.sku);
      const sure = matchProducts(it, prep.products, bySku, card?.id ?? null, fileSkus).filter((p) => exactSku || !claimed.has(p.id));
      // New SKU but an old product without its SKU in the file looks the same → maybe the set/number was corrected.
      const orphans = sure.length ? [] : orphanCandidates(it, prep.products, fileSkus).filter((p) => !claimed.has(p.id));
      const products = sure.length ? sure : orphans;
      let product: ShopProduct | null = null;
      let productAmbiguous = false;
      const pick = productChoice[it.key];
      const chosenNew = pick === "new";
      if (it.key in productChoice) product = chosenNew ? null : products.find((p) => p.id === pick) ?? null;
      else if (sure.length === 1) product = sure[0];
      else if (products.length > 1 || orphans.length) productAmbiguous = true;

      // Price: from the sheet; bulk cards from the price list (rarity first, then variant).
      let priceCents = it.priceCents;
      if (it.category === "bulk" && priceCents == null) {
        const rarity = it.rarity ?? card?.rarity ?? null;
        // Variant price from the Excel column; a rarity price (optional) overrides it. 0 / empty = no price.
        const r = rarity ? Number(rules.get(`rarity:${rarity}`) || 0) : 0;
        const v = it.variant ? Number(rules.get(`variant:${it.variant}`) || 0) : 0;
        priceCents = r > 0 ? r : v > 0 ? v : null;
      }
      const status: Decision["status"] = priceCents == null ? "draft" : "active";
      const qty = it.qty;
      const base = product?.stock ?? 0;
      const newStock = qty == null ? null : stockMode === "add" ? Math.max(0, base + qty) : qty;
      const soldOnline = product ? prep.sold.get(product.id) ?? 0 : 0;

      let action: Decision["action"];
      let reason: string | undefined;
      if (it.errors.length) action = "error";
      else if (productAmbiguous) {
        action = "choose";
        reason = orphans.length
          ? `New SKU – the set or number was probably corrected. ${orphans.length === 1 ? "This old product is" : `These ${orphans.length} old products are`} no longer in the file: pick the one to update, or “New product”.`
          : `${products.length} shop products fit – choose one`;
      }
      else if (product) {
        if (mode === "add") { action = "skip"; reason = "Already in the shop"; }
        else if (mode === "update") action = "update";
        else action = qty == null ? "skip" : "stock";
        if ((action === "stock") && newStock === product.stock) { action = "skip"; reason = "Stock unchanged"; }
      } else if (chosenNew || mode === "add" || ((mode === "sync" || mode === "update") && addNew)) action = "create";
      else { action = "skip"; reason = "Not in the shop yet"; }

      // Found by name + number although the SKU differs → the set (and so the SKU) was corrected in the Excel.
      const bySkuChange = !!product && !!it.sku && product.sku !== it.sku && product.card_id !== (card?.id ?? -1);
      // Identity in the Excel differs from the shop product: the old card link must not survive (wrong picture).
      if (product && !exactSku) claimed.add(product.id);
      const changed = !!product && identityChanged(it, product);
      if (product && changed && (action === "stock" || action === "skip") && mode !== "add")
        reason = `${reason ? reason + " · " : ""}Set / number / name differ from the shop – use “B · Update existing products” to correct them`;
      return { item: it, cards, card, cardAmbiguous, products, product, productAmbiguous, action, reason, status, priceCents, newStock, soldOnline, bySkuChange: bySkuChange || (!!product && orphans.includes(product)), changed, orphan: orphans.length > 0 };
    });
  }, [prep, items, cardChoice, productChoice, mode, stockMode, addNew, rules]);

  /** Shop value vs Excel value for each field that differs (only fields the Excel fills). */
  const diffs = (d: Decision) => {
    const p = d.product, it = d.item;
    if (!p || d.action !== "update") return [];
    const cardName = (id: number | null | undefined) => {
      if (!id) return "not linked";
      const c = d.cards.find((x) => x.id === id) ?? (d.card?.id === id ? d.card : null);
      return c ? `${displayCardName(c as never)} #${c.number ?? "?"}` : `card ${id}`;
    };
    const rows: { key: string; label: string; shop: string; excel: string }[] = [];
    const add = (key: string, shop: unknown, excel: unknown, show?: (v: unknown) => string) => {
      if (excel == null || excel === "" || same(shop, excel)) return;
      const f = show ?? ((v: unknown) => (v == null || v === "" ? "—" : String(v)));
      rows.push({ key, label: KEEP_FIELDS.find((k) => k.key === key)!.label, shop: f(shop), excel: f(excel) });
    };
    add("sku", p.sku, it.sku);
    add("name", p.name_de, productName(it));
    if (!(same(p.set_code, it.setCode) && (it.setName == null || same(p.set_name, it.setName)))) add("set", [p.set_code, p.set_name].filter(Boolean).join(" · "), [it.setCode, it.setName].filter(Boolean).join(" · "));
    add("number", p.card_number, it.number);
    add("language", p.card_language ?? p.product_language, it.language);
    add("condition", p.condition, it.condition);
    add("variant", p.variant, it.variant);
    add("price", p.price_cents, d.priceCents, (v) => eur(v as number | null));
    if (d.card && d.card.id !== p.card_id) rows.push({ key: "card", label: "Card link", shop: cardName(p.card_id), excel: cardName(d.card.id) });
    return rows;
  };
  /** "shop" = keep my value. Your choice here › remembered from earlier imports › default for all › hand-made card link. */
  const choiceOf = (d: Decision, key: string): "shop" | "excel" => {
    const id = d.product?.id;
    if (!id) return "excel";
    const c = fieldChoice[id]?.[key];
    if (c) return c;
    if (prep?.keep.get(id)?.has(key) || globalKeep.has(key)) return "shop";
    if (key === "card" && prep?.locks.get(id) === d.product?.card_id && !d.changed) return "shop";
    return "excel";
  };
  const choose = (id: string, key: string, v: "shop" | "excel") => setFieldChoice((c) => ({ ...c, [id]: { ...c[id], [key]: v } }));

  // Duplicates an earlier import made because the SKU changed (old product's SKU is no longer in this file).
  const dupPairs = useMemo(() => {
    if (!prep) return [];
    const fileSkus = new Set(items.map((i) => i.sku).filter(Boolean) as string[]);
    return duplicatePairs(decisions.map((d) => ({ item: d.item, product: d.product })), prep.products, fileSkus);
  }, [decisions, prep, items]);

  // Shop products with stock that no row of this file belongs to (old copies, e.g. an older SKU of a card that is now
  // in the file under its new SKU – the import of 30 Dec 2026 left 33 such twins with stock). Products a row is
  // matched to (by SKU or by card) are never in this list. Bulk (BULK:…) and normal products are kept apart:
  // importing INVENTORY never touches the Bulk Master's cards and the other way round.
  const missing = useMemo(() => {
    if (!prep || (mode !== "sync" && mode !== "update")) return [];
    const inFile = new Set(items.map((i) => i.sku).filter(Boolean));
    const used = new Set(decisions.map((d) => d.product?.id).filter(Boolean));
    const kinds = new Set(items.map((i) => i.kind));
    const bulkFile = items.some((i) => i.category === "bulk");
    return prep.products.filter((p) => p.sku && !inFile.has(p.sku) && !used.has(p.id) && p.stock > 0 && p.status !== "archived" && kinds.has(p.kind) && p.sku.startsWith("BULK:") === bulkFile);
  }, [prep, items, mode, decisions]);

  const counts = useMemo(() => {
    const c = { create: 0, update: 0, stock: 0, skip: 0, error: 0, choose: 0, draft: 0, linkCheck: 0, sold: 0, noPrice: 0, differ: 0 };
    for (const d of decisions) {
      if (diffs(d).length) c.differ++;
      c[d.action]++;
      if ((d.action === "create" || d.action === "update") && d.status === "draft") c.draft++;
      if (d.cardAmbiguous && !(d.item.key in cardChoice)) c.linkCheck++;
      if (d.soldOnline > 0 && (d.action === "stock" || d.action === "update")) c.sold++;
      if ((d.action === "create" || d.action === "update") && d.priceCents == null) c.noPrice++;
    }
    return c;
  }, [decisions, cardChoice]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = decisions.filter((d) =>
    filter === "all" ? true :
    filter === "changes" ? ["create", "update", "stock"].includes(d.action) :
    filter === "attention" ? d.action === "error" || d.action === "choose" || (d.cardAmbiguous && !(d.item.key in cardChoice)) || d.soldOnline > 0 || d.item.warnings.length > 0 :
    filter === "draft" ? (d.action === "create" || d.action === "update") && d.status === "draft" :
    filter === "differ" ? diffs(d).length > 0 :
    d.action === filter,
  );
  const PER = 50;
  // A row needing a decision opens by itself until the owner closes it; others open on "change".
  const needsPick = (d: Decision) => (d.action === "choose" && !(d.item.key in productChoice)) || (d.cardAmbiguous && !(d.item.key in cardChoice));
  const isOpen = (d: Decision) => openRows[d.item.key] ?? needsPick(d);
  const pageRows = shown.slice(page * PER, page * PER + PER);

  // Bulk price list keys (rarity from the card database, then variant).
  const bulkKeys = useMemo(() => {
    const rar = new Map<string, number>();
    const vari = new Map<string, number>();
    for (const d of decisions) {
      if (d.item.category !== "bulk") continue;
      const r = d.item.rarity ?? d.card?.rarity;
      if (r) rar.set(r, (rar.get(r) ?? 0) + 1);
      if (d.item.variant) vari.set(d.item.variant, (vari.get(d.item.variant) ?? 0) + 1);
    }
    return { rar: [...rar].sort((a, b) => b[1] - a[1]), vari: [...vari].sort((a, b) => b[1] - a[1]) };
  }, [decisions]);
  const hasBulk = items.some((i) => i.category === "bulk");

  // ─── 4. Apply ────────────────────────────────────────────────
  const buildRows = (): ApplyRow[] => {
    const rows: ApplyRow[] = [];
    for (const d of decisions) {
      if (!["create", "update", "stock"].includes(d.action)) continue;
      const it = d.item;
      const isCard = it.category === "single" || it.category === "bulk" || it.category === "graded";
      const fields: Record<string, unknown> = {
        sku: it.sku,
        game: it.game,
        kind: it.kind,
        status: d.status,
        name_de: productName(it),
        set_name: it.setName ?? (!isCard && it.setCode ? prep?.setNames.get(`${it.game}|${it.setCode.toLowerCase().replace(/[^a-z0-9]/g, "")}`) ?? null : null),
        set_code: it.setCode,
        card_language: isCard ? it.language : null,
        product_language: isCard ? null : it.language,
        price_cents: d.priceCents,
        card_number: it.number,
        rarity: it.rarity ?? d.card?.rarity ?? null,
        condition: it.category === "bulk" ? it.condition ?? rules.get("condition") ?? null : it.condition,
        variant: it.variant,
        grader: it.grader,
        grade: it.grade,
        grade_label: it.gradeLabel,
        cert_number: it.cert,
        brand: it.brand,
        description_de: it.description,
      };
      if (d.card) fields.card_id = d.card.id;
      if (it.image) fields.images = [it.image];
      // Empty cells never overwrite existing data – unless the owner chose so (update mode).
      const product: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fields)) if (v != null || (clearEmpty && d.action === "update" && k !== "sku" && k !== "game" && k !== "kind" && k !== "status")) product[k] = v ?? null;
      if (d.action === "create") product.price_cents = product.price_cents ?? 0;
      // The card changed in the Excel but no card in the database fits yet: drop the old link instead of keeping
      // another card's picture (e.g. Wobbuffet showing Meowth). The recheck after the import looks for the right card.
      if (d.action === "update" && isCard && !d.card && d.changed && d.product?.card_id) product.card_id = null;
      // Fields you chose to keep from the shop are not sent at all.
      if (d.action === "update" && d.product) for (const f of KEEP_FIELDS) if (choiceOf(d, f.key) === "shop") for (const col of f.cols) delete product[col];
      const priv: Record<string, unknown> = { source_sheet: it.sheet };
      if (it.costCents != null || clearEmpty) priv.cost_cents = it.costCents;
      if (it.location != null || clearEmpty) priv.location = it.location;
      if (it.owner != null || clearEmpty) priv.owner = it.owner;
      if (it.notes != null || clearEmpty) priv.notes = it.notes;

      rows.push({
        action: d.action as "create" | "update" | "stock",
        product_id: d.product?.id,
        product: d.action === "stock" ? {} : product,
        private: d.action === "stock" ? undefined : priv,
        qty: it.qty,
      });
    }
    if (zeroMissing) for (const p of missing) rows.push({ action: "zero", product_id: p.id, product: {} });
    return rows;
  };

  const saveAsianSetNames = async () => {
    if (!supabase || !prep) return null;
    const bySet = new Map<number, Map<string, number>>();
    for (const d of decisions) {
      const name = d.item.setName?.trim();
      if (!d.card || !name) continue;
      const set = prep.sets.find((s) => s.id === d.card!.set_id);
      if (!set || set.region !== "as" || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(name)) continue; // only Latin-script names
      const m = bySet.get(set.id) ?? new Map<string, number>();
      m.set(name, (m.get(name) ?? 0) + 1);
      bySet.set(set.id, m);
    }
    // Most frequent name per set (scanner typos on single rows don't win).
    const payload = [...bySet].map(([set_id, m]) => ({ set_id, name: [...m].sort((a, b) => b[1] - a[1])[0][0] }));
    if (!payload.length) return null;
    const { data, error } = await supabase.rpc("admin_set_noctaris_names", { p: payload });
    return error ? { saved: 0, error: error.message } : { saved: Number(data ?? 0) };
  };

  const apply = async () => {
    if (!supabase) return;
    const rows = buildRows();
    setRunError("");
    setRunning({ done: 0, total: rows.length });
    try {
      if (hasBulk) await saveBulkRules(supabase, rules);
      setLocRep(null);
      const issuesBefore = await locationIssueIds(supabase);
      const r = await runImport(supabase, { fileName, mode, stockMode }, rows, (done) => setRunning({ done, total: rows.length }));
      setResult(r);
      // Storage places (Lagerplatz, Batch, Scan No) of every row in the imported sheets – admin-only, never shown to customers.
      const byKey = new Map(decisions.map((d) => [d.item.key, d.product?.id ?? null]));
      setLocRep(await runLocationImport(supabase, r.id, items.map((item) => ({ item, productId: byKey.get(item.key) })), issuesBefore));
      // Remember your "keep my value" choices and lock kept card links, so the next import and the recheck respect them.
      for (const d of decisions) {
        const id = d.product?.id;
        if (!id || d.action !== "update") continue;
        const before = prep?.keep.get(id) ?? new Set<string>();
        const after = new Set(KEEP_FIELDS.map((f) => f.key).filter((k) => k !== "card" && (fieldChoice[id]?.[k] ? fieldChoice[id][k] === "shop" : before.has(k))));
        if ([...after].sort().join() !== [...before].sort().join()) await supabase.from("product_private").upsert({ product_id: id, keep_fields: [...after] }, { onConflict: "product_id" });
        const locked = prep?.locks.get(id);
        if (d.product!.card_id && choiceOf(d, "card") === "shop" && locked !== d.product!.card_id) await setLinkLock(supabase, id, d.product!.card_id);
        // The Excel changed the card itself → your old lock no longer fits; the recheck looks at it again.
        else if (locked && d.changed && choiceOf(d, "card") === "excel") await setLinkLock(supabase, id, null);
      }
      // Recheck every card product the import created or changed: names, sets, numbers and languages may have been
      // corrected, so old card links (and their pictures) are checked again and fixed where the right card is sure.
      const changedIds = rows.filter((x) => x.action === "update" && x.product_id).map((x) => x.product_id!);
      const newSkus = rows.filter((x) => x.action === "create" && typeof x.product.sku === "string").map((x) => x.product.sku as string);
      if (linkCtx && (changedIds.length || newSkus.length)) {
        try {
          setRecheck({ progress: [0, 0] });
          const ids = [...new Set([...changedIds, ...(await productIdsBySku(supabase, newSkus))])];
          const list = await loadRecheckProducts(supabase, ids);
          setRecheck(await recheckProducts(linkCtx, list, { source: "import", onProgress: (a, b) => setRecheck({ progress: [a, b] }) }));
        } catch (e) {
          setRecheck({ error: e instanceof Error ? e.message : String(e) });
        }
      }
      // English names of Asian sets (from the Excel "Set name" column) – only for sets confirmed by a matched card.
      setSetNames(await saveAsianSetNames());
      // Items that just came back in stock → send the waiting wishlist e-mails.
      setMails(await runRestockMails());
      setPrep(null);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(null);
    }
  };

  const changes = counts.create + counts.update + counts.stock + (zeroMissing ? missing.length : 0);

  // ─── UI ──────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-[24px] font-extrabold tracking-tight">Excel import</h1>
        <p className="mt-1 text-[14px] text-muted">Upload your inventory (.xlsx or .csv). Nothing changes in the shop until you confirm the preview.</p>
      </header>

      {result && (
        <div className="rounded-tile border border-ok/40 bg-ok/10 p-5">
          <p className="flex items-center gap-2 text-[16px] font-bold text-ok"><LuCircleCheck className="size-5" /> Import finished</p>
          <p className="mt-1 text-[14px]">
            {result.created} new products · {result.updated} updated · {result.stock_changes} stock changes{result.skipped ? ` · ${result.skipped} skipped` : ""}.
            Every stock change is in <b>Inventory → Stock history</b>.
          </p>
          {setNames && (
            <p className="mt-1 text-[13px] text-muted">
              Asian set names: {setNames.error ? `could not save (${setNames.error})` : `${setNames.saved} English set names from your Excel saved (shown as "Name von Noctaris")`}.
            </p>
          )}
          {locRep && <LocationSummary r={locRep} invalidQty={items.filter((i) => i.errors.some((e) => /quantity/i.test(e))).length} />}
          {recheck && <RecheckSummary r={recheck} />}
          {mails && (
            <p className="mt-1 text-[13px] text-muted">
              Restock e-mails: {mails.error ? `could not run (${mails.error})` : mails.not_configured ? `${mails.pending ?? 0} waiting – no mail service set up yet, nothing was sent` : `${mails.sent ?? 0} sent, ${mails.failed ?? 0} failed`}.
            </p>
          )}
        </div>
      )}

      {/* Step 1 – file */}
      <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
        <h2 className="text-[16px] font-bold">1 · File</h2>
        <label className={cn("mt-3 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-line px-4 py-8 text-center transition hover:border-brand/50 hover:bg-tint/30", reading && "pointer-events-none opacity-60")}>
          {reading ? <LuLoaderCircle className="size-7 animate-spin text-link" /> : <LuUpload className="size-7 text-link" />}
          <span className="text-[14.5px] font-semibold">{reading ? "Reading file …" : fileName ? `${fileName} – choose another file` : "Choose an Excel or CSV file"}</span>
          <span className="text-[12.5px] text-muted">.xlsx · .csv – the file stays on your computer until you confirm.</span>
          <input type="file" accept=".xlsx,.csv,.tsv,.txt" onChange={onFile} className="sr-only" />
        </label>
        {readError && <p className="mt-3 flex items-center gap-2 text-[13.5px] text-sale"><LuCircleAlert className="size-4" /> {readError}</p>}
        {!readError && sheets.some((x) => (x.calculated ?? 0) > 0) && (
          <p className="mt-3 flex items-start gap-2 text-[13px] text-muted" role="status">
            <LuCircleAlert className="mt-0.5 size-4 shrink-0" />
            This file was saved without calculated values (e.g. by a script). The website calculated {sheets.reduce((n, x) => n + (x.calculated ?? 0), 0).toLocaleString("en")} formulas itself (SKU, Bestand, VK …) the same way Excel does.
          </p>
        )}
        {sheetSets.length > 0 && (
          <details className="mt-3 rounded-[10px] border border-line bg-surface p-3 text-[13px]">
            <summary className="cursor-pointer font-semibold">
              Sets sheet: {sheetSets.length} Pokémon sets ({sheetSets.filter((x) => x.pwId).length} with PokéWallet Set ID) · {excelIssues.length} row(s) to check in your Excel
            </summary>
            <p className="mt-1 text-muted">Set code + language decide the set. These rows are only reported – nothing in your Excel is changed.</p>
            {excelIssues.length > 0 && (
              <ul className="mt-2 max-h-[320px] space-y-1 overflow-auto">
                {excelIssues.map((x, i) => <li key={i}><b>{x.sheet} row {x.row}</b> – {x.card}<br /><span className="text-sale">{x.problem}</span></li>)}
              </ul>
            )}
          </details>
        )}

        {plans.length > 0 && (
          <div className="mt-5">
            <p className="text-[13px] font-semibold text-muted">Sheets with recognisable columns – tick the ones to import:</p>
            <ul className="mt-2 divide-y divide-line rounded-[10px] border border-line">
              {plans.map((p) => (
                <li key={p.name} className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex min-w-[180px] flex-1 items-center gap-2.5 text-[14px] font-semibold">
                      <input type="checkbox" checked={p.selected} onChange={(e) => updatePlan(p.name, { selected: e.target.checked })} className="size-4 accent-brand" />
                      <LuFileSpreadsheet className="size-4 text-ok" /> {p.name}
                      <span className="text-[12.5px] font-normal text-muted">· {p.dataRows} rows</span>
                    </label>
                    <select
                      value={p.category}
                      onChange={(e) => updatePlan(p.name, { category: e.target.value as Category })}
                      aria-label={`Category of ${p.name}`}
                      className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"
                    >
                      {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                    </select>
                    <button onClick={() => setOpenMap(openMap === p.name ? null : p.name)} className="flex items-center gap-1 text-[13px] font-semibold text-link">
                      Columns <LuChevronDown className={cn("size-4 transition", openMap === p.name && "rotate-180")} />
                    </button>
                  </div>
                  {p.note && <p className="mt-1 pl-7 text-[12.5px] text-faint">Not preselected: {p.note}</p>}
                  {openMap === p.name && (
                    <div className="mt-3 grid gap-2 pl-7 sm:grid-cols-2 lg:grid-cols-3">
                      {p.headers.map((h, i) => h && (
                        <label key={i} className="flex items-center justify-between gap-2 rounded-[8px] bg-sunken/60 px-2.5 py-1.5 text-[12.5px]">
                          <span className="truncate font-semibold" title={h}>{h}</span>
                          <select
                            value={p.mapping[i] ?? ""}
                            onChange={(e) => {
                              const v = (e.target.value || null) as Field | null;
                              const m = p.mapping.map((x, j) => (j === i ? v : x === v ? null : x));
                              updatePlan(p.name, { mapping: m });
                            }}
                            className="h-8 max-w-[160px] rounded-[6px] border border-line bg-surface px-1.5 text-[12px]"
                          >
                            <option value="">— ignore —</option>
                            {FIELDS.map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Step 2 – how */}
      {plans.length > 0 && (
        <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
          <h2 className="text-[16px] font-bold">2 · What should happen?</h2>
          <div className="mt-3 rounded-[12px] border-2 border-brand/40 bg-brand/5 p-4">
            <p className="text-[15px] font-bold">{mode === "update" && addNew && stockMode === "set" ? "✓ " : ""}Update my shop from this Excel <span className="font-normal text-muted">(recommended)</span></p>
            <ul className="mt-1.5 space-y-0.5 text-[13px] text-muted">
              <li>• New rows become new products, existing ones get the Excel's price, stock and details.</li>
              <li>• Stock = the number in your Excel. Nothing is deleted.</li>
              <li>• You see everything before anything is saved.</li>
            </ul>
            {!(mode === "update" && addNew && stockMode === "set") && (
              <button type="button" onClick={() => { setMode("update"); setAddNew(true); setStockMode("set"); }} className={cn(button({ size: "sm" }), "mt-3")}>Use this</button>
            )}
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer text-[13px] font-semibold text-link">Other options (only stock, only new products, full sync …)</summary>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {MODES.map((m) => (
              <label key={m.id} className={cn("flex cursor-pointer gap-3 rounded-[10px] border p-3", mode === m.id ? "border-brand bg-tint/40" : "border-line hover:border-brand/40")}>
                <input type="radio" name="mode" checked={mode === m.id} onChange={() => setMode(m.id)} className="mt-1 size-4 accent-brand" />
                <span><b className="block text-[14px]">{m.title}</b><span className="text-[12.5px] text-muted">{m.text}</span></span>
              </label>
            ))}
          </div>

          {mode !== "add" && (
            <fieldset className="mt-4 rounded-[10px] border border-line p-3">
              <legend className="px-1 text-[13px] font-bold">What does the Excel quantity mean?</legend>
              <div className="flex flex-wrap gap-2">
                {(["set", "add"] as StockMode[]).map((s) => (
                  <label key={s} className={cn("flex cursor-pointer items-center gap-2 rounded-[8px] border px-3 py-2 text-[13.5px]", stockMode === s ? "border-brand bg-tint/40 font-semibold" : "border-line")}>
                    <input type="radio" name="stockmode" checked={stockMode === s} onChange={() => setStockMode(s)} className="size-4 accent-brand" />
                    {s === "set" ? "Set stock – Excel shows my total (3 online, Excel 15 → 15)" : "Add stock – Excel shows new arrivals (3 online, Excel 15 → 18)"}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="mt-3 space-y-2 text-[13.5px]">
            {mode === "update" && (
              <label className="flex items-center gap-2"><input type="checkbox" checked={clearEmpty} onChange={(e) => setClearEmpty(e.target.checked)} className="size-4 accent-brand" /> Empty Excel cells clear the field in the shop (off = empty cells are ignored)</label>
            )}
            {(mode === "sync" || mode === "update") && (
              <label className="flex items-center gap-2"><input type="checkbox" checked={addNew} onChange={(e) => setAddNew(e.target.checked)} className="size-4 accent-brand" /> Also add products that are not in the shop yet</label>
            )}
            <p className="flex items-start gap-2 text-[12.5px] text-muted"><LuEyeOff className="mt-0.5 size-4 shrink-0" /> Rows without a price are saved but only visible in admin. <b>Notes</b> are saved as internal admin notes – customers never see them, and the product stays visible.</p>
          </div>
          </details>

          <button onClick={check} disabled={!!preparing || !items.length} className={cn(button({ size: "md" }), "mt-4")}>
            {preparing ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuArrowRight className="size-4" />}
            {preparing || `Check ${items.length} rows against the shop (nothing is saved yet)`}
          </button>
          {prepError && <p className="mt-2 text-[13.5px] text-sale">{prepError}</p>}
        </section>
      )}

      {/* Bulk prices */}
      {prep && hasBulk && (
        <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
          <h2 className="text-[16px] font-bold">Bulk prices</h2>
          <p className="mt-1 text-[13px] text-muted">Your bulk file has no sale price. Set a price per <b>Variant</b> (the column in your Excel). Cards without a price stay admin-only. Saved for the next import.</p>
          <div className="mt-3 grid gap-4 lg:grid-cols-3">
            {([["Variant (from your Excel)", bulkKeys.vari, "variant"], ...(showRarity ? [["Optional: price by rarity (overrides the variant price)", bulkKeys.rar, "rarity"]] : [])] as [string, [string, number][], string][]).map(([title, list, prefix]) => (
              <div key={prefix as string}>
                <p className="mb-1.5 text-[12.5px] font-bold uppercase tracking-wide text-faint">{title as string}</p>
                <ul className="space-y-1.5">
                  {(list as [string, number][]).map(([k, n]) => {
                    const key = `${prefix}:${k}`;
                    const v = rules.get(key) ?? "";
                    return (
                      <li key={key} className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="truncate">{k} <span className="text-faint">({n})</span></span>
                        <span className="flex items-center gap-1">
                          <input
                            type="number" min="0" step="0.01" inputMode="decimal"
                            value={v === "" ? "" : Number(v) / 100}
                            onChange={(e) => setRules((m) => new Map(m).set(key, e.target.value === "" || Number(e.target.value) <= 0 ? "" : String(Math.round(Number(e.target.value) * 100))))}
                            aria-label={`Price for ${k}`}
                            className="h-8 w-20 rounded-[6px] border border-line bg-surface px-2 text-right text-[13px]"
                          /> €
                        </span>
                      </li>
                    );
                  })}
                  {!(list as unknown[]).length && <li className="text-[12.5px] text-faint">None found.</li>}
                </ul>
              </div>
            ))}
            <div>
              <p className="mb-1.5 text-[12.5px] font-bold uppercase tracking-wide text-faint">Condition of bulk cards</p>
              <select value={rules.get("condition") ?? ""} onChange={(e) => setRules((m) => new Map(m).set("condition", e.target.value))} className="h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13px]">
                <option value="">— not set —</option>
                {["NM", "LP", "MP", "HP", "DMG"].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <button onClick={() => setShowRarity((s) => !s)} className="mt-3 text-[13px] font-semibold text-link hover:underline">
            {showRarity ? "Hide rarity prices" : "Optional: different price for certain rarities (e.g. Rare) …"}
          </button>
        </section>
      )}

      {/* Step 3 – preview */}
      {prep && (
        <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
          <h2 className="text-[16px] font-bold">3 · Preview</h2>
          {/* Summary first (owner, 30 Dec 2026): what will happen, in big numbers – click one to see those rows. */}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              ["create", "New products", counts.create, "text-ok"],
              ["update", "Updated", counts.update, "text-link"],
              ["choose", "Need your decision", counts.choose, counts.choose ? "text-low" : "text-faint"],
              ["error", "Problems in the Excel", counts.error, counts.error ? "text-sale" : "text-faint"],
            ] as const).map(([k, label, n, tone]) => (
              <button key={k} onClick={() => { setFilter(k); setPage(0); }} aria-pressed={filter === k} className={cn("rounded-[12px] border-2 bg-surface p-3 text-left transition hover:border-brand/40", filter === k ? "border-brand" : "border-line")}>
                <span className={cn("block text-[28px] font-extrabold leading-none", tone)}>{n}</span>
                <span className="mt-1 block text-[13px] font-semibold">{label}</span>
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
            {[
              ["changes", `All changes (${counts.create + counts.update + counts.stock})`],
              ["stock", `Stock only (${counts.stock})`],
              ["attention", "Needs attention"],
              ["differ", `Shop ≠ Excel (${counts.differ})`],
              ["draft", `Admin only (${counts.draft})`],
              ["skip", `Unchanged (${counts.skip})`],
              ["all", `All rows (${decisions.length})`],
            ].map(([k, label]) => (
              <button key={k} onClick={() => { setFilter(k); setPage(0); }} className={cn("rounded-full border px-2.5 py-1 font-semibold", filter === k ? "border-brand bg-brand text-white" : "border-line text-muted hover:border-brand/40")}>{label}</button>
            ))}
          </div>
          {mode === "update" && (
            <div className="mt-3 rounded-[10px] bg-sunken px-3 py-2 text-[12.5px]">
              <p className="font-semibold">When the shop and the Excel differ, keep my shop value for all products:</p>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {KEEP_FIELDS.map((f) => (
                  <label key={f.key} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={globalKeep.has(f.key)} onChange={(e) => setGlobalKeep((g) => { const n = new Set(g); if (e.target.checked) n.add(f.key); else n.delete(f.key); return n; })} />{f.label}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-muted">Or choose per product under “Shop ≠ Excel”. A choice made per product is remembered for the next imports. Card links you set by hand are kept automatically, unless the Excel changes the card itself (set, number, name or language).</p>
            </div>
          )}

          <ul className="mt-3 space-y-1.5 text-[13px]">
            {counts.error > 0 && <li className="flex gap-2 text-sale"><LuCircleAlert className="mt-0.5 size-4 shrink-0" /> {counts.error} rows have errors and will be skipped (see “Errors”).</li>}
            {counts.choose > 0 && <li className="flex gap-2 text-low dark:text-low"><LuTriangleAlert className="mt-0.5 size-4 shrink-0" /> {counts.choose} rows fit more than one shop product – choose the right one, otherwise they are skipped.</li>}
            {counts.linkCheck > 0 && <li className="flex gap-2 text-low dark:text-low"><LuLink className="mt-0.5 size-4 shrink-0" /> {counts.linkCheck} rows fit several cards in the card database (or the name differs) – they are saved without a card link unless you pick one.</li>}
            {counts.sold > 0 && <li className="flex gap-2 text-low dark:text-low"><LuTriangleAlert className="mt-0.5 size-4 shrink-0" /> {counts.sold} products were sold online since the last import{prep.soldSince ? ` (${new Date(prep.soldSince).toLocaleDateString("de-LU")})` : ""}. If your Excel doesn't include these sales yet, its stock is too high.</li>}
            {counts.noPrice > 0 && <li className="flex gap-2 text-muted"><LuEyeOff className="mt-0.5 size-4 shrink-0" /> {counts.noPrice} rows have no price → saved as admin-only.</li>}
          </ul>

          {dupPairs.length > 0 && <DuplicatePanel pairs={dupPairs} onDone={() => void check()} />}

          <div className="-mx-5 mt-4 overflow-x-auto px-5">
            <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-[13px]">
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-faint">
                  {["", "Row", "Product", "Card link", "Shop product", "Stock", "Price", "Notes"].map((h, i) => <th key={i} className="border-b border-line pb-2 pr-3 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((d) => {
                  const it = d.item;
                  return (
                    <Fragment key={it.key}>
                    <tr className="align-top">
                      <td className="border-b border-line py-2 pr-2"><ActionPill d={d} /></td>
                      <td className="border-b border-line py-2 pr-3 text-[12px] text-muted">{it.sheet}<br />#{it.rowNo}</td>
                      <td className="border-b border-line py-2 pr-3">
                        <span className="flex gap-2.5">
                          {d.card?.image_small || d.product?.images?.[0]
                            ? <img src={d.card?.image_small ?? d.product?.images?.[0] ?? ""} alt="" loading="lazy" className="h-[60px] w-[43px] shrink-0 rounded-[3px] bg-sunken object-contain" />
                            : <span className="h-[60px] w-[43px] shrink-0 rounded-[3px] bg-sunken" aria-hidden="true" />}
                          <span className="min-w-0">
                            <b>{productName(it) || "—"}</b>
                            <span className="block text-[12px] text-muted">{[it.setName ?? it.setCode, it.number && `#${it.number}`, it.language, it.condition, it.rarity, it.variant].filter(Boolean).join(" · ")}</span>
                            {it.sku && <span className="block font-mono text-[11px] text-faint">{it.sku}</span>}
                          </span>
                        </span>
                      </td>
                      <td className="border-b border-line py-2 pr-3">
                        {it.category === "sealed" || it.category === "accessory" ? <span className="text-faint">—</span> : d.cards.length === 0 ? (
                          <span className="flex items-center gap-1 text-[12px] text-faint"><LuUnlink className="size-3.5" /> not in card database</span>
                        ) : d.cardAmbiguous || it.key in cardChoice || d.cards.length > 1 ? (
                          <button type="button" onClick={() => setOpenRows((o) => ({ ...o, [it.key]: !isOpen(d) }))}
                            className={cn("rounded-[6px] border px-2 py-1 text-left text-[12px] font-semibold", d.cardAmbiguous && !(it.key in cardChoice) ? "border-low text-low" : "border-line text-link")}>
                            {d.card ? <>{displayCardName(d.card.name, undefined, d.card.names)} #{d.card.number}<br /><span className="font-normal text-muted">{d.cards.length} possible · change</span></> : `Choose card (${d.cards.length})`}
                          </button>
                        ) : (
                          <span className="flex items-center gap-2">
                            {d.card?.image_small && <img src={d.card.image_small} alt="" className="h-10 w-7 rounded-[3px] object-cover" loading="lazy" />}
                            <span className="text-[12px]">{displayCardName(d.card?.name, undefined, d.card?.names)}<br /><span className="text-faint">#{d.card?.number}</span></span>
                          </span>
                        )}
                      </td>
                      <td className="border-b border-line py-2 pr-3">
                        {d.products.length > 1 || d.orphan ? (
                          <button type="button" onClick={() => setOpenRows((o) => ({ ...o, [it.key]: !isOpen(d) }))}
                            className={cn("rounded-[6px] border px-2 py-1 text-left text-[12px] font-semibold", !d.product && productChoice[it.key] !== "new" ? "border-low text-low" : "border-line text-link")}>
                            {d.product ? <>{d.product.name_de}<br /><span className="font-normal text-muted">{d.products.length} possible · change</span></> : productChoice[it.key] === "new" ? "New product · change" : `Choose product (${d.products.length})`}
                          </button>
                        ) : d.product ? <span className="text-[12px]">{d.product.name_de}</span> : <span className="text-[12px] text-faint">new</span>}
                      </td>
                      <td className="whitespace-nowrap border-b border-line py-2 pr-3">
                        {d.newStock == null ? <span className="text-faint">—</span> : (
                          <span><span className="text-muted">{d.product ? d.product.stock : 0}</span> → <b>{d.action === "skip" || d.action === "error" ? (d.product?.stock ?? "—") : d.newStock}</b></span>
                        )}
                        {d.soldOnline > 0 && <span className="block text-[11.5px] text-low dark:text-low">{d.soldOnline} sold online</span>}
                      </td>
                      <td className="whitespace-nowrap border-b border-line py-2 pr-3">
                        {d.product && d.action === "update" && d.product.price_cents !== d.priceCents ? <><span className="text-muted">{eur(d.product.price_cents)}</span> → <b>{eur(d.priceCents)}</b></> : eur(d.priceCents)}
                        {(d.action === "create" || d.action === "update") && d.status === "draft" && <span className="mt-0.5 flex items-center gap-1 text-[11.5px] text-muted"><LuEyeOff className="size-3.5" /> admin only</span>}
                      </td>
                      <td className="border-b border-line py-2 text-[12px]">
                        {d.reason && <p className="text-muted">{d.reason}</p>}
                        {d.bySkuChange && <p className="text-low">Found by name + number – the SKU changed from {d.product?.sku ?? "none"} (set corrected?). The product is updated, no duplicate is created – choose below which SKU stays.</p>}
                        {d.changed && d.action === "update" && !d.card && d.product?.card_id && <p className="text-low">Card details changed and no card fits yet – the old card link (and its picture) is removed.</p>}
                        {it.errors.map((e, i) => <p key={`e${i}`} className="text-sale">{e}</p>)}
                        {it.warnings.map((w, i) => <p key={`w${i}`} className="text-low dark:text-low">{w}</p>)}
                        {it.notes && <p className="text-faint">Admin note (only admins see it): {it.notes}</p>}
                        {(() => {
                          const df = diffs(d);
                          if (!df.length || !d.product) return null;
                          const id = d.product.id;
                          return (
                            <details className="mt-1" open={filter === "differ"}>
                              <summary className="cursor-pointer font-semibold text-link">{df.length} difference{df.length === 1 ? "" : "s"} – shop or Excel?</summary>
                              <table className="mt-1 text-[12px]"><tbody>
                                {df.map((x) => {
                                  const c = choiceOf(d, x.key);
                                  return (
                                    <tr key={x.key}>
                                      <td className="pr-2 text-muted">{x.label}</td>
                                      <td className="pr-1"><button onClick={() => choose(id, x.key, "shop")} className={cn("rounded-[6px] border px-1.5 py-0.5 text-left", c === "shop" ? "border-brand bg-brand/10 font-semibold" : "border-line text-muted")}>Shop: {x.shop}</button></td>
                                      <td><button onClick={() => choose(id, x.key, "excel")} className={cn("rounded-[6px] border px-1.5 py-0.5 text-left", c === "excel" ? "border-brand bg-brand/10 font-semibold" : "border-line text-muted")}>Excel: {x.excel}</button></td>
                                    </tr>
                                  );
                                })}
                              </tbody></table>
                            </details>
                          );
                        })()}
                      </td>
                    </tr>
                    {isOpen(d) && (
                      <tr>
                        <td colSpan={8} className="border-b border-line bg-sunken/50 p-3">
                          <div className="space-y-3">
                            <ExcelSide it={it} card={d.card} sets={prep.sets} price={d.priceCents} />
                            {(d.products.length > 1 || d.orphan) && (
                              <ProductChoice it={it} products={d.products} chosen={d.product?.id ?? (productChoice[it.key] === "new" ? "new" : null)} allowNew={!!d.orphan} price={d.priceCents}
                                onPick={(id) => setProductChoice((c) => ({ ...c, [it.key]: id }))} />
                            )}
                            {d.cards.length > 0 && (d.cardAmbiguous || it.key in cardChoice || d.cards.length > 1) && (
                              <CardChoice cards={d.cards} sets={prep.sets} chosen={d.card?.id ?? null} onPick={(id) => setCardChoice((c) => ({ ...c, [it.key]: id }))} />
                            )}
                            <button type="button" onClick={() => setOpenRows((o) => ({ ...o, [it.key]: false }))} className={button({ variant: "outline", size: "sm" })}>Done – close</button>
                          </div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
                {!pageRows.length && <tr><td colSpan={8} className="py-6 text-center text-muted">Nothing in this view.</td></tr>}
              </tbody>
            </table>
          </div>
          {shown.length > PER && (
            <div className="mt-3 flex items-center justify-between text-[13px]">
              <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className={button({ variant: "outline", size: "sm" })}>Previous</button>
              <span className="text-muted">{page * PER + 1}–{Math.min(shown.length, page * PER + PER)} of {shown.length}</span>
              <button disabled={(page + 1) * PER >= shown.length} onClick={() => setPage((p) => p + 1)} className={button({ variant: "outline", size: "sm" })}>Next</button>
            </div>
          )}

          {missing.length > 0 && (
            <div className="mt-5 rounded-[10px] border border-low/50 bg-low/10 p-4">
              <p className="text-[14px] font-bold">{missing.length} products with stock are in the shop but not in this file</p>
              <p className="mt-0.5 text-[12.5px] text-muted">Usually old copies of cards that are now in your Excel under a new SKU – otherwise the shop counts them twice. {missing.slice(0, 8).map((p) => `${p.name_de} (${p.stock}, ${p.sku})`).join(", ")}{missing.length > 8 ? " …" : ""}</p>
              <label className="mt-2 flex items-center gap-2 text-[13.5px] font-semibold">
                <input type="checkbox" checked={zeroMissing} onChange={(e) => setZeroMissing(e.target.checked)} className="size-4 accent-brand" />
                Set these {missing.length} products to stock 0 (they are not deleted)
              </label>
            </div>
          )}

          {/* Step 4 – confirm */}
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <p className="flex-1 text-[13.5px]">
              Mode <b>{MODES.find((m) => m.id === mode)?.title}</b>{mode !== "add" && <> · Stock <b>{stockMode === "set" ? "set to the Excel quantity" : "Excel quantity added"}</b></>}
              <br /><span className="text-muted">{counts.create} new · {counts.update} updated · {counts.stock} stock changes{zeroMissing ? ` · ${missing.length} set to 0` : ""}</span>
            </p>
            <button onClick={apply} disabled={!!running || changes === 0} className={button({ size: "lg" })}>
              {running ? <LuLoaderCircle className="size-5 animate-spin" /> : <LuCircleCheck className="size-5" />}
              {running ? `Saving … ${running.done}/${running.total}` : `Confirm import (${changes})`}
            </button>
          </div>
          {runError && <p className="mt-2 text-[13.5px] text-sale">{runError}</p>}
        </section>
      )}
    </div>
  );
}

function ActionPill({ d }: { d: Decision }) {
  const map: Record<Decision["action"], [string, string]> = {
    create: ["New", "bg-ok/15 text-ok"],
    update: ["Update", "bg-tint text-tint-ink"],
    stock: ["Stock", "bg-tint text-tint-ink"],
    skip: ["Skip", "bg-sunken text-muted"],
    error: ["Error", "bg-sale/15 text-sale"],
    choose: ["Choose", "bg-low/20 text-low"],
  };
  const [label, cls] = map[d.action];
  return <span className={cn("inline-block whitespace-nowrap rounded-[6px] px-2 py-0.5 text-[11.5px] font-bold", cls)}>{label}</span>;
}

/**
 * Merge duplicates made by an earlier import: the OLD product (orders, photos, binder links stay attached) takes over
 * SKU, set, number, stock and price of the new copy; the new copy is hidden (admin only, stock 0, SKU …~dup-…, kept for history – nothing deleted).
 */
function DuplicatePanel({ pairs, onDone }: { pairs: { keep: ShopProduct; dup: ShopProduct; item: Item }[]; onDone: () => void }) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(pairs.map((p) => p.dup.id)));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const merge = async () => {
    if (!supabase) return;
    setBusy(true); setMsg("");
    let ok = 0; const errs: string[] = [];
    for (const { keep, dup } of pairs.filter((p) => sel.has(p.dup.id))) {
      try {
        const { data: full, error: e1 } = await supabase.from("products")
          .select("sku,name_de,name_en,set_code,set_name,card_number,rarity,variant,condition,card_language,price_cents,stock,card_id,status").eq("id", dup.id).single();
        if (e1 || !full) throw new Error(e1?.message ?? "not found");
        const { error: e2 } = await supabase.from("products").update({ sku: `${full.sku}~dup-${dup.id.slice(0, 8)}`, status: "draft", stock: 0 }).eq("id", dup.id); // hidden copy (the shop has no "archived" status)
        if (e2) throw new Error(e2.message);
        const { sku, name_de, name_en, set_code, set_name, card_number, rarity, variant, condition, card_language, price_cents, stock, card_id, status } = full;
        // Empty values of the copy never wipe what the old product has (e.g. its set name).
        const patch = Object.fromEntries(Object.entries({ sku, name_de, name_en, set_code, set_name, card_number, rarity, variant, condition, card_language, price_cents, stock, card_id, status }).filter(([k, v]) => v != null && v !== "" || k === "stock"));
        const { error: e3 } = await supabase.from("products").update(patch).eq("id", keep.id);
        if (e3) throw new Error(e3.message);
        ok++;
      } catch (e) { errs.push(`${dup.name_de}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    setMsg(`${ok} merged.${errs.length ? ` Failed: ${errs.join("; ")}` : ""}`);
    setBusy(false);
    onDone();
  };
  return (
    <section className="mt-4 rounded-[12px] border border-low/40 bg-low/5 p-4 text-[13px]">
      <h3 className="flex items-center gap-2 text-[14.5px] font-bold"><LuTriangleAlert className="size-4 text-low" /> {pairs.length} duplicate{pairs.length > 1 ? "s" : ""} from an earlier import</h3>
      <p className="mt-1 text-muted">The SKU changed (set or number corrected), so an earlier import created a second product. Merge = the old product gets the new SKU, set, number, stock and price; the copy is hidden with stock 0 (nothing is deleted, orders and photos stay on the old product).</p>
      <ul className="mt-2 max-h-64 space-y-1 overflow-auto">
        {pairs.map(({ keep, dup }) => (
          <li key={dup.id} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 accent-brand" checked={sel.has(dup.id)} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(dup.id); else n.delete(dup.id); return n; })} />
            <span><b>{keep.name_de}</b> · old {keep.sku} (stock {keep.stock}) ← new {dup.sku} (stock {dup.stock})</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center gap-3">
        <button disabled={busy || !sel.size} onClick={() => void merge()} className={button({ size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : null}Merge {sel.size} selected</button>
        {msg && <span className="text-muted">{msg}</span>}
      </div>
    </section>
  );
}

/** Import report for storage places (numbers come back from the database). */
function LocationSummary({ r, invalidQty }: { r: LocationReport; invalidQty: number }) {
  const src = r.workbooks.map((w) => (w === "bulk" ? "Bulk (Collection Master)" : "Main inventory (Einzelkarten / Sealed / Slabs)")).join(" + ");
  return (
    <div className="mt-2 rounded-[8px] border border-line bg-surface px-3 py-2 text-[13px]">
      <p className="font-semibold">Storage places{src ? ` · ${src}` : ""}</p>
      {r.error ? <p className="text-sale">{r.error}</p> : (
        <ul className="mt-1 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
          <li>Sheets: {r.sheets.join(", ") || "—"}</li>
          <li>Rows with a storage place: {r.rows}</li>
          <li>New physical entries: {r.new}</li>
          <li>Updated physical entries: {r.updated}</li>
          <li>Storage locations changed: {r.lagerplatz_changed}</li>
          <li>Batches changed: {r.batch_changed}</li>
          <li>Scan numbers changed: {r.scan_changed}</li>
          <li>No longer in the file (set to 0, kept for history): {r.switched_off}</li>
          <li className={r.missing_lagerplatz ? "text-sale" : ""}>In stock without Lagerplatz: {r.missing_lagerplatz}</li>
          {r.workbooks.includes("bulk") && <li className={r.missing_batch_scan ? "text-sale" : ""}>Bulk without Batch or Scan No: {r.missing_batch_scan}</li>}
          <li className={r.duplicates ? "text-sale" : ""}>Possible duplicate entries (same Batch + Scan No): {r.duplicates}</li>
          <li className={invalidQty ? "text-sale" : ""}>Invalid quantities (row skipped): {invalidQty}</li>
          <li className={r.skipped_same_sku ? "text-sale" : ""}>Not saved – same SKU on several rows: {r.skipped_same_sku}</li>
          <li className={r.no_product ? "text-sale" : ""}>Rows without a shop product yet: {r.no_product}</li>
          <li className={r.possible_overlap ? "text-sale" : ""}>Same card in bulk and single cards (check it is not counted twice): {r.possible_overlap}</li>
          {r.issues_resolved != null && <li>Needs Attention storage issues: {r.issues_before} before → {r.issues_after} now ({r.issues_resolved} resolved)</li>}
        </ul>
      )}
      {r.overlap_examples.length > 0 && <p className="mt-1 text-[12px] text-muted">e.g. {r.overlap_examples.slice(0, 5).map((x) => x.name).join(", ")}</p>}
    </div>
  );
}
