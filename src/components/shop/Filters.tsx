import { useState, type ReactNode } from "react";
import { LuChevronUp, LuSearch } from "react-icons/lu";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { matchesSearch } from "../../shared/searchText.mjs";

/** Collapsible filter group with a title (reference: "Preis", "Set", "Produkttyp" …). */
export function FilterGroup({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-t border-line py-4 first:border-0 first:pt-0">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between text-[14.5px] font-bold">
        {title}
        <LuChevronUp className={cn("size-4 text-muted transition-transform", !open && "rotate-180")} />
      </button>
      {open && <div className="mt-3">{children}</div>}
    </section>
  );
}

/** Checkbox list with counts, optional search and "show more". Counts are real. */
export function CheckList({
  options,
  selected,
  onToggle,
  searchPlaceholder,
  initial = 6,
}: {
  options: { value: string; label: string; count: number; icon?: ReactNode }[];
  selected: string[];
  onToggle: (v: string) => void;
  searchPlaceholder?: string;
  initial?: number;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const list = options.filter((o) => matchesSearch(o.label, q));
  const shown = all ? list : list.slice(0, initial);
  return (
    <div>
      {searchPlaceholder && options.length > initial && (
        <label className="relative mb-2.5 block">
          <span className="sr-only">{searchPlaceholder}</span>
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-10 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[13.5px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10"
          />
        </label>
      )}
      <ul className="space-y-1">
        {shown.map((o) => {
          const on = selected.includes(o.value);
          return (
            <li key={o.value}>
              <label className={cn("flex cursor-pointer items-start gap-2.5 rounded-md py-1 text-[13.5px] hover:text-link", o.count === 0 && !on && "opacity-45")}>
                <input type="checkbox" checked={on} onChange={() => onToggle(o.value)} className="mt-0.5 size-4 shrink-0 rounded accent-brand" />
                <span className="flex flex-1 items-center gap-1.5 leading-snug">{o.icon}{o.label}</span>
                <span className="text-[12px] text-faint">({o.count})</span>
              </label>
            </li>
          );
        })}
      </ul>
      {list.length > initial && (
        <button onClick={() => setAll((a) => !a)} className="mt-2 text-[13px] font-semibold text-link hover:underline">
          {all ? t("list.showLess") : t("list.showMore")}
        </button>
      )}
    </div>
  );
}

/** Two-handle price slider + number fields, in euros. */
export function PriceRange({ min, max, value, onChange }: { min: number; max: number; value: [number, number]; onChange: (v: [number, number]) => void }) {
  const { t } = useI18n();
  const span = Math.max(1, max - min);
  const left = ((value[0] - min) / span) * 100;
  const right = ((value[1] - min) / span) * 100;
  const thumb =
    "pointer-events-none absolute inset-x-0 top-0 h-5 w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-[18px] [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-brand [&::-webkit-slider-thumb]:shadow [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-[14px] [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-brand";
  const num = "h-10 w-full rounded-[8px] border border-line bg-surface px-3 text-[13.5px] outline-none focus:border-brand/60";
  return (
    <div>
      <div className="relative h-5">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line" />
        <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-brand" style={{ left: `${left}%`, right: `${100 - right}%` }} />
        <input type="range" min={min} max={max} value={value[0]} aria-label={`${t("list.price")} min`} onChange={(e) => onChange([Math.min(Number(e.target.value), value[1]), value[1]])} className={thumb} />
        <input type="range" min={min} max={max} value={value[1]} aria-label={`${t("list.price")} max`} onChange={(e) => onChange([value[0], Math.max(Number(e.target.value), value[0])])} className={thumb} />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <label className="relative flex-1">
          <span className="sr-only">min</span>
          <input type="number" min={min} max={value[1]} value={value[0]} onChange={(e) => onChange([Math.max(min, Math.min(Number(e.target.value) || 0, value[1])), value[1]])} className={num} />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-faint">€</span>
        </label>
        <span className="text-faint">–</span>
        <label className="relative flex-1">
          <span className="sr-only">max</span>
          <input type="number" min={value[0]} max={max} value={value[1]} onChange={(e) => onChange([value[0], Math.min(max, Math.max(Number(e.target.value) || 0, value[0]))])} className={num} />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-faint">€</span>
        </label>
      </div>
    </div>
  );
}

/** Numbered pagination with ellipsis (reference: ‹ 1 2 3 4 5 … ›). */
export function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  const { t } = useI18n();
  if (pages <= 1) return null;
  const nums: (number | "…")[] = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1 || (page <= 3 && i <= 5) || (page >= pages - 2 && i >= pages - 4)) nums.push(i);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  const btn = "grid size-9 place-items-center rounded-[8px] text-[13.5px] font-semibold transition";
  return (
    <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-1.5">
      <button disabled={page === 1} onClick={() => onChange(page - 1)} aria-label={t("list.prev")} className={cn(btn, "border border-line bg-surface hover:border-brand/40 disabled:opacity-40")}>‹</button>
      {nums.map((n, i) =>
        n === "…" ? (
          <span key={`e${i}`} className="px-1 text-faint">…</span>
        ) : (
          <button key={n} onClick={() => onChange(n)} aria-current={n === page ? "page" : undefined} aria-label={t("list.page", { n })} className={cn(btn, n === page ? "bg-brand text-white" : "text-ink hover:bg-sunken")}>
            {n}
          </button>
        ),
      )}
      <button disabled={page === pages} onClick={() => onChange(page + 1)} aria-label={t("list.next")} className={cn(btn, "border border-line bg-surface hover:border-brand/40 disabled:opacity-40")}>›</button>
    </nav>
  );
}
