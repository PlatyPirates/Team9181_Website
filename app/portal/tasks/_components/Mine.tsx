"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { GridEvent } from "@/lib/calendar/types";
import { addDays, boardHref, GROUPS, groupOf, sortCards, taskHref, todayCT, tsk, waitsFor, type Card, type FundingStep } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { Alerts } from "./Alerts";
import { QuickAdd } from "./AddSheet";
import { DueText, BoardChip, blockerText, box, HelpNote, lbl, Loading, panelClick, redText } from "./bits";
import { DueField, PatchContext, StatusField, Tick } from "./fields";
import { TaskCard } from "./TaskCard";
import { StatsButton } from "./StatsButton";
import { TextSizeButton } from "./TextSizeButton";
import { usePanel } from "./panel";
import { AddFab, ErrorBox, h1Cls, Seg, TaskPage, useTasks } from "./shell";
import { MoreButton, useCardSheets } from "./sheets";

interface MineData { cards: Card[]; review: Card[]; next: Card[]; season_done: number; /** Steps from Grants & Sponsors. Missing in a copy saved before 0073. */ funding?: FundingStep[] }
type View = "open" | "review" | "done";

export default function Mine() {
  const { uid, version, boot, status, board, run } = useTasks();
  const { data, error, set } = useList<MineData | null>(uid, "mine", () => rpc("tsk_my_tasks"), version);
  const [view, setView] = useState<View>("open");
  const panel = usePanel();
  const sheets = useCardSheets();
  const today = todayCT();
  const kind = (c: Card) => status(c.status)?.kind;
  const cards = data?.cards ?? [];
  const lists = {
    open: cards.filter((c) => !c.closed_at && kind(c) !== "review"),
    mineInReview: cards.filter((c) => kind(c) === "review"),
    done: cards.filter((c) => c.closed_at).sort((a, b) => b.closed_at!.localeCompare(a.closed_at!)),
  };
  const toCheck = data?.review ?? [];
  const open = sortCards(lists.open, "due");
  const late = open.filter((c) => c.due && c.due < today).length;

  const patch = useMemo(() => (id: string, p: Partial<Card>) => set((d) => d && { ...d, cards: d.cards.map((x) => (x.id === id ? { ...x, ...p } : x)), review: d.review.map((x) => (x.id === id ? { ...x, ...p } : x)) }), [set]);

  const steps = data?.funding ?? [];
  const tickStep = (x: FundingStep) => { set((d) => d && { ...d, funding: d.funding?.filter((y) => y.id !== x.id) }); run("tsk_funding_done", { p_id: x.id }, "Step done."); };
  const rows = (list: Card[]) => (
    <>
      <ul className={`${box} hidden md:block`}>
        {list.map((c) => {
          return (
            <li key={c.id} className="relative flex items-center gap-3 border-b border-[color:var(--t-row-line)] px-3.5 py-[11px] text-[13.5px] last:border-b-0">
              <Tick c={c} />
              <span className="w-[62px] shrink-0 font-mono text-[11.5px] text-[color:var(--t-muted)]">{tsk(c.n)}</span>
              <span className="min-w-0 flex-1 font-semibold">
                <Link href={taskHref(c.n)} onClick={panelClick(() => panel.open(c.n))} className="text-[color:var(--p-text)]! no-underline after:absolute after:inset-0 after:content-['']">{c.title}</Link>
                {c.up && <span className="text-xs font-normal text-[color:var(--t-muted)]"> ↳ part of {c.up.title}</span>}
                {!c.closed_at && kind(c) !== "blocked" && waitsFor(c).map((b) => <span key={b.id} className="text-xs font-normal text-[color:var(--t-muted)]"> ⏳ Waits for {b.n ? `${tsk(b.n)} ` : ""}{b.label}</span>)}
                {kind(c) === "blocked" && c.blockers.map((b) => <span key={b.id} className={`text-xs font-normal ${redText}`}> ⛓{"\uFE0E"} {blockerText(b)}</span>)}
                <HelpNote c={c} />
              </span>
              <BoardChip b={board(c.board)} /><StatusField c={c} />
              <span className="flex w-[90px] justify-end"><DueField c={c} /></span>
            </li>
          );
        })}
      </ul>
      <div className="grid gap-2 md:hidden">
        {list.map((c) => <TaskCard key={c.id} c={c} showBoard showStatus actions={<MoreButton c={c} onClick={() => sheets.open(c)} />} />)}
      </div>
    </>
  );
  const none = (t: string) => <p className={`${box} p-5 text-sm text-[color:var(--t-muted)]`}>{t}</p>;
  const nReview = lists.mineInReview.length + toCheck.length;
  const next = data?.next[0];
  const upNext = next && (
    <section className="rounded-[14px] bg-[#3f0f1a] p-[18px] text-[#fffdf8] shadow-[0_1px_2px_rgba(63,15,26,0.06)] [[data-portal-theme=heritage]_&]:border [[data-portal-theme=heritage]_&]:border-[color:var(--t-band-line)]">
      <h2 className="font-body text-xs font-semibold uppercase tracking-[0.06em] text-[#c9a24b]">Up next for you</h2>
      <p className="mt-1.5 font-mono text-xs opacity-70">{tsk(next.n)} · {board(next.board)?.name} · {status(next.status)?.name}</p>
      <p className="mb-3 mt-1 font-display text-xl font-bold leading-tight"><Link href={taskHref(next.n)} onClick={panelClick(() => panel.open(next.n))} className="text-[#fffdf8]! no-underline hover:underline">{next.title}</Link></p>
      <button type="button" onClick={() => run("tsk_assign", { p_task: next.id, p_member: uid, p_on: true }, `${tsk(next.n)} is yours.`)}
        className="rounded-xl bg-[#c9a24b] px-3.5 py-[9px] text-[13px] font-bold text-[#3f0f1a] hover:bg-[#e0c377]">I&apos;ll take it</button>
    </section>
  );

  return (
    <PatchContext.Provider value={patch}>
    <TaskPage aside={panel.aside}>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className={`grid gap-[22px] ${panel.n ? "" : "lg:grid-cols-[minmax(0,1fr)_330px]"}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className={h1Cls}>My tasks</h1>
            <div className="flex items-center gap-1.5"><Seg label="Which tasks" active={view} onPick={(k) => setView(k as View)} items={[{ key: "open", label: `Open (${open.length})` }, { key: "review", label: `Review (${nReview})` }, { key: "done", label: "Done" }]} /><TextSizeButton /><StatsButton /></div>
          </div>
          <div className="mt-3 hidden md:block"><QuickAdd /></div>
          {view === "open" && <div className="mt-3 md:hidden">{upNext}</div>}
          {!data && !error && <div className="mt-4"><Loading /></div>}
          {data && view === "open" && (
            <>
              {GROUPS.map((g) => {
                const list = open.filter((c) => groupOf(c.due, today) === g);
                return list.length > 0 && <section key={g}><h2 className={`mb-1.5 mt-4 font-body ${lbl} ${g === "Overdue" ? "!text-[color:var(--t-late)]" : ""}`}>{g}</h2>{rows(list)}</section>;
              })}
              {steps.length > 0 && (
                <section aria-label="Grants and sponsors"><h2 className={`mb-1.5 mt-4 font-body ${lbl}`}>Grants &amp; Sponsors</h2>
                  <ul className={box}>{steps.map((x) => (
                    <li key={x.id} className="flex items-center gap-3 border-b border-[color:var(--t-row-line)] px-3.5 py-2.5 text-[13.5px] last:border-b-0">
                      <input type="checkbox" checked={false} onChange={() => tickStep(x)} aria-label={`Done: ${x.label}`} className="size-5 shrink-0 accent-[#15803d]" />
                      <span className="min-w-0 flex-1 break-words font-semibold">{x.label} <Link href={`/portal/sponsors/items/${x.item}`} className="text-xs font-normal">{x.title}</Link></span><DueText due={x.due} />
                    </li>
                  ))}</ul></section>
              )}
              {!open.length && !steps.length && <div className="mt-4">{none(next ? "Nothing on your list. Pick up the one that's next, or look through the boards." : "Nothing on your list right now.")}</div>}
            </>
          )}
          {data && view === "review" && (
            <>
              {toCheck.length > 0 && <section><h2 className={`mb-1.5 mt-4 font-body ${lbl}`}>Waiting for you to check</h2>{rows(sortCards(toCheck, "due"))}</section>}
              {lists.mineInReview.length > 0 && <section><h2 className={`mb-1.5 mt-4 font-body ${lbl}`}>Yours, being checked</h2>{rows(lists.mineInReview)}</section>}
              {!nReview && <div className="mt-4">{none("Nothing is waiting for a check.")}</div>}
            </>
          )}
          {data && view === "done" && <div className="mt-4">{lists.done.length ? <><h2 className={`mb-1.5 font-body ${lbl}`}>Finished in the last two weeks</h2>{rows(lists.done)}</> : none("Nothing finished in the last two weeks.")}</div>}
        </div>
        {!panel.n && (
          <aside className="grid content-start gap-3.5">
            <div className="hidden md:block">{upNext}</div>
            <section className={`${box} p-[18px]`}>
              <h2 className={`font-body ${lbl}`}>This season</h2>
              <div className="mt-2.5 grid grid-cols-3 text-center">
                {([[data?.season_done ?? "–", "done"], [data ? cards.filter((c) => !c.closed_at).length : "–", "open"], [data ? late : "–", "late"]] as const).map(([n, l]) => (
                  <div key={l}><div className={`font-display text-[28px] font-extrabold leading-tight ${l === "late" && n ? redText : "text-[color:var(--t-title)]"}`}>{n}</div><div className="text-xs text-[color:var(--t-muted)]">{l}</div></div>
                ))}
              </div>
            </section>
            <OnCalendar cards={open} />
            <Alerts />
          </aside>
        )}
      </div>
      {boot.student && boot.boards.length > 0 && !boot.subteams?.length && view === "open" && (
        <p className="mt-6 text-sm text-[color:var(--t-muted)]">You&apos;re not on a sub-team yet, so nothing is suggested here. Browse <Link href={boardHref(boot.boards[0]!.slug)}>a board</Link>, or ask a Lead to add your sub-teams.</p>
      )}
      <AddFab />
      {sheets.sheets}
    </TaskPage>
    </PatchContext.Provider>
  );
}

const TZ = "America/Chicago";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }).replace(":00", "");
/** "6–9 PM", "9 AM–3 PM" */
function span(a: string, b: string) {
  const [s, e] = [clock(a), clock(b)];
  return s.slice(-2) === e.slice(-2) ? `${s.slice(0, -3)}–${e}` : `${s}–${e}`;
}

/** The next week's team events, with the tasks due that day beside them. */
function OnCalendar({ cards }: { cards: Card[] }) {
  const { uid } = useTasks();
  const today = todayCT();
  const { data } = useList<{ day: string; title: string; when: string }[]>(uid, "week", async () => {
    const q = new URLSearchParams({ start: `${today}T00:00:00Z`, end: `${addDays(today, 8)}T00:00:00Z` });
    const r = await fetch(`/api/calendar/events?${q}`, { cache: "no-store" });
    if (!r.ok) return [];
    const { events } = (await r.json()) as { events: GridEvent[] };
    return events.filter((e) => e.status === "approved" && Date.parse(e.end) > Date.now()).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 5)
      .map((e) => ({ day: e.allDay ? e.start.slice(0, 10) : new Date(e.start).toLocaleDateString("en-CA", { timeZone: TZ }), title: e.title, when: e.allDay ? "" : span(e.start, e.end) }));
  }, 0);
  const [ready, setReady] = useState(false);
  useEffect(() => { Promise.resolve().then(() => setReady(true)); }, []);
  const due = cards.filter((c) => c.due && c.due >= today && c.due <= addDays(today, 7));
  const seen = new Set<string>();
  const list: { day: string; title: string; when: string }[] = [...(data ?? [])];
  for (const c of due) if (!list.some((x) => x.day === c.due)) list.push({ day: c.due!, title: "No meeting", when: "" });
  list.sort((a, b) => a.day.localeCompare(b.day));
  if (!ready) return null;
  return (
    <section className={`${box} p-[18px]`}>
      <h2 className={`mb-2 font-body ${lbl}`}>On the calendar</h2>
      {list.map((e, i) => {
        const first = !seen.has(e.day);
        seen.add(e.day);
        return (
          <div key={i} className="flex items-center gap-2.5 py-[5px] text-[12.5px]">
            <b className="w-[30px] shrink-0">{new Date(`${e.day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}</b>
            <span className="min-w-0 flex-1">{e.title} {e.when}</span>
            <span className="flex flex-wrap justify-end gap-1">{first && due.filter((c) => c.due === e.day).map((c) => <span key={c.id} className="whitespace-nowrap rounded-[10px] bg-[color:var(--t-chip)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--t-chip-text)]">{tsk(c.n)} due</span>)}</span>
          </div>
        );
      })}
      {!list.length && <p className="text-[12.5px] text-[color:var(--t-muted)]">Nothing in the next week.</p>}
      <Link href="/portal/calendar" className="mt-2 inline-block text-xs font-semibold">Open the calendar →</Link>
    </section>
  );
}
