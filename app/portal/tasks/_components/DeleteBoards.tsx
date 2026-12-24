"use client";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { boardHref, type Board } from "@/lib/tasks";
import { deleteBoards } from "../actions";
import { Sheet, toast } from "./bits";
import { HoldButton } from "./hold";
import { useTasks } from "./shell";

/** Delete boards for good: the one given, or any picked from the list. Leads only. */
export function DeleteBoards({ b, onClose }: { b?: Board; onClose: () => void }) {
  const { boot, refresh } = useTasks();
  const router = useRouter();
  const path = usePathname();
  const [picked, setPicked] = useState<string[]>(b ? [b.id] : []);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const going = boot.boards.filter((x) => picked.includes(x.id));
  const what = going.length === 1 ? going[0]!.name : `${going.length} boards`;
  const go = async () => {
    setBusy(true);
    const r = await deleteBoards(going.map((x) => x.id), keep).catch(() => ({ error: "No connection. Nothing was deleted; try again." }));
    setBusy(false);
    if (r.error) { toast({ text: r.error, bad: true }); return; }
    toast({ text: `${what} deleted.` });
    if (going.some((x) => path === boardHref(x.slug))) router.push("/portal/tasks/boards");
    refresh();
    onClose();
  };
  return (
    <Sheet title={b ? `Delete ${b.name} for good?` : "Delete boards for good"} onClose={onClose}>
      <div className="grid gap-4 text-sm">
        {!b && (
          <ul className="max-h-[40vh] overflow-y-auto rounded-xl border border-[color:var(--p-border)]">
            {boot.boards.map((x) => (
              <li key={x.id} className="border-b border-[color:var(--t-row-line)] last:border-b-0">
                <label className="flex min-h-11 items-center gap-2.5 px-3 py-1.5">
                  <input type="checkbox" className="size-4 shrink-0 accent-[#b91c1c]" checked={picked.includes(x.id)} onChange={() => setPicked((p) => (p.includes(x.id) ? p.filter((y) => y !== x.id) : [...p, x.id]))} />
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: x.color }} />
                  <span className="min-w-0 flex-1 break-words font-semibold">{x.name}</span>
                  <span className="shrink-0 text-xs text-[color:var(--t-muted)]">{x.season}{x.archived ? " · archived" : ""} · {x.open} open</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p>{b ? "Its" : "Their"} groups, tasks, comments and files go too, finished tasks included. <b>This can&apos;t be undone.</b> To put a board away and keep its tasks, archive it instead.{going.some((x) => x.links?.length) && " Groups and tasks linked from other boards stay on those boards."}</p>
        {boot.admin
          ? <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={!keep} onChange={(e) => setKeep(!e.target.checked)} /><span><b className="block">Don&apos;t keep a record</b>For test boards. Otherwise the names of the board{going.length === 1 ? "" : "s"} and tasks stay under Admin → Deleted boards.</span></label>
          : <p className="text-[color:var(--t-muted)]">A record of the board and its task names stays under Admin → Deleted boards.</p>}
        <HoldButton busy={busy} disabled={!going.length} onHeld={go} className="min-h-12 w-full">{going.length ? `Hold to delete ${what}` : "Pick a board"}</HoldButton>
      </div>
    </Sheet>
  );
}
