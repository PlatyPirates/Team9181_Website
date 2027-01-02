"use client";
// The two poll windows: open polls to vote in (from the bar), and every closed one.
import { useEffect, useRef, useState } from "react";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { whenText, type PollData } from "@/lib/dashboard";
import { Seg } from "@/components/portal/look";
import { Confirm, Sheet, btnGhost, errorBox, muted } from "@/app/portal/inventory/_components/ui";
import { field } from "./forms";
import PollCard from "./PollCard";
import { dropPollPics } from "../poll-actions";
import { PollSheet, type PollWindow } from "./PollEdit";

export function VoteSheet({ list, now, reload, onClose }: { list: PollData[]; now: number; reload: () => Promise<void>; onClose: () => void }) {
  const [win, setWin] = useState<PollWindow | null>(null);
  if (win) return <PollSheet open={win} onClose={() => setWin(null)} onDone={reload} />;
  return (
    <Sheet title={list.length > 1 ? "Quick polls" : "Quick poll"} onClose={onClose}>
      <div data-noswipe className="grid gap-6">
        {list.map((p) => <PollCard key={p.id} p={{ ...p, run: false }} now={now} reload={reload} onWindow={setWin} />)}
        {!list.length && <p className={muted}>That poll has closed.</p>}
        <button type="button" className={`${btnGhost} w-fit`} onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}

type Past = Omit<PollData, "over" | "run" | "closes"> & { ended: string };
interface Reply { rows: Past[]; more: boolean; del: boolean }

export function PastPolls({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [find, setFind] = useState(""), [only, setOnly] = useState<"" | "mine" | "voted">(""), [got, setGot] = useState<Reply | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [gone, setGone] = useState<Past | null>(null), [win, setWin] = useState<PollWindow | null>(null), [turn, setTurn] = useState(0);
  const [now] = useState(() => Date.now()), seq = useRef(0), close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  const [shut] = useState(() => () => close.current());
  useEffect(() => {
    const mine = ++seq.current;
    const t = setTimeout(() => {
      rpc<Reply>("dash_poll_past", { p_find: find, p_only: only }).then((d) => { if (mine === seq.current) { setGot(d); setErr(""); } }).catch((e) => { if (mine === seq.current) setErr(errMsg(e)); });
    }, find ? 300 : 0);
    return () => clearTimeout(t);
  }, [find, only, turn]);
  const more = async () => {
    const mine = seq.current, have = got?.rows ?? [];
    setBusy(true);
    try {
      const d = await rpc<Reply>("dash_poll_past", { p_find: find, p_skip: have.length, p_only: only });
      // A poll that closed meanwhile moves the rest down one, so skip any that are already here.
      if (mine === seq.current) setGot({ ...d, rows: [...have, ...d.rows.filter((x) => !have.some((h) => h.id === x.id))] });
    } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  if (win) return <PollSheet open={win} onClose={() => setWin(null)} onDone={() => { setTurn((t) => t + 1); onChanged(); }} />;
  return (
    <Sheet title="Past polls" onClose={shut}>
      <div data-noswipe className="grid gap-4">
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search questions and answers" aria-label="Search past polls" className={field} />
        <Seg label="Which polls" active={only || "all"} onPick={(k) => setOnly(k === "all" ? "" : (k as "mine" | "voted"))} items={[{ key: "all", label: "All" }, { key: "mine", label: "Started by me" }, { key: "voted", label: "I voted in" }]} />
        {err && <p className={errorBox}>{err}</p>}
        {!got && !err && <p role="status" className={muted}>Loading…</p>}
        {got && !got.rows.length && <p className={muted}>{find.trim() ? "No past poll matches that." : only === "mine" ? "None of the polls you started have closed yet." : only === "voted" ? "No poll you voted in has closed yet." : "No poll has closed yet."}</p>}
        {!!got?.rows.length && <ul className="m-0! divide-y divide-[color:var(--p-border)] text-sm">{got.rows.map((p) => (
          <li key={p.id} className="py-4 first:pt-0"><PollCard p={{ ...p, over: true, run: false, closes: null, del: got.del }} now={now} onDelete={() => setGone(p)} onWindow={setWin}
            note={`Closed ${whenText(p.ended, false, now)}${new Date(p.ended).getFullYear() === new Date(now).getFullYear() ? "" : ` (${new Date(p.ended).getFullYear()})`} · Started by ${p.by ?? "a past member"}`} /></li>
        ))}</ul>}
        {got?.more && <button type="button" className={btnGhost} disabled={busy} onClick={more}>{busy ? "Loading…" : "Show older polls"}</button>}
      </div>
      {gone && <Confirm title="Delete this poll?" confirmLabel="Delete" onCancel={() => setGone(null)} onConfirm={async () => {
        const p = gone; setGone(null);
        try { await rpc("dash_poll_set", { p_poll: p.id, p_do: "delete" }); dropPollPics(p.id).catch(() => {}); setGot((g) => g && { ...g, rows: g.rows.filter((x) => x.id !== p.id) }); onChanged(); } catch (e) { setErr(errMsg(e)); }
      }}>&quot;{gone.q}&quot; and its votes are gone for everyone, and it leaves the record.</Confirm>}
    </Sheet>
  );
}
