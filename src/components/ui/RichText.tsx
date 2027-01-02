import type { ReactNode } from "react";
import { LuTriangleAlert } from "react-icons/lu";
import { parseRich, type Inline } from "../../lib/richText";
import { cn } from "../../lib/cn";

/** Admin-written text shown safely (src/lib/richText.ts). Never uses innerHTML. */
function inl(nodes: Inline[], key = ""): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    if (n.t === "text") return n.v;
    if (n.t === "b") return <strong key={k} className="font-bold text-ink">{inl(n.c, k)}</strong>;
    if (n.t === "i") return <em key={k}>{inl(n.c, k)}</em>;
    const external = n.href.startsWith("https:");
    return (
      <a key={k} href={n.href} className="font-semibold text-link underline-offset-2 hover:underline" {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}>
        {inl(n.c, k)}
      </a>
    );
  });
}

export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = parseRich(text);
  if (!blocks.length) return null;
  return (
    <div className={cn("space-y-3 text-[15px] leading-relaxed text-muted", className)}>
      {blocks.map((b, i) => {
        if (b.t === "h") {
          const cls = b.level === 2 ? "text-[20px]" : b.level === 3 ? "text-[17px]" : "text-[15px]";
          const H = `h${b.level}` as "h2" | "h3" | "h4";
          return <H key={i} className={cn("pt-1 font-extrabold tracking-tight text-ink", cls)}>{inl(b.c)}</H>;
        }
        if (b.t === "p") return <p key={i}>{inl(b.c)}</p>;
        if (b.t === "ul") return <ul key={i} className="list-disc space-y-1 pl-5 marker:text-faint">{b.items.map((it, j) => <li key={j}>{inl(it)}</li>)}</ul>;
        if (b.t === "ol") return <ol key={i} start={b.start} className="list-decimal space-y-1.5 pl-5 marker:font-bold marker:text-ink">{b.items.map((it, j) => <li key={j} className="pl-1">{inl(it)}</li>)}</ol>;
        if (b.t === "note") return (
          <p key={i} className="flex gap-2.5 rounded-[12px] border border-low/30 bg-low/8 px-3.5 py-3 text-[14px] text-ink">
            <LuTriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-low" /><span>{inl(b.c)}</span>
          </p>
        );
        return <img key={i} src={b.src} alt={b.alt} loading="lazy" referrerPolicy="no-referrer" className="max-h-[420px] w-auto max-w-full rounded-[12px] border border-line" />;
      })}
    </div>
  );
}
