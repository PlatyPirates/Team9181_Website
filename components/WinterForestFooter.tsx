import DeerParade from "./DeerParade";

// Ground-level winter scene fixed along the bottom of the portal: pine
// silhouettes in both corners, a cabin with chimney smoke and a snowman on the
// left, and random deer (one, a few or a herd) that wander through the open middle. The middle
// stays clear so bottom buttons and pagination stay visible. Never catches clicks.

/** Three-tier pine silhouette, base centered at (x, 96). */
function pine(x: number, h: number, w: number) {
  const t = 96 - h;
  const tier = (top: number, half: number, bottom: number) => `M${x} ${top}L${x + half} ${bottom}H${x - half}Z`;
  return [
    tier(t, w * 0.28, t + h * 0.38),
    tier(t + h * 0.2, w * 0.4, t + h * 0.66),
    tier(t + h * 0.45, w * 0.5, 92),
    `M${x - 2} 92h4v4h-4z`,
  ].join("");
}

function LeftScene() {
  return (
    <svg viewBox="0 0 330 96" className="absolute bottom-0 left-0 h-16 w-auto overflow-visible sm:h-24" aria-hidden="true">
      {/* back pines */}
      <path fill="#07170f" d={[pine(18, 92, 46), pine(58, 80, 42), pine(96, 66, 36), pine(250, 58, 32), pine(282, 44, 26)].join("")} />
      {/* cabin */}
      <g>
        <rect x="150" y="58" width="11" height="22" fill="#091c12" />
        <path d="M112 66L144 42L178 66Z" fill="#132a1c" />
        <path d="M110 67L144 41L180 67L176 69L144 46L114 69Z" fill="#e2e8f0" opacity="0.85" />
        <rect x="149" y="55" width="13" height="4" rx="1.5" fill="#e2e8f0" opacity="0.85" />
        <rect x="118" y="67" width="54" height="27" fill="#091c12" />
        <rect x="124" y="73" width="11" height="9" rx="1" fill="#fbbf24" className="festive-window" />
        <rect x="155" y="73" width="11" height="9" rx="1" fill="#fbbf24" className="festive-window" />
        <path d="M129.5 73v9M124 77.5h11M160.5 73v9M155 77.5h11" stroke="#091c12" strokeWidth="1.2" />
        <rect x="140" y="77" width="10" height="17" rx="1" fill="#132a1c" />
        {/* chimney smoke */}
        <g fill="#cbd5e1">
          <circle cx="155.5" cy="52" r="3.4" className="festive-smoke" />
          <circle cx="155.5" cy="52" r="3" className="festive-smoke" style={{ animationDelay: "1.6s" }} />
          <circle cx="155.5" cy="52" r="3.8" className="festive-smoke" style={{ animationDelay: "3.2s" }} />
        </g>
      </g>
      {/* front pines */}
      <path fill="#2f6b4a" d={[pine(6, 70, 34), pine(40, 58, 32), pine(78, 46, 28), pine(298, 36, 22)].join("")} />
      {/* snowman */}
      <g className="festive-sway" style={{ transformOrigin: "218px 94px" }}>
        <circle cx="218" cy="84" r="10" fill="#dbe4ee" />
        <circle cx="218" cy="68" r="7.5" fill="#e2e8f0" />
        <circle cx="218" cy="55" r="5.6" fill="#eef2f7" />
        <circle cx="216" cy="54" r="0.8" fill="#1e293b" />
        <circle cx="220.4" cy="54" r="0.8" fill="#1e293b" />
        <path d="M218 56l4.5 1-4.5 1z" fill="#ea580c" />
        <circle cx="218" cy="66" r="0.8" fill="#1e293b" />
        <circle cx="218" cy="70" r="0.8" fill="#1e293b" />
        {/* scarf */}
        <path d="M212 60.5q6 3 12 0v2.6q-6 3-12 0z" fill="#b91c1c" />
        <path d="M221 62l1.5 8 3-.5-2-7.5z" fill="#991b1b" className="festive-scarf" style={{ transformOrigin: "221px 62px" }} />
        {/* arms */}
        <path d="M211 66l-9-5M204 62l-2-3" stroke="#3f2a1d" strokeWidth="1.3" strokeLinecap="round" fill="none" />
        <g className="festive-wave" style={{ transformOrigin: "225px 66px" }}>
          <path d="M225 66l9-6M232 61.5l1-3.5" stroke="#3f2a1d" strokeWidth="1.3" strokeLinecap="round" fill="none" />
        </g>
      </g>
      {/* snow drifts */}
      <path d="M0 96C40 88 90 90 120 93C170 90 230 88 330 94V96Z" fill="#e2e8f0" opacity="0.28" />
    </svg>
  );
}

function RightScene() {
  // Every tree stays inside the 240-wide box, so none get cut off at the screen edge.
  return (
    <svg viewBox="0 0 240 96" className="absolute bottom-0 right-0 h-16 w-auto sm:h-24" aria-hidden="true">
      <path fill="#07170f" d={[pine(40, 50, 30), pine(100, 72, 40), pine(160, 90, 46), pine(214, 80, 44)].join("")} />
      <path fill="#2f6b4a" d={[pine(70, 40, 26), pine(130, 58, 34), pine(188, 66, 36), pine(225, 50, 28)].join("")} />
      <path d="M0 95C50 90 120 88 240 92V96H0Z" fill="#e2e8f0" opacity="0.28" />
    </svg>
  );
}

export default function WinterForestFooter() {
  return (
    <div aria-hidden="true" className="festive-anim pointer-events-none fixed inset-x-0 bottom-0 z-30 h-24 overflow-hidden">
      <div className="absolute inset-x-0 bottom-0 h-3 bg-gradient-to-t from-[rgba(226,232,240,0.22)] to-transparent" />
      <DeerParade />
      <RightScene />
      <LeftScene />
    </div>
  );
}
