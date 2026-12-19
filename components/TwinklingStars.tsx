// ~30 small stars in the upper sky, behind all portal content. Positions come
// from a fixed seed so the server and browser draw the same sky (no hydration mismatch).

type Star = { x: number; y: number; r: number; color: string; base: number; dur: number; delay: number };

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const rand = seeded(9181);
const STARS: Star[] = Array.from({ length: 30 }, () => ({
  x: Math.round(rand() * 1000) / 10,
  y: Math.round(rand() * 900) / 10,
  r: Math.round((1 + rand() * 1.5) * 10) / 10,
  color: rand() > 0.45 ? "#fef9c3" : "#e2e8f0",
  base: Math.round((0.15 + rand() * 0.4) * 100) / 100,
  dur: Math.round((3 + rand() * 3) * 10) / 10,
  delay: Math.round(rand() * 60) / 10,
}));
const SPARKLES = [
  { x: 12, y: 18, s: 9 },
  { x: 38, y: 62, s: 7 },
  { x: 71, y: 24, s: 10 },
  { x: 89, y: 55, s: 7 },
];

export default function TwinklingStars() {
  return (
    <div aria-hidden="true" className="festive-anim pointer-events-none fixed inset-x-0 top-0 -z-10 h-[45vh] overflow-hidden">
      {STARS.map((s, i) => (
        <span
          key={i}
          className="festive-star absolute rounded-full"
          style={{
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: `${s.r}px`,
            height: `${s.r}px`,
            background: s.color,
            opacity: s.base,
            animationDuration: `${s.dur}s`,
            animationDelay: `${s.delay}s`,
          }}
        />
      ))}
      {SPARKLES.map((s, i) => (
        <svg
          key={`sp${i}`}
          viewBox="0 0 10 10"
          className="festive-star absolute"
          style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.s, height: s.s, opacity: 0.4, animationDuration: `${4 + i}s`, animationDelay: `${i * 1.3}s` }}
        >
          <path d="M5 0L6 4L10 5L6 6L5 10L4 6L0 5L4 4Z" fill="#fef9c3" />
        </svg>
      ))}
    </div>
  );
}
