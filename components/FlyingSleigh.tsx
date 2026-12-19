// Muted silhouette of Santa's sleigh and reindeer gliding across the upper sky
// every ~48s, behind all portal content. Hidden when reduced motion is on.

function Reindeer({ x, leg }: { x: number; leg: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <ellipse cx="0" cy="20" rx="11" ry="5" />
      {/* neck + head */}
      <path d="M8 18l6-8 4 1-3 3-4 6z" />
      <ellipse cx="17" cy="10.5" rx="4" ry="2.3" />
      {/* antlers */}
      <path d="M14 8l-2-6M13 5l-3-1M16 8l1-6M16.5 4.5l3-2" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      {/* legs (stretched out, flying) */}
      <path d={`M-8 23l-6 ${4 + leg}M-5 24l-4 6M6 23l7 ${3 + leg}M8 22l8 3`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M-11 18l-4-2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  );
}

export default function FlyingSleigh() {
  return (
    <div aria-hidden="true" className="festive-anim festive-motion pointer-events-none fixed inset-x-0 top-0 -z-10 h-[40vh] overflow-hidden">
      <div className="festive-sleigh absolute left-0 top-0 text-[#cbd5e1] opacity-25">
        <svg viewBox="0 0 260 50" className="h-auto w-[220px] sm:w-[300px]" fill="currentColor">
          {/* reins */}
          <path d="M92 24C120 20 150 22 186 21C206 20 228 20 240 19" fill="none" stroke="currentColor" strokeWidth="0.8" />
          <Reindeer x={200} leg={0} />
          <Reindeer x={160} leg={2} />
          <Reindeer x={120} leg={0} />
          {/* sleigh */}
          <path d="M18 18h52c6 0 10 4 12 10l2 4H28c-6 0-10-4-10-10z" />
          <path d="M14 40h66c6 0 9-3 10-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M30 32v8M66 32v8" stroke="currentColor" strokeWidth="2" />
          {/* Santa + sack */}
          <circle cx="54" cy="8" r="5" />
          <path d="M47 18c0-6 3-9 7-9s7 3 7 9z" />
          <path d="M50 4l6-3 4 5z" />
          <path d="M22 18c-2-8 2-14 10-14s11 6 9 14z" />
        </svg>
      </div>
    </div>
  );
}
