import { useEffect, useState } from "react";
import { langCode } from "../../components/db/games";
import { LuPackage, LuReceipt, LuCalendarDays, LuLandmark, LuPercent, LuHouse, LuWrench, LuTruck, LuSettings, LuFileText, LuStar, LuMail, LuNewspaper, LuShieldAlert, LuUsers, LuLifeBuoy, LuKeyRound } from "react-icons/lu";
import { useAuth } from "../../lib/auth";
import { MfaGate, Security } from "./tools/Security";
import { supabase } from "../../lib/supabase";
import { Link, navigate, useLocation } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { KINDS, CONDITIONS, ACCESSORY_KINDS } from "../../data/types";
import { PrivateBox } from "./PrivateBox";
import { InventoryDashboard } from "./inventory/InventoryDashboard";
import { ImportWizard } from "./inventory/ImportWizard";
import { LuBoxes, LuFileSpreadsheet, LuImageOff, LuMailCheck, LuClipboardCheck, LuBellRing } from "react-icons/lu";
import { MissingImages } from "./tools/MissingImages";
import { BulkPhotos } from "./tools/BulkPhotos";
import { LaunchAdmin } from "./tools/LaunchAdmin";
import { DataCleanup } from "./tools/DataCleanup";
import { WishlistDemand } from "./tools/WishlistDemand";
import { SetImages } from "./tools/SetImages";
import { Featured } from "./tools/Featured";
import { Packing } from "./tools/Packing";
import { RestockMails } from "./tools/RestockMails";
import { Attention, AttentionBanner, LEGACY_CONDITIONS, useAttentionCount } from "./tools/Attention";
import { LuTriangleAlert, LuImage, LuImages, LuSparkle, LuLibrary, LuTimer, LuShieldCheck, LuHeart } from "react-icons/lu";
import { SetInventory } from "./tools/SetInventory";
import { SetHint } from "./tools/SealedSets";
import { ImageProviders } from "./tools/ImageProviders";
import { CardLinking } from "./tools/CardLinking";
import { PokeWallet } from "./tools/PokeWallet";
import { LinkFormField } from "./tools/LinkFormField";
import { LuCloud, LuLink } from "react-icons/lu";

/** Admin pages that are not simple tables. */
const PAGES = {
  today: { icon: LuHouse, title: "Today", el: () => <Today /> },
  fixer: { icon: LuWrench, title: "Card fixer", el: () => <CardFixer /> },
  inventory: { icon: LuBoxes, title: "Inventory", el: () => <div className="space-y-4"><AttentionBanner /><InventoryDashboard /></div> },
  setstock: { icon: LuLibrary, title: "Inventory by set", el: () => <SetInventory /> },
  pictures: { icon: LuImages, title: "Card pictures", el: () => <ImageProviders /> },
  linking: { icon: LuLink, title: "Card linking", el: () => <CardLinking /> },
  pokewallet: { icon: LuCloud, title: "PokéWallet API Management", el: () => <PokeWallet /> },
  attention: { icon: LuTriangleAlert, title: "Needs attention", el: () => <Attention /> },
  security: { icon: LuKeyRound, title: "2-step login", el: () => <Security /> },
  launch: { icon: LuTimer, title: "Launch countdown", el: () => <LaunchAdmin /> },
  cleanup: { icon: LuShieldCheck, title: "Data cleanup", el: () => <DataCleanup /> },
  wishdemand: { icon: LuHeart, title: "Wishlist demand", el: () => <WishlistDemand /> },
  import: { icon: LuFileSpreadsheet, title: "Excel import", el: () => <ImportWizard /> },
  images: { icon: LuImageOff, title: "Missing images", el: () => <MissingImages /> },
  bulkphotos: { icon: LuImages, title: "Bulk product photos", el: () => <BulkPhotos /> },
  setimages: { icon: LuImage, title: "Missing set logos", el: () => <SetImages /> },
  featured: { icon: LuSparkle, title: "Featured cards", el: () => <Featured /> },
  packing: { icon: LuClipboardCheck, title: "To pack", el: () => <Packing /> },
  restock: { icon: LuMailCheck, title: "Restock e-mails", el: () => <RestockMails /> },
  trades: { icon: LuHandCoins, title: "Trade requests", el: () => <TradeRequests /> },
  tradesettings: { icon: LuSlidersHorizontal, title: "Sell & Trade settings", el: () => <TradeSettings /> },
  qrcodes: { icon: LuQrCode, title: "Website QR codes", el: () => <QrCodes /> },
};
import { useI18n } from "../../lib/i18n";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink } from "../../components/ui/Button";
import { AdminTable, CardLookup, slugify, type Resource, type Row } from "./AdminTable";
import { cn } from "../../lib/cn";
import { OrderPicking } from "./tools/OrderPicking";
import { Today } from "./tools/Today";
import { CardFixer } from "./tools/CardFixer";
import { TradeRequests } from "./tools/TradeRequests";
import { TradeSettings } from "./tools/TradeSettings";
import { LuHandCoins, LuSlidersHorizontal, LuQrCode } from "react-icons/lu";
import { QrCodes } from "./tools/QrCodes";

const eur = (c: unknown) => (c == null ? "—" : formatPrice(Number(c), "de"));
const date = (d: unknown) => (d ? new Date(String(d)).toLocaleString("de-LU", { dateStyle: "short", timeStyle: "short" }) : "—");
const pill = (text: string, tone: "ok" | "warn" | "muted" | "brand" = "muted") => (
  <span className={cn("rounded-[6px] px-2 py-0.5 text-[12px] font-semibold", tone === "ok" ? "bg-ok/15 text-ok" : tone === "warn" ? "bg-low/20 text-low" : tone === "brand" ? "bg-tint text-tint-ink" : "bg-sunken text-muted")}>{text}</span>
);

const SHOP_GAMES = [
  { value: "pokemon", label: "Pokémon" }, { value: "onepiece", label: "One Piece" }, { value: "magic", label: "Magic: The Gathering" },
  { value: "yugioh", label: "Yu-Gi-Oh!" },
  { value: "riftbound", label: "Riftbound" }, { value: "accessories", label: "Accessories" },
];

function useKindOptions() {
  const { t } = useI18n();
  return KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }));
}

/** Order lines, shown inside an order. */
function OrderItems({ row }: { row: Row }) {
  const items = (row.order_items as { name: string; qty: number; unit_cents: number }[]) ?? [];
  return (
    <ul className="divide-y divide-line rounded-[8px] border border-line text-[13.5px]">
      {items.map((i, n) => <li key={n} className="flex justify-between px-3 py-2"><span>{i.qty} × {i.name}</span><span>{eur(i.unit_cents * i.qty)}</span></li>)}
      <li className="flex justify-between bg-sunken px-3 py-2"><span>Subtotal / shipping / discount</span><span>{eur(row.subtotal_cents)} / {eur(row.shipping_cents)} / −{eur(row.discount_cents)}</span></li>
      <li className="flex justify-between px-3 py-2 font-bold"><span>Total</span><span>{eur(row.total_cents)}</span></li>
      {row.id && ["paid", "shipped", "cancelled", "refunded"].includes(String(row.status)) && (
        <li className="p-2"><OrderPicking orderId={String(row.id)} orderNumber={row.number as number} status={String(row.status)} /></li>
      )}
    </ul>
  );
}

function Signups({ row }: { row: Row }) {
  const [list, setList] = useState<{ name: string; email: string; created_at: string }[] | null>(null);
  useEffect(() => {
    if (!row.id || !supabase) return setList([]);
    supabase.from("event_signups").select("name,email,created_at").eq("event_id", row.id as string).order("created_at").then(({ data }) => setList(data ?? []));
  }, [row.id]);
  if (!row.id) return <p className="text-[13px] text-muted">Sign-ups appear here after saving.</p>;
  if (!list) return <div className="h-16 animate-pulse rounded bg-sunken" />;
  return (
    <div>
      <p className="mb-2 text-[13px] font-semibold">{list.length} sign-ups{row.capacity ? ` of ${row.capacity}` : ""}</p>
      <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-[8px] border border-line text-[13px]">
        {list.map((s, i) => <li key={i} className="flex justify-between gap-3 px-3 py-1.5"><span>{s.name}</span><a href={`mailto:${s.email}`} className="text-link">{s.email}</a></li>)}
        {!list.length && <li className="px-3 py-3 text-muted">No sign-ups yet.</li>}
      </ul>
    </div>
  );
}

function useResources(locations: { value: string; label: string }[]): Record<string, Resource & { icon: typeof LuPackage }> {
  const kinds = useKindOptions();
  const statusOpts = [
    { value: "draft", label: "Draft (hidden)" }, { value: "active", label: "Active" }, { value: "preorder", label: "Pre-order" }, { value: "coming_soon", label: "Coming soon" },
  ];
  const isSingle = (r: Row) => r.kind === "single" || r.kind === "graded";
  return {
    products: {
      icon: LuPackage,
      table: "products",
      title: "Products",
      order: { column: "created_at" },
      searchColumns: ["name_de", "name_en", "set_name", "slug", "sku"],
      defaults: { status: "draft", game: "pokemon", kind: "booster_display", stock: 0, images: [], is_new: false },
      note: "Everything we have. Search by name, SKU, set or card number and narrow it down with the filters. Draft = hidden in the shop. Prices incl. VAT.",
      server: {
        search: ["name_de", "name_en", "name_fr", "sku", "set_name", "set_code", "card_number", "slug", "cert_number"],
        filters: [
          { key: "status", label: "Status", options: statusOpts },
          { key: "game", label: "Game", options: SHOP_GAMES },
          { key: "kind", label: "Type", options: kinds },
          { key: "stock", label: "Stock", options: [{ value: "in", label: "In stock" }, { value: "low", label: "Low (1–3)" }, { value: "out", label: "Sold out (0)" }],
            apply: (q, v) => (v === "in" ? q.gt("stock", 0) : v === "low" ? q.gte("stock", 1).lte("stock", 3) : q.eq("stock", 0)) },
          { key: "condition", label: "Condition", options: [...CONDITIONS.map((c) => ({ value: c, label: c })), ...LEGACY_CONDITIONS.map((c) => ({ value: c, label: `${c} (old)` }))] },
          { key: "card_language", label: "Card language", options: ["en", "de", "fr", "it", "es", "pt", "nl", "ja", "ko", "zh-tw", "zh-cn", "th", "id"].map((l) => ({ value: l, label: l.toUpperCase() })),
            apply: (q, v) => q.ilike("card_language", v) },
          { key: "photo", label: "Own photo", options: [{ value: "yes", label: "Has photo" }, { value: "no", label: "No photo" }],
            apply: (q, v) => (v === "yes" ? q.neq("images", "{}") : q.eq("images", "{}")) },
          { key: "sale", label: "Price", options: [{ value: "sale", label: "On sale" }, { value: "bulk", label: "Under €1 (bulk)" }],
            apply: (q, v) => (v === "sale" ? q.not("compare_at_cents", "is", null) : q.lt("price_cents", 100)) },
        ],
        sorts: [
          { value: "updated", label: "Last changed", column: "updated_at", ascending: false },
          { value: "created", label: "Newest", column: "created_at", ascending: false },
          { value: "name", label: "Name A–Z", column: "name_de", ascending: true },
          { value: "sku", label: "SKU", column: "sku", ascending: true },
          { value: "set", label: "Set", column: "set_name", ascending: true },
          { value: "stock_low", label: "Stock: lowest first", column: "stock", ascending: true },
          { value: "stock_high", label: "Stock: highest first", column: "stock", ascending: false },
          { value: "price_high", label: "Price: highest first", column: "price_cents", ascending: false },
          { value: "price_low", label: "Price: lowest first", column: "price_cents", ascending: true },
        ],
      },
      beforeSave: (r) => ({ ...r, slug: r.slug ? slugify(String(r.slug)) : slugify(`${r.name_de ?? ""}${r.card_number ? `-${r.card_number}` : ""}${r.condition ? `-${r.condition}` : ""}`), updated_at: new Date().toISOString() }),
      columns: [
        { key: "images", label: "", render: (r) => <CardImage src={(r.images as string[])?.[0]} alt="" className="size-10 rounded" /> },
        { key: "name_de", label: "Name", render: (r) => (
          <span className="block min-w-[180px]"><b className="font-semibold">{String(r.name_de ?? "")}</b>{(r.set_name || r.card_number) ? <span className="block text-[12px] text-muted">{[r.set_name, r.card_number ? `#${r.card_number}` : null, r.variant].filter(Boolean).join(" · ")}</span> : null}</span>
        ) },
        { key: "card_language", label: "Lang.", render: (r) => (r.card_language ? langCode(String(r.card_language)) : "—") },
        { key: "sku", label: "SKU", render: (r) => <span className="font-mono text-[12px] text-muted">{String(r.sku ?? "—")}</span> },
        { key: "game", label: "Game" },
        { key: "kind", label: "Type" },
        { key: "price_cents", label: "Price", render: (r) => eur(r.price_cents) },
        { key: "stock", label: "Stock", render: (r) => pill(String(r.stock), Number(r.stock) > 3 ? "ok" : Number(r.stock) > 0 ? "warn" : "muted") },
        { key: "condition", label: "Cond.", render: (r) => (r.condition ? (LEGACY_CONDITIONS.includes(String(r.condition)) ? <span title="Old condition – please change">{pill(`${r.condition} ⚠ attention`, "warn")}</span> : pill(String(r.condition))) : "—") },
        { key: "status", label: "Status", render: (r) => pill(String(r.status), r.status === "active" ? "ok" : r.status === "draft" ? "muted" : "brand") },
      ],
      fields: [
        {
          key: "_lookup", label: "Kartendatenbank", type: "custom", render: (_r, set) => (
            <CardLookup
              onPick={(c) => {
                const set_ = c.set as { name: string; region: string; lang: string } | undefined;
                set({
                  card_id: c.id, name_de: c.name, name_en: c.name, card_number: c.number, rarity: c.rarity, set_name: set_?.name ?? null,
                  game: c.game, kind: "single", images: c.image_large ? [c.image_large] : [],
                  card_language: set_?.region === "as" ? String(set_.lang).toUpperCase() : null, condition: "NM",
                });
              }}
            />
          ),
        },
        { key: "game", label: "Game", type: "select", required: true, options: SHOP_GAMES },
        { key: "kind", label: "Product type", type: "select", required: true, options: kinds },
        { key: "status", label: "Status", type: "select", required: true, options: statusOpts },
        { key: "slug", label: "URL name (slug)", type: "text", help: "Leave empty → made from the name." },
        { key: "sku", label: "SKU", type: "text", help: "Same as in your Excel file – the import matches products by it." },
        { key: "name_de", label: "Name (DE)", type: "text", required: true, wide: true },
        { key: "name_fr", label: "Name (FR)", type: "text" },
        { key: "name_en", label: "Name (EN)", type: "text" },
        { key: "subtitle_de", label: "Short text (DE)", type: "text", help: "e.g. Booster Display (36 Packs)" },
        { key: "subtitle_fr", label: "Short text (FR)", type: "text" },
        { key: "subtitle_en", label: "Short text (EN)", type: "text" },
        { key: "price_cents", label: "Price", type: "money", required: true },
        { key: "compare_at_cents", label: "Old price (for -% badge)", type: "money", help: "Must be higher than the price." },
        { key: "stock", label: "Stock", type: "number", required: true },
        { key: "is_new", label: "Mark as new", type: "checkbox" },
        { key: "release_date", label: "Release date", type: "date" },
        { key: "set_name", label: "Set", type: "text", list: "noc-set-names-form", help: "Pick from the list – the shop's set filter is built from this." },
        { key: "_setpick", label: "", type: "custom", render: (r, set) => <SetHint row={r} set={set} /> },
        { key: "set_code", label: "Set code", type: "text", help: "SSP, M2a, OP-14 …" },
        { key: "brand", label: "Brand", type: "text", help: "Only if known (accessories).", showIf: (r) => (ACCESSORY_KINDS as string[]).includes(String(r.kind)) },
        { key: "product_language", label: "Product language", type: "text", help: "DE, EN, FR, JP …", showIf: (r) => !isSingle(r) },
        { key: "card_number", label: "Card number", type: "text", showIf: isSingle },
        { key: "rarity", label: "Rarity", type: "text", showIf: isSingle },
        { key: "condition", label: "Condition", type: "select", options: [...CONDITIONS.map((c) => ({ value: c, label: c })), ...LEGACY_CONDITIONS.map((c) => ({ value: c, label: `${c} (old – please change)` }))], showIf: (r) => r.kind === "single" },
        { key: "card_language", label: "Card language", type: "text", help: "DE, EN, JP …", showIf: isSingle },
        { key: "variant", label: "Variant", type: "text", help: "Normal, Holo, Reverse Holo …", showIf: isSingle },
        { key: "grader", label: "Grading company", type: "text", help: "PSA, BGS, CGC, PCA, ACE …", showIf: (r) => r.kind === "graded" },
        { key: "grade", label: "Grade", type: "text", showIf: (r) => r.kind === "graded" },
        { key: "grade_label", label: "Grade label", type: "text", help: "Gem Mint, Pristine …", showIf: (r) => r.kind === "graded" },
        { key: "cert_number", label: "Certificate number", type: "text", showIf: (r) => r.kind === "graded" },
        { key: "card_id", label: "Linked card id", type: "number", showIf: isSingle, help: "Set by the Kartendatenbank search or the linking panel below." },
        { key: "_linking", label: "Card database linking", type: "custom", showIf: (r) => r.kind === "single", render: (r, set) => <LinkFormField row={r} set={set} /> },
        { key: "images", label: "Images", type: "images", help: "Single cards linked to a card: mark the Front and Back photo of this copy (camera icon in the shop). The shop thumbnail is the linked card picture unless you choose an own picture." },
        { key: "_private", label: "Internal (only admins see this)", type: "custom", render: (r) => <PrivateBox productId={r.id as string | undefined} /> },
        { key: "description_de", label: "Description (DE)", type: "textarea" },
        { key: "description_fr", label: "Description (FR)", type: "textarea" },
        { key: "description_en", label: "Description (EN)", type: "textarea" },
        { key: "highlights_de", label: "Highlights (DE)", type: "list", help: "One per line – shown in the box next to the description." },
        { key: "highlights_fr", label: "Highlights (FR)", type: "list" },
        { key: "highlights_en", label: "Highlights (EN)", type: "list" },
      ],
    },
    conditions: {
      icon: LuClipboardCheck,
      table: "condition_guide",
      title: "Condition guide",
      pk: "code",
      order: { column: "sort", ascending: true },
      canCreate: false,
      canDelete: false,
      note: "Your own grading scale (MT · NM · EX · GD · LP · PL · PO). Customers only see an entry after you tick “Confirmed”. The starting texts are drafts – please check every word.",
      beforeSave: (r) => ({ ...r, updated_at: new Date().toISOString() }),
      columns: [
        { key: "code", label: "Code" },
        { key: "name_de", label: "Name" },
        { key: "confirmed", label: "Shown to customers", render: (r) => pill(r.confirmed ? "confirmed" : "draft – hidden", r.confirmed ? "ok" : "warn") },
        { key: "images", label: "Photos", render: (r) => pill(`${(r.images as string[] | null)?.length ?? 0} photo(s)`, (r.images as string[] | null)?.length ? "ok" : "warn") },
      ],
      fields: [
        { key: "confirmed", label: "Confirmed – show on the website", type: "checkbox" },
        { key: "name_de", label: "Name (DE)", type: "text", required: true },
        { key: "name_fr", label: "Name (FR)", type: "text" },
        { key: "name_en", label: "Name (EN)", type: "text" },
        { key: "summary_de", label: "What it means (DE)", type: "textarea" },
        { key: "summary_fr", label: "What it means (FR)", type: "textarea" },
        { key: "summary_en", label: "What it means (EN)", type: "textarea" },
        { key: "wear_de", label: "Acceptable wear (DE)", type: "textarea" },
        { key: "wear_fr", label: "Acceptable wear (FR)", type: "textarea" },
        { key: "wear_en", label: "Acceptable wear (EN)", type: "textarea" },
        { key: "defects_de", label: "Defects that lower the grade (DE)", type: "textarea" },
        { key: "defects_fr", label: "Defects that lower the grade (FR)", type: "textarea" },
        { key: "defects_en", label: "Defects that lower the grade (EN)", type: "textarea" },
        { key: "images", label: "Example photos (your own scans/photos of a real card in this condition: 1 = front, 2 = back, 3 = corner close-up – they replace the drawn example on the website)", type: "images" },
      ],
    },
    customers: {
      icon: LuBellRing,
      table: "profiles",
      title: "Customer e-mail settings",
      order: { column: "created_at" },
      searchColumns: ["full_name"],
      canCreate: false,
      canDelete: false,
      note: "Only the restock e-mail setting can be changed here. E-mail addresses are shown in Restock e-mails.",
      columns: [
        { key: "full_name", label: "Name", render: (r) => String(r.full_name ?? "—") },
        { key: "lang", label: "Language", render: (r) => String(r.lang ?? "—") },
        { key: "notify_restock", label: "Restock e-mails", render: (r) => pill(r.notify_restock ? "on" : "off", r.notify_restock ? "ok" : "muted") },
        { key: "created_at", label: "Since", render: (r) => date(r.created_at) },
      ],
      fields: [
        { key: "notify_restock", label: "Send restock e-mails", type: "checkbox" },
        { key: "full_name", label: "Name", type: "readonly" },
      ],
    },
    orders: {
      icon: LuReceipt,
      table: "orders",
      title: "Orders",
      select: "*, order_items(name,qty,unit_cents)",
      order: { column: "created_at" },
      searchColumns: ["email", "number", "status"],
      canCreate: false,
      canDelete: false,
      note: "Orders are created by the checkout. 'Paid' is set automatically by Stripe; set 'Shipped' when the parcel is on its way.",
      columns: [
        { key: "number", label: "#" },
        { key: "created_at", label: "Date", render: (r) => date(r.created_at) },
        { key: "email", label: "Customer" },
        { key: "total_cents", label: "Total", render: (r) => eur(r.total_cents) },
        { key: "status", label: "Status", render: (r) => <span className="inline-flex flex-wrap gap-1">{pill(String(r.status), r.status === "paid" ? "brand" : r.status === "shipped" ? "ok" : r.status === "pending" ? "warn" : "muted")}{r.needs_review ? pill("check: stock", "warn") : null}{r.test_mode ? pill("TEST", "muted") : null}</span> },
      ],
      fields: [
        { key: "status", label: "Status", type: "select", required: true, options: ["pending", "paid", "shipped", "cancelled", "refunded"].map((s) => ({ value: s, label: s })) },
        { key: "tracking_number", label: "Tracking number", type: "text", help: "The customer sees it in their account and on the “Track my order” page." },
        { key: "tracking_carrier", label: "Carrier (only if different from Shop settings)", type: "text" },
        { key: "tracking_url", label: "Tracking link (only if different from Shop settings)", type: "text", help: "Normally empty – the link is built from the Shop settings." },
        { key: "shipped_at", label: "Shipped at", type: "custom", render: (r) => <div className="rounded-[8px] bg-sunken px-3 py-2 text-[13.5px]">{r.shipped_at ? date(r.shipped_at) : "—"}</div> },
        { key: "email", label: "Email", type: "readonly" },
        { key: "_items", label: "Items", type: "custom", render: (r) => <OrderItems row={r} /> },
        { key: "shipping_method", label: "Shipping", type: "readonly" },
        { key: "discount_code", label: "Discount code", type: "readonly" },
        { key: "shipping_address", label: "Shipping address", type: "readonly" },
        { key: "billing_address", label: "Billing address", type: "readonly" },
        { key: "stripe_session_id", label: "Stripe session", type: "readonly" },
        // Paid but not enough stock (shop39): refund or deliver partly, then untick.
        { key: "needs_review", label: "Needs review (paid, but stock was short)", type: "checkbox" },
        { key: "payment_note", label: "Payment note", type: "readonly" },
      ],
    },
    events: {
      icon: LuCalendarDays,
      table: "events",
      title: "Events & conventions",
      order: { column: "starts_at" },
      searchColumns: ["title_de", "slug", "type"],
      defaults: { type: "tournament", published: false },
      beforeSave: (r) => ({ ...r, slug: r.slug ? slugify(String(r.slug)) : slugify(`${r.title_de ?? "event"}-${String(r.starts_at ?? "").slice(0, 10)}`) }),
      columns: [
        { key: "starts_at", label: "Date", render: (r) => date(r.starts_at) },
        { key: "title_de", label: "Title" },
        { key: "type", label: "Type" },
        { key: "capacity", label: "Spots" },
        { key: "published", label: "Visible", render: (r) => pill(r.published ? "yes" : "no", r.published ? "ok" : "muted") },
      ],
      fields: [
        { key: "type", label: "Type", type: "select", required: true, options: ["release", "prerelease", "tournament", "tradenight", "league", "convention", "livestream", "community"].map((v) => ({ value: v, label: v })) },
        { key: "game", label: "Game", type: "select", options: SHOP_GAMES.filter((g) => g.value !== "accessories") },
        { key: "title_de", label: "Title (DE)", type: "text", required: true, wide: true },
        { key: "title_fr", label: "Title (FR)", type: "text" },
        { key: "title_en", label: "Title (EN)", type: "text" },
        { key: "starts_at", label: "Starts", type: "datetime", required: true },
        { key: "ends_at", label: "Ends", type: "datetime" },
        { key: "location_id", label: "Location", type: "select", options: locations, showIf: () => locations.length > 0 },
        { key: "capacity", label: "Spots (empty = unlimited)", type: "number" },
        { key: "published", label: "Visible on the site", type: "checkbox" },
        { key: "slug", label: "URL name (slug)", type: "text", help: "Leave empty → made from title + date." },
        { key: "image_url", label: "Image", type: "image" },
        { key: "description_de", label: "Description (DE)", type: "textarea" },
        { key: "description_fr", label: "Description (FR)", type: "textarea" },
        { key: "description_en", label: "Description (EN)", type: "textarea" },
        { key: "_signups", label: "Sign-ups", type: "custom", render: (r) => <Signups row={r} /> },
      ],
    },
    conventions: {
      icon: LuLandmark,
      table: "conventions",
      title: "Conventions",
      order: { column: "starts_on", ascending: true },
      searchColumns: ["name", "city", "country"],
      defaults: { region: "europe", published: true, tags: ["tcg"] },
      columns: [
        { key: "starts_on", label: "Date" },
        { key: "name", label: "Name" },
        { key: "city", label: "City" },
        { key: "country", label: "Country" },
        { key: "published", label: "Visible", render: (r) => pill(r.published ? "yes" : "no", r.published ? "ok" : "muted") },
      ],
      fields: [
        { key: "name", label: "Name", type: "text", required: true, wide: true },
        { key: "city", label: "City", type: "text", required: true },
        { key: "country", label: "Country", type: "text", required: true },
        { key: "region", label: "Region", type: "select", required: true, options: [{ value: "europe", label: "Europe" }, { value: "world", label: "Rest of world" }] },
        { key: "starts_on", label: "Starts", type: "date", required: true },
        { key: "ends_on", label: "Ends", type: "date" },
        { key: "tags", label: "Tags", type: "tags", help: "Use: tcg, comiccon, gaming, collector" },
        { key: "url", label: "Official website", type: "text" },
        { key: "lat", label: "Latitude", type: "number", help: "Right-click the place on openstreetmap.org → 'Show address' to copy the numbers." },
        { key: "lng", label: "Longitude", type: "number" },
        { key: "published", label: "Visible on the site", type: "checkbox" },
        { key: "image_url", label: "Image", type: "image" },
      ],
    },
    discounts: {
      icon: LuPercent,
      table: "discount_codes",
      title: "Discount codes",
      pk: "code",
      order: { column: "code", ascending: true },
      defaults: { active: true },
      note: "Give either a percentage OR a fixed amount.",
      beforeSave: (r) => ({ ...r, code: String(r.code ?? "").trim().toUpperCase(), percent: r.percent || null, amount_cents: r.amount_cents || null }),
      columns: [
        { key: "code", label: "Code" },
        { key: "percent", label: "%", render: (r) => (r.percent ? `${r.percent} %` : "—") },
        { key: "amount_cents", label: "Amount", render: (r) => (r.amount_cents ? eur(r.amount_cents) : "—") },
        { key: "valid_until", label: "Valid until", render: (r) => date(r.valid_until) },
        { key: "active", label: "Active", render: (r) => pill(r.active ? "yes" : "no", r.active ? "ok" : "muted") },
      ],
      fields: [
        { key: "code", label: "Code", type: "text", required: true },
        { key: "active", label: "Active", type: "checkbox" },
        { key: "percent", label: "Percent off", type: "number" },
        { key: "amount_cents", label: "Amount off", type: "money" },
        { key: "valid_until", label: "Valid until", type: "datetime" },
      ],
    },
    shipping: {
      icon: LuTruck,
      table: "shipping_rates",
      title: "Shipping rates",
      order: { column: "sort", ascending: true },
      defaults: { active: true, countries: ["LU"], sort: 9 },
      note: "A rate with price 0 is only offered when the order reaches the free-shipping amount (see Settings).",
      columns: [
        { key: "name_de", label: "Name" },
        { key: "price_cents", label: "Price", render: (r) => eur(r.price_cents) },
        { key: "days", label: "Days" },
        { key: "countries", label: "Countries", render: (r) => (r.countries as string[]).join(", ") },
        { key: "active", label: "Active", render: (r) => pill(r.active ? "yes" : "no", r.active ? "ok" : "muted") },
      ],
      fields: [
        { key: "code", label: "Code", type: "text", required: true },
        { key: "active", label: "Active", type: "checkbox" },
        { key: "name_de", label: "Name (DE)", type: "text", required: true },
        { key: "name_fr", label: "Name (FR)", type: "text" },
        { key: "name_en", label: "Name (EN)", type: "text" },
        { key: "price_cents", label: "Price", type: "money", required: true },
        { key: "days", label: "Delivery days", type: "text", required: true, help: "e.g. 1–3" },
        { key: "sort", label: "Order", type: "number" },
        { key: "countries", label: "Countries (ISO codes)", type: "tags", wide: true, help: "e.g. LU, DE, FR, BE" },
      ],
    },
    settings: {
      icon: LuSettings,
      table: "shop_settings",
      title: "Shop settings",
      order: { column: "id", ascending: true },
      canCreate: false,
      canDelete: false,
      columns: [
        { key: "free_shipping_from_cents", label: "Free shipping from", render: (r) => eur(r.free_shipping_from_cents) },
        { key: "free_shipping_label", label: "Shown as" },
        { key: "return_days", label: "Return days" },
        { key: "singles_min_cents", label: "Single Cards list from", render: (r) => eur(r.singles_min_cents) },
        { key: "binder_max", label: "Binders / account" },
      ],
      fields: [
        { key: "free_shipping_from_cents", label: "Free shipping from", type: "money", required: true },
        { key: "free_shipping_label", label: "Free shipping countries (label)", type: "text", required: true, help: "Shown in the top bar, e.g. LU/DE" },
        { key: "return_days", label: "Return period (days)", type: "number", required: true },
        { key: "singles_min_cents", label: "Single Cards list: minimum price", type: "money", required: true, help: "Cheaper single cards (bulk) are not shown in the normal Single Cards list. They stay in stock, can be found on the card pages and with the switch \"Show cheaper cards\"." },
        { key: "binder_max", label: "Binders per account", type: "number", required: true, help: "Free accounts. Existing binders are never deleted when you lower this." },
        { key: "binder_max_pages", label: "Pages per binder", type: "number", required: true },
        { key: "tracking_carrier", label: "Parcel carrier", type: "text", help: "Shown next to the tracking number, e.g. the name of your post service." },
        { key: "tracking_url_template", label: "Tracking link", type: "text", help: "The carrier's tracking page with {code} where the tracking number goes, e.g. https://…/track?code={code}. Empty = the number is shown without a link." },
      ],
    },
    pages: {
      icon: LuFileText,
      table: "site_pages",
      title: "Info & legal pages",
      pk: "slug",
      order: { column: "slug", ascending: true },
      canCreate: false,
      canDelete: false,
      note: "Text format: blank line = new paragraph, '## ' = heading, '- ' = list item.",
      columns: [
        { key: "title_de", label: "Page" },
        { key: "slug", label: "Address", render: (r) => <Link to={`/info/${r.slug}`} onClick={(e) => e.stopPropagation()} className="text-link underline">/info/{String(r.slug)}</Link> },
        { key: "body_de", label: "Text", render: (r) => pill(String(r.body_de ?? "").trim() ? "written" : "empty", String(r.body_de ?? "").trim() ? "ok" : "warn") },
      ],
      beforeSave: (r) => ({ ...r, updated_at: new Date().toISOString() }),
      fields: [
        { key: "title_de", label: "Title (DE)", type: "text", required: true },
        { key: "title_fr", label: "Title (FR)", type: "text" },
        { key: "title_en", label: "Title (EN)", type: "text" },
        { key: "body_de", label: "Text (DE)", type: "textarea" },
        { key: "body_fr", label: "Text (FR)", type: "textarea" },
        { key: "body_en", label: "Text (EN)", type: "textarea" },
      ],
    },
    reviews: {
      icon: LuStar,
      table: "reviews",
      title: "Reviews",
      select: "*, products(name_de)",
      order: { column: "created_at" },
      canCreate: false,
      note: "Only buyers can write reviews. They appear on the site after you approve them.",
      columns: [
        { key: "created_at", label: "Date", render: (r) => date(r.created_at) },
        { key: "products", label: "Product", render: (r) => String((r.products as { name_de: string } | null)?.name_de ?? "—") },
        { key: "rating", label: "Stars", render: (r) => "★".repeat(Number(r.rating)) },
        { key: "author_name", label: "Name" },
        { key: "approved", label: "Approved", render: (r) => pill(r.approved ? "yes" : "waiting", r.approved ? "ok" : "warn") },
      ],
      fields: [
        { key: "approved", label: "Approved (visible)", type: "checkbox" },
        { key: "author_name", label: "Name", type: "readonly" },
        { key: "rating", label: "Stars", type: "readonly" },
        { key: "title", label: "Title", type: "readonly" },
        { key: "body", label: "Text", type: "readonly" },
      ],
    },
    messages: {
      icon: LuMail,
      table: "contact_messages",
      title: "Contact messages",
      order: { column: "created_at" },
      canCreate: false,
      columns: [
        { key: "created_at", label: "Date", render: (r) => date(r.created_at) },
        { key: "name", label: "Name" },
        { key: "email", label: "Email" },
        { key: "handled", label: "Done", render: (r) => pill(r.handled ? "done" : "open", r.handled ? "ok" : "warn") },
      ],
      fields: [
        { key: "handled", label: "Handled", type: "checkbox" },
        { key: "name", label: "Name", type: "readonly" },
        { key: "email", label: "Email", type: "readonly" },
        { key: "message", label: "Message", type: "readonly" },
      ],
    },
    tickets: {
      icon: LuLifeBuoy,
      table: "support_tickets",
      title: "Support tickets",
      order: { column: "created_at" },
      canCreate: false,
      canDelete: false,
      columns: [
        { key: "number", label: "Ticket" },
        { key: "created_at", label: "Date", render: (r) => date(r.created_at) },
        { key: "name", label: "Name" },
        { key: "email", label: "Email" },
        { key: "topic", label: "Topic" },
        { key: "status", label: "Status", render: (r) => pill(String(r.status), r.status === "open" ? "warn" : r.status === "answered" ? "ok" : "muted") },
        { key: "email_status", label: "Confirmation mail", render: (r) => pill(r.email_status === "sent" ? "sent" : r.email_status === "failed" ? "failed" : "not sent", r.email_status === "sent" ? "ok" : r.email_status === "failed" ? "warn" : "muted") },
      ],
      fields: [
        { key: "status", label: "Status", type: "select", options: [{ value: "open", label: "Open" }, { value: "answered", label: "Answered" }, { value: "closed", label: "Closed" }] },
        { key: "admin_note", label: "Internal note", type: "textarea", wide: true },
        { key: "number", label: "Ticket", type: "readonly" },
        { key: "name", label: "Name", type: "readonly" },
        { key: "email", label: "Email (answer to this address)", type: "readonly" },
        { key: "topic", label: "Topic", type: "readonly" },
        { key: "order_ref", label: "Order number", type: "readonly" },
        { key: "message", label: "Message", type: "readonly" },
      ],
      beforeSave: (v: Record<string, unknown>) => ({ ...v, updated_at: new Date().toISOString() }),
    },
    newsletter: {
      icon: LuNewspaper,
      table: "newsletter",
      title: "Newsletter sign-ups",
      pk: "email",
      order: { column: "created_at" },
      canCreate: false,
      canDelete: false,
      note: "Emails are collected here. Sending newsletters needs a mail service (not set up).",
      columns: [{ key: "email", label: "Email" }, { key: "lang", label: "Language" }, { key: "created_at", label: "Date", render: (r) => date(r.created_at) }],
      fields: [{ key: "email", label: "Email", type: "readonly" }, { key: "lang", label: "Language", type: "readonly" }],
    },
  };
}

export function Admin() {
  const { user, ready } = useAuth();
  const { query } = useLocation();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [locations, setLocations] = useState<{ value: string; label: string }[]>([]);

  useEffect(() => {
    if (!user || !supabase) return setIsAdmin(false);
    supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle().then(({ data }) => setIsAdmin(!!data?.is_admin));
    supabase.from("locations").select("id,name,city").order("sort").then(({ data }) => setLocations((data ?? []).map((l) => ({ value: l.id, label: `${l.name}, ${l.city}` }))));
  }, [user]);

  const resources = useResources(locations);
  const attention = useAttentionCount();
  const q = query.get("tab") ?? "";
  // Old addresses still work: conventions + events are one page now; store locations were removed (owner, 30 Dec 2026).
  const asked = q === "conventions" ? "events" : q;
  const tab = asked in PAGES || resources[asked] ? asked : "today";
  const page = PAGES[tab as keyof typeof PAGES];

  if (!ready || (user && isAdmin === null)) return <div className="container-x py-10"><div className="h-40 animate-pulse rounded-tile bg-sunken" /></div>;
  if (!user) return <div className="container-x py-12"><StateNotice kind="empty" title="Admin" text="Please sign in first." action={<ButtonLink to="/account">Sign in</ButtonLink>} /></div>;
  if (!isAdmin) {
    return (
      <div className="container-x py-12">
        <StateNotice
          kind="error"
          title="No admin rights"
          text={`This account (${user.email}) is not an admin. In Supabase → Table Editor → profiles, set is_admin = true for this account, then reload.`}
        />
      </div>
    );
  }

  return (
    <div className="container-x grid grid-cols-1 gap-6 py-6 lg:grid-cols-[220px_1fr] [&>*]:min-w-0">
      <nav aria-label="Admin" className="min-w-0 self-start rounded-tile border border-line bg-surface p-2 shadow-tile lg:sticky lg:top-[130px]">
        <p className="flex items-center gap-2 px-3 py-2 text-[12px] font-bold uppercase tracking-wide text-faint"><LuShieldAlert className="size-4" /> Admin</p>
        <AdminNav tab={tab} attention={attention} items={{ ...Object.fromEntries(Object.entries(PAGES).map(([k, v]) => [k, { icon: v.icon, title: v.title }])), ...Object.fromEntries(Object.entries(resources).map(([k, v]) => [k, { icon: v.icon, title: v.title }])) }} />
      </nav>
      <div className="min-w-0"><MfaGate>{page ? page.el() : tab === "events" ? <EventsBoth events={resources.events} conventions={resources.conventions} /> : <AdminTable key={tab} res={resources[tab]} />}</MfaGate></div>
    </div>
  );
}

/** Sidebar in groups – the open group is the one of the current page; the others fold away (remembered per browser). */
const NAV_GROUPS: { id: string; title: string; keys: string[] }[] = [
  { id: "start", title: "", keys: ["today"] },
  { id: "orders", title: "Orders", keys: ["packing", "orders"] },
  { id: "trade", title: "Sell & Trade", keys: ["trades", "tradesettings"] },
  { id: "labels", title: "Labels & QR", keys: ["qrcodes"] },
  { id: "products", title: "Products & stock", keys: ["products", "import", "inventory", "setstock", "bulkphotos", "featured", "discounts"] },
  { id: "cards", title: "Fix cards", keys: ["fixer", "attention", "linking", "images", "setimages", "pictures", "pokewallet"] },
  { id: "customers", title: "Customers", keys: ["customers", "tickets", "messages", "reviews", "wishdemand", "restock", "newsletter"] },
  { id: "events", title: "Events", keys: ["events"] },
  { id: "settings", title: "Settings", keys: ["settings", "shipping", "pages", "conditions", "launch", "security", "cleanup"] },
];
type NavItem = { icon: typeof LuUsers; title: string };
function AdminNav({ tab, attention, items }: { tab: string; attention: number; items: Record<string, NavItem> }) {
  // Always open, short groups (owner, 30 Dec 2026: the folding menu felt heavy). "More" only for pages not listed.
  const known = new Set(NAV_GROUPS.flatMap((g) => g.keys));
  const groups = [...NAV_GROUPS.map((g) => ({ ...g, keys: g.keys.filter((k) => items[k]) })), { id: "other", title: "More", keys: Object.keys(items).filter((k) => !known.has(k) && k !== "conventions") }].filter((g) => g.keys.length);
  const current = groups.find((g) => g.keys.includes(tab))?.id;
  const Item = ({ k }: { k: string }) => {
    const r = items[k]; const Icon = r.icon;
    const badge = (k === "fixer" || k === "attention") && attention > 0;
    return (
      <li className="shrink-0">
        <button onClick={() => navigate(`/admin?tab=${k}`)} aria-current={tab === k ? "page" : undefined} className={cn("flex w-full items-center gap-2.5 rounded-[8px] px-3 py-1.5 text-left text-[13.5px] font-semibold transition-colors", tab === k ? "bg-brand text-on-brand" : "text-muted hover:bg-sunken hover:text-ink")}>
          <Icon aria-hidden="true" className="size-[16px] shrink-0" /> <span className="truncate">{r.title}</span>
          {badge && <span className={cn("ml-auto rounded-full px-1.5 text-[11px] font-bold", tab === k ? "bg-white/25 text-white" : "bg-sale text-white")}>{attention}</span>}
        </button>
      </li>
    );
  };
  return (
    <>
      {/* Phones/tablets: one scrollable row, current group first */}
      <ul className="no-scrollbar flex gap-1 overflow-x-auto lg:hidden">
        {[...groups].sort((a, b) => (a.id === current ? -1 : b.id === current ? 1 : 0)).flatMap((g) => g.keys).map((k) => <Item key={k} k={k} />)}
      </ul>
      <div className="hidden space-y-3 lg:block">
        {groups.map((g) => (
          <section key={g.id}>
            {g.title && <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-faint">{g.title}</p>}
            <ul className="space-y-0.5">{g.keys.map((k) => <Item key={k} k={k} />)}</ul>
          </section>
        ))}
      </div>
    </>
  );
}

/** Events and conventions on one page (owner, 30 Dec 2026) – two lists, one switch. */
function EventsBoth({ events, conventions }: { events: Resource; conventions: Resource }) {
  const [which, setWhich] = useState<"events" | "conventions">("events");
  return (
    <div className="space-y-3">
      <div className="inline-flex rounded-[10px] border border-line bg-surface p-1 shadow-tile" role="tablist" aria-label="Events">
        {([["events", "Our events"], ["conventions", "Conventions"]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={which === k} onClick={() => setWhich(k)} className={cn("rounded-[8px] px-4 py-1.5 text-[14px] font-semibold", which === k ? "bg-brand text-on-brand" : "text-muted hover:text-ink")}>{label}</button>
        ))}
      </div>
      <AdminTable key={which} res={which === "events" ? events : conventions} />
    </div>
  );
}
