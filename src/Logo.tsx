/** Vector redraw of the Arcvis brand mark (mauve, gold, and clay palette) with no white background. */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 60 480 350" width={size} height={(size * 350) / 480} className={className} aria-label="ARC-TRACK logo" role="img">
      <g strokeWidth="12" strokeLinejoin="miter" style={{ stroke: "var(--logo-outline)" }}>
        <path d="M70 226 L216 322" strokeWidth="9" style={{ stroke: "var(--logo-line)" }} />
        <path d="M24 186 L216 106 L216 160 L12 250 Z" fill="#827985" />
        <path d="M264 290 L456 184 L456 230 L264 340 Z" fill="#e0aa62" />
        <path d="M216 104 L266 86 L266 350 L216 384 Z" fill="#b87153" />
      </g>
    </svg>
  );
}
