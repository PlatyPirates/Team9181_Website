/**
 * Santa hat that sits tilted on the mascot's head in the portal logo (absolute,
 * so the header keeps its height). Offsets are from the logo's top-left corner:
 * 36px logo → left 3px, top -11px; 32px phone logo → left 2.5px, top -10px.
 */
export default function SantaHat({ compact = false }: { compact?: boolean }) {
  return (
    <svg
      viewBox="0 0 48 40"
      aria-hidden="true"
      className={`pointer-events-none absolute -rotate-[15deg] drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)] ${
        compact ? "left-[2.5px] top-[-10px] w-7" : "left-[4.5px] top-[-13px] w-8"
      }`}
    >
      {/* cap */}
      <path d="M6 30C8 16 18 5 30 6c8 .6 12 6 13 14-3-4-7-6-10-5 2 4 2 9 1 15z" fill="#dc2626" />
      <path d="M30 6c8 .6 12 6 13 14-3-4-7-6-10-5-1-4-2-6-3-9z" fill="#b91c1c" />
      {/* trim */}
      <rect x="3" y="27" width="34" height="9" rx="4.5" fill="#f8fafc" />
      <path d="M6 33h28" stroke="#e2e8f0" strokeWidth="1.5" strokeLinecap="round" />
      {/* pom-pom */}
      <circle cx="42" cy="21" r="4.6" fill="#f8fafc" />
      <circle cx="43.2" cy="22.2" r="2" fill="#e2e8f0" />
    </svg>
  );
}
