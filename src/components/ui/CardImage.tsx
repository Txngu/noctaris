import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { LogoMark } from "../layout/Logo";

/**
 * Image with a loading shimmer and a branded fallback if the source fails,
 * so a dead image link never shows a broken icon.
 */
export function CardImage({
  src,
  alt,
  className,
  imgClassName,
  fit = "contain",
  eager,
  label,
  hiSrc,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  fit?: "contain" | "cover";
  eager?: boolean;
  /** Shown on the placeholder when there is no image (e.g. "Pikachu · #025"). */
  label?: string;
  /**
   * Sharper picture for detail views. The small picture shows at once; the large one loads in the background
   * and replaces it when complete (same size box → no jump). If it fails, the small one simply stays.
   */
  hiSrc?: string | null;
}) {
  const [state, setState] = useState<"loading" | "ok" | "error">(src || hiSrc ? "loading" : "error");
  const base = src || hiSrc || null;
  const [shown, setShown] = useState<string | null>(base);
  useEffect(() => {
    setShown(base);
    setState(base ? "loading" : "error");
    if (!hiSrc || hiSrc === base) return;
    let alive = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => { if (alive) { setShown(hiSrc); setState("ok"); } };
    img.src = hiSrc;
    return () => { alive = false; img.onload = null; };
  }, [base, hiSrc]);

  // A picture that is already in the browser cache can finish loading before React has attached onLoad –
  // then onLoad never fires and the picture stayed invisible (it only appeared after leaving and coming back).
  // So check the finished state right after each render, too.
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const img = ref.current;
    if (img && img.complete && state === "loading") setState(img.naturalWidth > 0 ? "ok" : "error");
  });

  return (
    <span className={cn("relative block overflow-hidden", className)}>
      {state === "loading" && <span className="absolute inset-0 animate-pulse bg-sunken" />}
      {state === "error" ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-sunken p-[8%] text-center" role="img" aria-label={alt}>
          {label && <span className="absolute inset-[5%] rounded-[4%/3%] border border-line" />}
          <LogoMark className="size-1/3 max-h-16 max-w-16 text-ink opacity-25" />
          {label && <span className="line-clamp-3 text-[11px] font-semibold leading-snug text-muted">{label}</span>}
        </span>
      ) : (
        <img
          ref={ref}
          key={shown!}
          draggable={false}
          src={shown!}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onLoad={() => setState("ok")}
          onError={() => setState("error")}
          className={cn(
            "size-full transition-opacity duration-300",
            fit === "contain" ? "object-contain" : "object-cover",
            state === "ok" ? "opacity-100" : "opacity-0",
            imgClassName,
          )}
        />
      )}
    </span>
  );
}
