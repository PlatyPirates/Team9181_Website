/** Santa hat that sits tilted on the top-left corner of the portal logo (absolute, so the header keeps its height). */
export default function SantaHat({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 40"
      aria-hidden="true"
      className={`pointer-events-none absolute -left-2.5 -top-3.5 w-7 -rotate-[15deg] drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)] sm:w-8 ${className}`}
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
