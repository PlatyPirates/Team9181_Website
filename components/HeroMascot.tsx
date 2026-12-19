"use client";
import { asset } from "@/lib/asset";
import { useSiteSeason } from "./SiteFestive";

/**
 * The big platypus on the home page. While the Christmas decorations are on
 * (components/SiteFestive.tsx), a Santa hat sits on top of his pirate hat and a
 * wrapped present sits in front of him. Positions are percentages of the
 * mascot image (1260×1112), so they scale with it.
 */
export default function HeroMascot() {
  const { on } = useSiteSeason();
  return (
    <div className="relative mx-auto w-full max-w-[340px]">
      <img
        src={asset("/platypus_9181.svg")}
        alt="PlatyPirates mascot: a platypus in a pirate hat with the team number 9181"
        width={1260}
        height={1112}
        className="block h-auto w-full drop-shadow-card"
      />
      {on && (
        <>
          <SantaHatBig />
          <Present />
        </>
      )}
    </div>
  );
}

function SantaHatBig() {
  return (
    <svg
      viewBox="0 0 120 84"
      aria-hidden="true"
      className="pointer-events-none absolute left-[25%] top-[-20%] w-[65%] rotate-[-15deg] drop-shadow-[0_2px_2px_rgba(0,0,0,0.3)]"
    >
      {/* cap, flopping over to the right */}
      <path
        d="M14 66C16 38 34 14 60 10c22-3 38 8 46 26 3 7 4 14 3 20-5-9-11-14-18-15 2 8 1 17-3 25z"
        fill="#dc2626"
        stroke="#3b0d0d"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M60 10c22-3 38 8 46 26 3 7 4 14 3 20-5-9-11-14-18-15-4-14-15-25-31-31z" fill="#b91c1c" />
      {/* fur trim */}
      <rect x="6" y="60" width="90" height="18" rx="9" fill="#f8fafc" stroke="#3b0d0d" strokeWidth="2.5" />
      <path d="M14 70h74" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
      {/* pom-pom */}
      <circle cx="108" cy="58" r="9" fill="#f8fafc" stroke="#3b0d0d" strokeWidth="2.5" />
    </svg>
  );
}

function Present() {
  return (
    <svg
      viewBox="0 0 100 92"
      aria-hidden="true"
      className="pointer-events-none absolute left-[60%] top-[68%] w-[30%] drop-shadow-[0_3px_3px_rgba(0,0,0,0.3)]"
    >
      <g stroke="#3b0d0d" strokeWidth="2.5" strokeLinejoin="round">
        {/* box */}
        <rect x="8" y="40" width="84" height="48" rx="3" fill="#dc2626" />
        <rect x="8" y="40" width="84" height="12" fill="#b91c1c" />
        {/* lid */}
        <rect x="3" y="30" width="94" height="16" rx="3" fill="#ef4444" />
        {/* ribbon */}
        <rect x="43" y="30" width="14" height="58" fill="#facc15" />
        {/* bow */}
        <path d="M50 30C38 10 18 14 24 26c4 6 16 6 26 4z" fill="#facc15" />
        <path d="M50 30C62 10 82 14 76 26c-4 6-16 6-26 4z" fill="#facc15" />
        <circle cx="50" cy="29" r="5" fill="#eab308" />
      </g>
      {/* little sparkle on the lid */}
      <path d="M14 36h10" stroke="#fecaca" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
