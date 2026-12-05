import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";

export type Finish = "normal" | "holo" | "reverse" | "pokeball" | "masterball" | "foil" | "etched";

/**
 * Finish of one printing, from the inventory "Variant" (Normal, Holo, Reverse Holo, Pokéball Holo …).
 * Returns null for anything that is not a finish (e.g. "Full Art") – it is then shown as plain text only.
 */
export function finishOf(variant: string | null | undefined): Finish | null {
  if (!variant) return null;
  const v = variant.toLowerCase();
  if (/pok[eé] ?ball/.test(v)) return "pokeball";
  if (/master ?ball/.test(v)) return "masterball";
  if (/reverse/.test(v)) return "reverse";
  if (/^(normal|non[- ]?holo|classic|regular)$/.test(v.trim())) return "normal";
  if (/\bholo\b/.test(v)) return "holo";
  if (/etched/.test(v)) return "etched";
  if (/\bfoil\b/.test(v) && !/non/.test(v)) return "foil";
  if (/non ?foil/.test(v)) return "normal";
  return null;
}

/** Printings a card exists in, from the card database (TCGdex variants / Scryfall finishes). */
export function printingsOf(details: Record<string, unknown> | null | undefined): Finish[] {
  const out: Finish[] = [];
  const v = details?.variants as Record<string, boolean> | null | undefined;
  if (v) {
    if (v.normal) out.push("normal");
    if (v.reverse) out.push("reverse");
    if (v.holo) out.push("holo");
  }
  const f = details?.finishes as string[] | null | undefined;
  if (Array.isArray(f)) {
    if (f.includes("nonfoil")) out.push("normal");
    if (f.includes("foil")) out.push("foil");
    if (f.includes("etched")) out.push("etched");
  }
  return out;
}

const SWATCH: Record<Finish, string> = {
  normal: "bg-[#cfcbe0]", holo: "swatch-holo", reverse: "swatch-reverse", pokeball: "swatch-pokeball",
  masterball: "swatch-masterball", foil: "swatch-foil", etched: "swatch-foil",
};

/** Small label with a colour swatch – the text keeps it readable without the effect. */
export function FinishBadge({ finish, label, className }: { finish: Finish | null; label?: string | null; className?: string }) {
  const { t } = useI18n();
  const text = finish ? t(`finish.${finish}`) : label;
  if (!text) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-[5px] bg-sunken px-1.5 py-0.5 text-[10.5px] font-bold text-muted", className)}>
      {finish && <span className={cn("size-2.5 rounded-full ring-1 ring-black/10", SWATCH[finish])} aria-hidden="true" />}
      {text}
    </span>
  );
}

/** Sheen over a card image – only for verified non-normal finishes. */
export function FinishSheen({ finish }: { finish: Finish | null }) {
  if (!finish || finish === "normal") return null;
  const cls = finish === "etched" ? "finish-foil" : `finish-${finish}`;
  return <span className={cn("finish-sheen", cls)} aria-hidden="true" />;
}
