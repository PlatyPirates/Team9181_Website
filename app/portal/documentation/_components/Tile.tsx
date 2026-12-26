"use client";
import { useState } from "react";
import { clock, type Photo } from "@/lib/docs";

/** One photo or video in a grid. */
export function Tile({ p, src, on, marks, onClick }: { p: Photo; src?: string; on?: boolean; /** Show the OK to share and website marks. */ marks?: boolean; onClick: (e: React.MouseEvent) => void }) {
  const [bad, setBad] = useState(false), video = p.mime?.startsWith("video/");
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={`${video ? "Video" : "Photo"}: ${p.title}`} title={p.title}
      className={`relative block aspect-[5/3] w-full overflow-hidden rounded-[10px] bg-[color:var(--t-chip)] ${on ? "outline outline-4 outline-offset-2 outline-[color:var(--p-accent)]" : "hover:brightness-95"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
      {src && !bad ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)} className="absolute inset-0 size-full object-cover" /> : <span className="absolute inset-0 grid place-items-center break-all p-2 text-center text-[11px] text-[color:var(--t-chip-text)]">{p.name}</span>}
      {marks && (p.site || p.share) && <span className="absolute left-1.5 top-1.5 rounded-md bg-[#15803d] px-1.5 py-0.5 text-[11px] font-bold text-white">✓ {p.site ? "On website list" : "OK to share"}</span>}
      {video && <span aria-hidden className="absolute inset-0 m-auto grid size-10 place-items-center rounded-full bg-black/65 pl-0.5 text-white">▶</span>}
      {video && !!p.seconds && <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 font-mono text-[11px] text-white">{clock(p.seconds)}</span>}
    </button>
  );
}
