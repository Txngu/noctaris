import { cva, type VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import { LuArrowRight } from "react-icons/lu";
import { Link } from "../../lib/router";
import { cn } from "../../lib/cn";

export const button = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold transition-[background,color,box-shadow,transform] active:translate-y-px disabled:pointer-events-none disabled:opacity-60",
  {
    variants: {
      variant: {
        primary: "bg-brand text-on-brand shadow-brand hover:bg-brand-hover active:bg-brand-press",
        // Orange = main purchase actions only (Add to cart, Checkout, Pay).
        accent: "bg-accent text-on-accent font-bold shadow-accent hover:bg-accent-hover active:bg-accent-hover",
        light: "bg-white text-night shadow-tile ring-1 ring-black/5 hover:bg-tint",
        outline: "border border-line bg-surface text-ink hover:border-brand/40 hover:text-link",
        ghost: "text-ink hover:bg-sunken",
      },
      size: {
        sm: "h-9 rounded-[8px] px-3.5 text-[13.5px]",
        md: "h-11 rounded-[8px] px-5 text-[14.5px]",
        lg: "h-[52px] rounded-[10px] px-6 text-[15.5px]",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type Props = VariantProps<typeof button> & { to: string; children: ReactNode; className?: string; arrow?: boolean };

/** Link styled as a button (most CTAs on the site navigate). */
export function ButtonLink({ to, children, className, variant, size, arrow = true }: Props) {
  return (
    <Link to={to} className={cn(button({ variant, size }), "group", className)}>
      {children}
      {arrow && <LuArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />}
    </Link>
  );
}
