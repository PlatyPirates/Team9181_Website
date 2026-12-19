"use client";
import { useEffect, useState } from "react";
import Snowfall from "react-snowfall";

/** Gentle falling snow over the portal (canvas, never catches clicks). Off when the device asks for reduced motion. */
export default function SnowOverlay({ color = "#f8fafc" }: { color?: string }) {
  const [motionOk, setMotionOk] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setMotionOk(!mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  if (!motionOk) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-30">
      <Snowfall color={color} snowflakeCount={42} radius={[0.8, 2.5]} speed={[0.4, 1.2]} wind={[-0.3, 0.8]} opacity={[0.35, 0.85]} />
    </div>
  );
}
