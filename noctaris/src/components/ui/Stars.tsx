import { LuStar } from "react-icons/lu";

/** Real ratings only – callers must hide this when count is 0. */
export function Stars({ value, count, label }: { value: number; count?: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5" aria-label={label}>
      <span className="relative inline-flex" aria-hidden="true">
        <span className="flex text-line">
          {Array.from({ length: 5 }, (_, i) => <LuStar key={i} className="size-[13px] fill-current" />)}
        </span>
        <span className="absolute inset-0 flex overflow-hidden text-[#f5a524]" style={{ width: `${(value / 5) * 100}%` }}>
          {Array.from({ length: 5 }, (_, i) => <LuStar key={i} className="size-[13px] shrink-0 fill-current" />)}
        </span>
      </span>
      {count !== undefined && <span className="text-[12px] text-faint">({count})</span>}
    </span>
  );
}
