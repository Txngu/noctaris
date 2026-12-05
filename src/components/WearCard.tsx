/**
 * Drawn example card (our own illustration, not a photo) showing typical wear for one condition step.
 * MT perfect · NM one tiny speck · EX specks on corners · GD white edges + light scratches
 * LP stronger whitening, scratches, dent · PL + many scratches, bent corner, light stain · PO crease, stains, heavy wear.
 */
export type WearLevel = "MT" | "NM" | "EX" | "GD" | "LP" | "PL" | "PO";

const ORDER: WearLevel[] = ["MT", "NM", "EX", "GD", "LP", "PL", "PO"];

export function WearCard({ level, className, zoom }: { level: WearLevel; className?: string; zoom?: "corner" | null }) {
  const lv = ORDER.indexOf(level); // 0 … 6
  // Wear steps of the drawing: MT 0, NM 0.5 (one tiny speck), EX 1, GD 2, LP 3, PL 3.5, PO 4.
  const n = [0, 0.5, 1, 2, 3, 3.5, 4][lv];
  const id = `w${level}${zoom ?? ""}`;
  const W = 252, H = 352;
  const view = zoom === "corner" ? "150 0 102 102" : `0 0 ${W} ${H}`;
  return (
    <svg viewBox={view} className={className} role="img" aria-label={level} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={`${id}art`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="0.55" stopColor="#6d3bf5" />
          <stop offset="1" stopColor="#1e1b4b" />
        </linearGradient>
        <linearGradient id={`${id}frame`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fde68a" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
        <clipPath id={`${id}clip`}><rect x="2" y="2" width={W - 4} height={H - 4} rx="13" /></clipPath>
        <filter id={`${id}blur`}><feGaussianBlur stdDeviation="2.2" /></filter>
      </defs>
      <g clipPath={`url(#${id}clip)`}>
        {/* card */}
        <rect x="0" y="0" width={W} height={H} fill={`url(#${id}frame)`} />
        <rect x="14" y="14" width={W - 28} height={H - 28} rx="6" fill="#fffbeb" />
        <rect x="24" y="24" width={W - 48} height="18" rx="3" fill="#fef3c7" />
        <rect x="30" y="29" width="90" height="8" rx="2" fill="#78350f" opacity=".7" />
        <rect x="24" y="48" width={W - 48} height="132" rx="3" fill={`url(#${id}art)`} />
        <circle cx="160" cy="105" r="34" fill="#fff" opacity=".18" />
        <path d="M70 160 l30 -50 l22 30 l16 -20 l30 40 z" fill="#fff" opacity=".22" />
        {[196, 214, 250, 268].map((y) => <rect key={y} x="30" y={y} width={y % 2 ? 150 : 180} height="7" rx="2" fill="#92400e" opacity=".35" />)}
        <rect x="24" y="300" width={W - 48} height="20" rx="3" fill="#fef3c7" />

        {/* EX+: tiny white specks on corners */}
        {n === 0.5 && <circle cx={W - 6} cy={6} r={3.5} fill="#fff" stroke="#a8a29e" strokeWidth="0.6" opacity=".9" />}
        {n >= 1 && [[6, 6], [W - 6, 6], [6, H - 6], [W - 6, H - 6]].slice(0, n === 1 ? 2 : 4).map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={n === 1 ? 6 : 7 + n * 2} fill="#fff" stroke="#a8a29e" strokeWidth="0.8" opacity=".95" />
        ))}
        {/* GD+: whitening along the edges */}
        {n >= 2 && (
          <g stroke="#fff" strokeLinecap="round" opacity={n >= 3 ? 0.95 : 0.85} style={{ filter: "drop-shadow(0 0 0.6px #78716c)" }}>
            <path d={`M30 3 H${n >= 3 ? 150 : 90}`} strokeWidth={n >= 3 ? 5 : 3} strokeDasharray={n >= 3 ? "14 6" : "6 10"} />
            <path d={`M3 60 V${n >= 3 ? 230 : 140}`} strokeWidth={n >= 3 ? 5 : 3} strokeDasharray={n >= 3 ? "16 5" : "5 12"} />
            <path d={`M${W - 3} 200 V${n >= 3 ? 340 : 280}`} strokeWidth={n >= 3 ? 5 : 3} strokeDasharray="8 8" />
            {n >= 3 && <path d={`M60 ${H - 3} H220`} strokeWidth="5" strokeDasharray="12 6" />}
          </g>
        )}
        {/* GD+: scratches on the surface */}
        {n >= 2 && (
          <g stroke="#fff" strokeLinecap="round" opacity=".85" strokeWidth={n >= 3 ? 2 : 1.4} style={{ filter: "drop-shadow(0 0 0.6px #44403c)" }}>
            <path d="M60 70 L150 130" />
            {n >= 3 && <path d="M120 60 L210 95" />}
            {n >= 3 && <path d="M40 220 L130 250" stroke="#d6d3d1" />}
            {n >= 4 && <path d="M90 150 L220 170" />}
          </g>
        )}
        {/* LP+: small dent */}
        {n >= 3 && <ellipse cx="190" cy="240" rx="10" ry="6" fill="#000" opacity=".12" filter={`url(#${id}blur)`} />}
        {/* PL: many scratches, a small bent corner, a light stain */}
        {n === 3.5 && (
          <>
            <g stroke="#fff" strokeLinecap="round" opacity=".85" strokeWidth="1.8" style={{ filter: "drop-shadow(0 0 0.6px #44403c)" }}>
              <path d="M90 150 L220 170" /><path d="M30 90 L110 60" /><path d="M150 270 L225 300" />
            </g>
            <circle cx="70" cy="290" r="18" fill="#a16207" opacity=".15" filter={`url(#${id}blur)`} />
            <path d={`M${W - 22} 0 L${W} 0 L${W} 22 Z`} fill="#e7e5e4" />
            <path d={`M${W - 22} 0 L${W} 22`} stroke="#78716c" strokeWidth="1.2" />
          </>
        )}
        {/* PO: crease, stain, bent corner */}
        {n >= 4 && (
          <>
            <path d={`M0 120 L${W} 210`} stroke="#57534e" strokeWidth="2.5" opacity=".55" />
            <path d={`M0 123 L${W} 213`} stroke="#fff" strokeWidth="1.5" opacity=".8" />
            <circle cx="80" cy="280" r="26" fill="#a16207" opacity=".25" filter={`url(#${id}blur)`} />
            <path d={`M${W - 34} 0 L${W} 0 L${W} 34 Z`} fill="#e7e5e4" />
            <path d={`M${W - 34} 0 L${W} 34`} stroke="#78716c" strokeWidth="1.5" />
          </>
        )}
      </g>
      <rect x="2" y="2" width={W - 4} height={H - 4} rx="13" fill="none" stroke="#00000022" />
    </svg>
  );
}
