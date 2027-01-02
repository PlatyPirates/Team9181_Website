"use client";
// Asks you to vote in quick polls you haven't answered. On the portal home and on both dashboards; it stays until you vote or the poll closes.
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { rpc, usePing } from "@/lib/dashboard-client";
import { POLLS_CHANGED, whenText, type PollData } from "@/lib/dashboard";

const VoteSheet = dynamic(() => import("@/app/portal/dashboard/_components/PollSheets").then((m) => m.VoteSheet), { ssr: false });
const MIN = 60_000;

/** `live`: also hears about new polls as they start. The dashboards already listen; the home page looks when it's opened or comes back into view. */
export default function PollBar({ live = false }: { live?: boolean }) {
  const [list, setList] = useState<PollData[]>([]), [open, setOpen] = useState(false), [now, setNow] = useState(() => Date.now());
  const seq = useRef(0), wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try { const d = await rpc<PollData[] | null>("dash_poll_open"); if (mine === seq.current) { setList(d ?? []); setNow(Date.now()); } } catch { /* no bar until the next look */ }
  }, []);
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") load(); };
    const first = setTimeout(look, 0), tick = setInterval(() => setNow(Date.now()), MIN / 2);
    document.addEventListener("visibilitychange", look);
    window.addEventListener(POLLS_CHANGED, look);
    return () => { clearTimeout(first); clearInterval(tick); document.removeEventListener("visibilitychange", look); window.removeEventListener(POLLS_CHANGED, look); };
  }, [load]);
  useEffect(() => () => clearTimeout(wait.current), []);
  // Votes come in bursts, so wait a moment and ask once.
  usePing("dashboard", live, (e) => { if (e === "polls") { clearTimeout(wait.current); wait.current = setTimeout(load, 600 + Math.random() * 900); } });
  const close = useCallback(() => setOpen(false), []);

  const still = list.filter((p) => !p.closes || Date.parse(p.closes) > now);
  const todo = still.filter((p) => !p.mine).sort((a, b) => (a.closes ?? "9").localeCompare(b.closes ?? "9")), p = todo[0];
  const left = p?.closes ? Math.ceil((Date.parse(p.closes) - now) / MIN) : null, soon = left !== null && left <= 60;
  return (
    <>
      {p && (
        <div role="region" aria-label="Polls to answer" className={`portal-surface mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border-2 bg-[color:var(--p-surface)] px-4 py-3 text-[color:var(--p-text)] ${soon ? "border-[#b91c1c]" : "border-[#7c3aed]"}`}>
          <span className="text-2xl" aria-hidden>🗳️</span>
          <span className="min-w-0 flex-1 basis-40">
            <b className="block leading-snug [overflow-wrap:anywhere]">{todo.length > 1 ? `${todo.length} quick polls need your vote` : p.q}</b>
            <span className={`block text-sm ${soon ? "font-semibold text-[color:var(--p-error-text)]" : "text-[color:var(--p-text-muted)]"}`}>
              {todo.length > 1 ? "" : p.lost?.length ? "Your answer was taken off, so please vote again" : "You haven't voted yet"}{p.closes ? `${todo.length > 1 ? "The first closes" : " · closes"} ${soon ? `in ${left} ${left === 1 ? "minute" : "minutes"}` : whenText(p.closes, false, now)}` : todo.length > 1 ? "You haven't voted in these yet" : ""}
            </span>
          </span>
          <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-[color:var(--p-cta-bg)] px-4 py-2 font-semibold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)]">Vote</button>
        </div>
      )}
      {open && <VoteSheet list={[...todo, ...still.filter((x) => x.mine)]} now={now} reload={load} onClose={close} />}
    </>
  );
}
