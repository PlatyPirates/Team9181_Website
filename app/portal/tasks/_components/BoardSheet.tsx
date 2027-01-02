"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SUBTEAMS } from "@/lib/profile";
import { boardHref, COLORS, type Board, type Label } from "@/lib/tasks";
import { bigBtn, btnCta, btnGhost, btnSmall, ColorPick, inputCls, lbl, PeoplePicker, Sheet } from "./bits";
import { DeleteBoards } from "./DeleteBoards";
import { HoldConfirm } from "./hold";
import { useTasks } from "./shell";

/** Make or edit a board. `kind` is what to make when there's no `b`. */
export function BoardSheet({ b, kind = "project", labels, onClose }: { b?: Board; kind?: "board" | "project"; labels?: Label[]; onClose: () => void }) {
  const { boot, run } = useTasks();
  const router = useRouter();
  const project = (b?.kind ?? kind) === "project";
  // One that was added here, not a Crew Roster sub-team's: it can be under Sub-teams or under Other boards.
  const added = b ? b.kind === "sub" || b.kind === "board" : !project;
  const [other, setOther] = useState(b?.kind === "board");
  const [name, setName] = useState(b?.name ?? "");
  const [color, setColor] = useState(b?.color ?? "#0891b2");
  const [subteam, setSubteam] = useState(b?.subteam ?? "");
  const [review, setReview] = useState(b?.review_setting ?? (project ? boot.settings.review_project : boot.settings.review_subteam));
  const [staffOnly, setStaffOnly] = useState(b?.staff_only ?? false);
  const [managers, setManagers] = useState<string[]>(b?.managers ?? []);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const toggle = (id: string) => setManagers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  const save = async () => {
    setBusy(true);
    const slug = await run<string>("tsk_save_board", { p: { id: b?.id ?? "", kind, name, color, subteam, review, staff_only: staffOnly, managers, ...(added && { other }) } }, b ? "Saved." : project ? "Project made." : other ? "Board made." : "Sub-team made.");
    setBusy(false);
    if (!slug) return;
    onClose();
    if (!b) router.push(boardHref(slug));
  };
  if (b && deleting) return <DeleteBoards b={b} onClose={onClose} />;
  return (
    <Sheet title={!b ? (project ? "New project" : other ? "New board" : "New sub-team") : project ? "Project settings" : "Board settings"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        {!b && <p className="text-[color:var(--t-muted)]">{project ? "A project has its own tasks, and can link groups from any other board. You pick those after you make it." : "A sub-team gets its own board. This doesn't add it to Crew Roster, so nobody is on it by themselves: pick who runs it below. For something that gets finished, or that pulls in groups from other boards, make a project."}</p>}
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder={project ? "e.g. Intake v2" : other ? "e.g. Safety" : "e.g. CAD"} className={inputCls} /></label>
        <div className="grid gap-1.5"><span className={lbl}>Color</span><ColorPick value={color} colors={COLORS} onPick={setColor} /></div>
        {(project || (added && b?.subteam)) && (
          <label className="grid gap-1.5"><span className={lbl}>Sub-team that owns it (optional)</span>
            <select value={subteam} onChange={(e) => setSubteam(e.target.value)} className={inputCls}><option value="">None: the whole team</option>{SUBTEAMS.map((s) => <option key={s}>{s}</option>)}</select></label>
        )}
        {added && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={other} onChange={(e) => setOther(e.target.checked)} /><span><b className="block">Other boards</b>For work that isn&apos;t a sub-team&apos;s, like safety or outreach. Lists it under Other boards instead of Sub-teams.</span></label>}
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={review} onChange={(e) => setReview(e.target.checked)} /><span><b className="block">Check work before it&apos;s done</b>Finished tasks go for review, and someone else who runs the board closes them.</span></label>
        {(boot.staff || staffOnly) && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={staffOnly} disabled={!boot.staff} onChange={(e) => setStaffOnly(e.target.checked)} /><span><b className="block">Mentors and Leads only</b>Students, Team Captains included, won&apos;t see this board or its tasks.</span></label>}
        <div className="grid gap-1.5">
          <span className={lbl}>People who run it</span>
          <p className="text-[color:var(--t-muted)]">{subteam ? `${subteam}'s leaders and mentors run it already. Add anyone else here.` : "Team Captains, mentors and Leads can run any board. Pick the ones who should hear about this one, or add a student."}{project && " Linked groups stay with the people who run their own board."}</p>
          <div className="flex flex-wrap gap-1.5">
            {managers.map((id) => <button key={id} type="button" onClick={() => toggle(id)} className={btnSmall}>{boot.people.find((p) => p.id === id)?.name ?? "Former member"} ×</button>)}
            <button type="button" aria-expanded={picking} onClick={() => setPicking((v) => !v)} className={btnSmall}>{picking ? "Close" : "+ Add"}</button>
          </div>
          {picking && <PeoplePicker people={boot.people} picked={managers} onToggle={toggle} />}
        </div>
        <button disabled={busy || !name.trim()} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : b ? "Save" : project ? "Make the project" : other ? "Make the board" : "Make the sub-team"}</button>
        {b && !!labels?.length && <div className="grid gap-2"><span className={lbl}>Labels</span>{labels.map((l) => <LabelRow key={l.id} l={l} />)}</div>}
        {b && <button type="button" className={btnGhost} onClick={async () => { if (await run("tsk_archive_board", { p_board: b.id, p_on: !b.archived }, b.archived ? "Board is back." : "Board archived. Find it under Boards → Archived.")) onClose(); }}>{b.archived ? "Bring it back" : `Archive this ${project ? "project" : "board"}`}</button>}
        {b && !b.archived && b.open > 0 && <p className="text-xs text-[color:var(--t-muted)]">Its {b.open} open task{b.open === 1 ? "" : "s"} will drop off My tasks and stop sending reminders.</p>}
        {b && boot.lead && <button type="button" onClick={() => setDeleting(true)} className={`${btnGhost} !text-[color:var(--t-late)]`}>Delete this {project ? "project" : "board"} for good…</button>}
      </form>
    </Sheet>
  );
}

function LabelRow({ l }: { l: Label }) {
  const { run } = useTasks();
  const [name, setName] = useState(l.name);
  const [saved, setSaved] = useState(false);
  const [gone, setGone] = useState(false);
  const save = async (color?: string) => { if (await run("tsk_save_label", { p_label: l.id, p_name: name, p_color: color ?? null })) setSaved(true); };
  return (
    <div className="flex items-center gap-2">
      <input type="color" defaultValue={l.color} onBlur={(e) => e.target.value !== l.color && save(e.target.value)} aria-label={`Color of ${l.name}`} className="h-9 w-10 shrink-0" />
      <input value={name} maxLength={30} onChange={(e) => { setName(e.target.value); setSaved(false); }} onBlur={() => name.trim() && name !== l.name && save()} aria-label="Label name" className={inputCls} />
      {saved && <span className="whitespace-nowrap text-xs font-semibold">✓ Saved</span>}
      <button type="button" onClick={() => setGone(true)} aria-label={`Delete ${l.name}`} className={btnSmall}>×</button>
      {gone && <HoldConfirm title={`Delete the ${l.name} label?`} onConfirm={() => { setGone(false); run("tsk_save_label", { p_label: l.id }, "Label deleted."); }} onCancel={() => setGone(false)}>It comes off every task on this board. You can restore it for 30 days, under Deleted.</HoldConfirm>}
    </div>
  );
}
