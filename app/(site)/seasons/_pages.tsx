// What the pages of one season share: finding the season in the address, and the page's title for search and link previews.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import type { SeasonData } from "@/lib/site-seasons";
import { heroSrc } from "@/lib/site-seasons";
import { liveSeasons, season } from "@/lib/site-seasons-server";

export type YearParams = Promise<{ year: string }>;
/** The published seasons. Next needs at least one address to build, and a season that isn't published shows "not found". */
export async function yearParams() { const l = await liveSeasons(); return l.length ? l.map((s) => ({ year: String(s.year) })) : [{ year: "2024" }]; }

export async function findSeason(params: YearParams): Promise<SeasonData | null> {
  const { year } = await params;
  return /^(19|20)\d\d$/.test(year) ? season(Number(year)) : null;
}
export async function needSeason(params: YearParams): Promise<SeasonData> { return (await findSeason(params)) ?? notFound(); }

export async function titled(params: YearParams, what?: string, about?: string | null): Promise<Metadata> {
  const s = await findSeason(params);
  if (!s) return { title: "Seasons", robots: { index: false } };
  const name = [s.page.robot, s.page.game].filter(Boolean).join(", "), title = what ? `${what} · ${s.year}` : `${s.year} season${name ? `: ${name}` : ""}`, src = heroSrc(s.page, s.media);
  return { title, description: about || s.page.blurb || s.page.card || undefined, openGraph: { title, ...(src ? { images: [src] } : {}) } };
}
// The address is read inside Suspense, like Join Us. Published seasons are still built ahead in full.
export const Frame = ({ children }: { children: ReactNode }) => <Suspense fallback={<div className="min-h-[60vh]" />}>{children}</Suspense>;
