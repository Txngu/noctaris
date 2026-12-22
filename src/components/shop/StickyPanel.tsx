// Filter column that scrolls WITH the page – no second scroll box inside it (owner, 22 Dec 2026: "sometimes the
// filter moves but the website stays and the other way around").
//  • Panel shorter than the screen: sticks under the header (top 130 px) as before.
//  • Panel taller than the screen: scrolls with the page and stops once its bottom is visible
//    (sticky with a negative top), so the last filters can always be reached with the normal page scroll.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";

const HEADER = 130; // sticky header height incl. gap
const GAP = 20;

export function StickyPanel({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [top, setTop] = useState(HEADER);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const h = el.offsetHeight;
      const room = window.innerHeight - HEADER - GAP;
      setTop(h <= room ? HEADER : window.innerHeight - h - GAP);
    };
    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener("resize", update);
    return () => { ro?.disconnect(); window.removeEventListener("resize", update); };
  }, []);
  return (
    <aside ref={ref} style={{ top }} className={cn("self-start rounded-tile border border-line bg-surface p-5 shadow-tile lg:sticky", className)}>
      {children}
    </aside>
  );
}
