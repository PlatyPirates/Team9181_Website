"use client";
import { useEffect, useState } from "react";
import { Sheet } from "@/app/portal/inventory/_components/ui";
import type { Photo, PhotoList } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { Tile } from "./Tile";
import { useUrls } from "./bits";
import { useLoad } from "./shell";
import { inputCls, muted } from "./ui";

/** Pick one team photo or video to put in a page. */
export function PhotoPick({ onPick, onClose }: { onPick: (p: Photo) => void; onClose: () => void }) {
  const [text, setText] = useState(""), [q, setQ] = useState("");
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const { data, err } = useLoad(`pick:${q}`, () => rpc<PhotoList>("doc_media", { p: { q, limit: 60 } }), true);
  const urls = useUrls((data?.rows ?? []).map((p) => p.thumb));
  return (
    <Sheet title="Pick a photo or video" onClose={onClose}>
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Event, tag or file name" aria-label="Search photos" className={inputCls} />
      {err && <p className="text-sm text-[color:var(--p-error-text)]">{err}</p>}
      <div className="mt-3 grid grid-cols-3 gap-2">{data?.rows.map((p) => <Tile key={p.id} p={p} src={p.thumb ? urls[p.thumb] : undefined} onClick={() => onPick(p)} />)}</div>
      {data && !data.rows.length && <p className={`mt-3 text-sm ${muted}`}>{q ? "Nothing matches." : "No photos or videos here yet."}</p>}
    </Sheet>
  );
}
