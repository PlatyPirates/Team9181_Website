"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { snowBuildSeconds, useFestive } from "./FestiveContext";
import { SnowField } from "./snow-field";

/**
 * The home page's app grid with snow you can play in (Christmas decorations on).
 * Snow keeps piling up on every tile marked `data-snow-ledge`. Moving the mouse
 * along a pile rolls it into a snowball that grows and drops off the end of the
 * tile; snowballs can also be picked up, thrown, and stacked into a snowman. Piling speed follows the header's snow
 * slider. With decorations off, or the slider at None, this is just the grid.
 *
 * The drawing sits over the tiles but never catches clicks, so links work as usual.
 */
export default function SnowPlay({ className = "", children }: { className?: string; children: ReactNode }) {
  const { on, snow } = useFestive();
  const grid = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<SnowField | null>(null);
  const speed = useRef(snowBuildSeconds(snow));
  const active = on && snow > 0;

  // A new slider value changes the speed without clearing what has piled up.
  useEffect(() => {
    speed.current = snowBuildSeconds(snow);
    field.current?.setBuildSeconds(speed.current);
  }, [snow]);

  useEffect(() => {
    if (!active || !grid.current || !canvas.current) return;
    const f = new SnowField(grid.current, canvas.current, speed.current);
    field.current = f;
    return () => {
      field.current = null;
      f.destroy();
    };
  }, [active]);


  return (
    <div ref={grid} className={`relative data-[grab=near]:cursor-grab data-[grab=held]:cursor-grabbing data-[grab=near]:[&_a]:cursor-grab data-[grab=held]:[&_a]:cursor-grabbing ${className}`}>
      {children}
      {active && <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute z-[5] max-w-none" />}
    </div>
  );
}
