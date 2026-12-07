import { useState } from "react";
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
}: {
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  fit?: "contain" | "cover";
  eager?: boolean;
  /** Shown on the placeholder when there is no image (e.g. "Pikachu · #025"). */
  label?: string;
}) {
  const [state, setState] = useState<"loading" | "ok" | "error">(src ? "loading" : "error");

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
          draggable={false}
          src={src!}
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
