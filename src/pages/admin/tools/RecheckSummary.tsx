import { useState } from "react";
import { LuLoaderCircle } from "react-icons/lu";
import { navigate } from "../../../lib/router";
import { displayCardName } from "../../../lib/displayName";
import { RECHECK_LABEL, type RecheckAction, type RecheckReport } from "../../../data/recheck";

type Props = { r: RecheckReport | { error: string } | { progress: [number, number] } };

/** Result of a card recheck (after an Excel import or from Needs attention). Each line opens the product. */
export function RecheckSummary({ r }: Props) {
  const [open, setOpen] = useState<RecheckAction | null>(null);
  if ("progress" in r)
    return <p className="mt-2 flex items-center gap-2 text-[13px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Rechecking card links … {r.progress[1] ? `${r.progress[0]}/${r.progress[1]}` : ""}</p>;
  if ("error" in r) return <p className="mt-2 text-[13px] text-sale">Card recheck failed: {r.error}</p>;
  const parts: [RecheckAction, number][] = [["linked", r.linked], ["relinked", r.relinked], ["unlinked", r.unlinked], ["reference", r.reference], ["attention", r.attention], ["failed", r.failed]];
  const list = open ? r.items.filter((i) => i.action === open) : [];
  return (
    <div className="mt-2 text-[13px]">
      <p>
        <b>Card recheck:</b> {r.checked} checked · {r.ok} correct
        {parts.map(([k, n]) => n > 0 && (
          <span key={k}> · <button onClick={() => setOpen(open === k ? null : k)} className="font-semibold text-link underline-offset-2 hover:underline">{n} {RECHECK_LABEL[k].toLowerCase()}</button></span>
        ))}
        .{!r.saved && <span className="text-muted"> (Run shop20.sql to keep these results in Needs attention.)</span>}
      </p>
      {r.unlinked > 0 && <p className="text-muted">Products without a sure card now show “no picture” instead of another card's picture – they are listed in Needs attention.</p>}
      {list.length > 0 && (
        <ul className="mt-2 max-h-72 divide-y divide-line overflow-auto rounded-[8px] border border-line bg-surface">
          {list.map((i) => (
            <li key={i.id} className="px-3 py-2">
              <button onClick={() => navigate(`/admin?tab=linking&product=${i.id}`)} className="font-semibold text-link hover:underline">{displayCardName(i.name)}</button>
              <span className="block text-[12px] text-muted">{i.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
