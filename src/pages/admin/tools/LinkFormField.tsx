import type { LinkProduct } from "../../../data/cardLink";
import { LinkPanel, useLinkContext } from "./LinkPanel";

/**
 * Product form (singles): checks the card database link live while you type – new products too.
 * Links and corrections go into the form and are saved with the product (price and stock stay as typed).
 */
export function LinkFormField({ row, set }: { row: Record<string, unknown>; set: (patch: Record<string, unknown>) => void }) {
  const ctx = useLinkContext();
  const p: LinkProduct = {
    id: String(row.id ?? "new"), game: String(row.game ?? ""), kind: String(row.kind ?? ""), name_de: String(row.name_de ?? ""), name_en: (row.name_en as string) || null,
    set_name: (row.set_name as string) || null, set_code: (row.set_code as string) || null, card_number: (row.card_number as string) || null,
    card_language: (row.card_language as string) || null, rarity: (row.rarity as string) || null, variant: (row.variant as string) || null,
    stock: Number(row.stock ?? 0), price_cents: Number(row.price_cents ?? 0), images: (row.images as string[]) ?? [], card_id: row.card_id == null || row.card_id === "" ? null : Number(row.card_id),
    status: String(row.status ?? ""),
  };
  if (!p.game) return <p className="text-[13px] text-muted">Choose the game first.</p>;
  return <LinkPanel product={p} ctx={ctx} mode="form" onFormSet={(patch) => set(patch as Record<string, unknown>)} />;
}
