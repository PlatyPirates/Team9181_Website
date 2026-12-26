"use client";
// Robot photos. They're far too big for the entry codes, so a tablet shows a small code that opens the camera
// on a phone, already set to the team.
import { useMemo, useRef, useState } from "react";
import { codePath } from "@/lib/scouting-qr";
import { putPhoto } from "@/lib/scouting-store";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { useScout } from "./state";
import { Btn, box, head, muted, Note } from "./ui";

export function PhotoBox({ team, event }: { team: number; event?: string }) {
  const { who, bundle, reload, sync } = useScout();
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const ev = event ?? bundle?.event.id;
  const link = useMemo(() => codePath(`${window.location.origin}/scout?photo=${team}&event=${ev}`), [team, ev]);

  const add = async (files: FileList | null) => {
    if (!files?.length || !ev) return;
    setMsg({ text: "Saving…" });
    try {
      for (const f of Array.from(files)) {
        const small = await shrinkPhoto(f, 350);
        if (small.type !== "image/jpeg") throw new Error("This phone can't open that photo. Take it again with this button.");
        await putPhoto({ id: crypto.randomUUID(), event: ev, team, blob: small, at: Date.now() });
      }
      await reload();
      setMsg({ text: "✓ Photo saved. It uploads when there's a connection." });
      sync();
    } catch (e) { setMsg({ text: e instanceof Error ? e.message : "That photo didn't save.", bad: true }); }
    if (input.current) input.current.value = "";
  };

  if (who?.mode === "tablet") {
    return (
      <div className={`${box} flex items-center gap-4`}>
        <svg viewBox={`0 0 ${link.size} ${link.size}`} shapeRendering="crispEdges" role="img" aria-label="Code that opens the camera on a phone" className="size-36 shrink-0 rounded-lg bg-white"><path d={link.d} /></svg>
        <div><div className={head}>Robot photo</div><p className={`mb-0 mt-1 ${muted}`}>Scan this with a phone&apos;s camera to photograph {team}. The phone needs to be signed in to the portal.</p></div>
      </div>
    );
  }
  return (
    <div className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div className={head}>Robot photo</div><Btn onClick={() => input.current?.click()}>📷 Take a photo of {team}</Btn></div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" aria-label={`Photo of ${team}`} onChange={(e) => add(e.target.files)} />
      {msg && <div className="mt-3"><Note bad={msg.bad}>{msg.text}</Note></div>}
    </div>
  );
}

/** Where a tablet's photo code lands. */
export function PhotoPage({ team, event, onDone }: { team: number; event: string; onDone: () => void }) {
  const { photos } = useScout();
  return (
    <main className="mx-auto grid max-w-xl gap-4 p-4 sm:p-6">
      <PhotoBox team={team} event={event} />
      {photos > 0 && <p className={`mb-0 ${muted}`}>{photos} waiting to upload</p>}
      <Btn main onClick={onDone}>Done</Btn>
    </main>
  );
}
