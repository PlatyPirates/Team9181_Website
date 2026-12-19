"use client";
import { useState, useTransition } from "react";
import { setPortalSeason } from "@/lib/portal-theme-actions";

export type SeasonButton = { key: string; label: string; icon: string; on: boolean };

/**
 * Round button beside the theme switch that turns the current season's theme
 * (Christmas, …) on or off. Only rendered while a season is available.
 */
export default function PortalSeasonToggle({ season }: { season: SeasonButton }) {
  const [pending, start] = useTransition();
  // Flip right away; the server action re-renders the portal with the new look.
  const [on, setOn] = useState(season.on);
  const [last, setLast] = useState(season.on);
  if (season.on !== last) {
    setLast(season.on);
    setOn(season.on);
  }
  const label = `${season.label} theme`;

  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={on ? `${label} on (tap to turn off)` : `Turn on the ${label}`}
      disabled={pending}
      onClick={() => {
        const next = !on;
        setOn(next);
        start(async () => {
          await setPortalSeason(next ? season.key : null);
        });
      }}
      className={`flex size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors duration-300 disabled:cursor-wait ${
        on
          ? "border-[color:var(--p-border-strong)] bg-[color:var(--p-hint-bg)] text-[color:var(--p-accent)] shadow-[inset_0_0_0_1px_var(--p-border-strong)]"
          : "border-[color:var(--p-border-strong)] text-[color:var(--p-text-muted)] hover:text-[color:var(--p-text)]"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="size-[19px]"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        dangerouslySetInnerHTML={{ __html: season.icon }}
      />
    </button>
  );
}
