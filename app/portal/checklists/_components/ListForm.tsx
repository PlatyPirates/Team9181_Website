"use client";
// Starting a list, and changing one that's going.
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState, type ReactNode } from "react";
import { fromWall, wallParts } from "@/lib/events";
import { blankSection, dueFrom, linksOf, listHref, ruleText, type DraftSection, type EventLink, type List, type Template } from "@/lib/checklists";
import { change, errMsg, rpc, useData } from "@/lib/checklists-client";
import { Check, Loading, PeoplePick, RULE_TEXT, RULE_TITLE, TeamPick, box, inputCls, lateText, lbl, lineBtn, quiet, solidBtn } from "./bits";
import { EventsPick } from "./EventsPick";
import { Editor, clean, nameless, toEdit, type ESection } from "./Editor";
import { ChkPage, ErrorBox, useChk } from "./shell";

interface RoundDraft { id: string; name: string; date: string; time: string }
interface Draft { title: string; rounds: RoundDraft[]; runners: string[]; subteam: string | null; staff_only: boolean; people_only: boolean; assigned_only: boolean }
const roundOf = (r: { id: string; name: string }, due: string | null): RoundDraft => ({ id: r.id, name: r.name, ...wallParts(due) });
const sendRounds = (l: RoundDraft[]) => l.filter((r) => r.name.trim()).map((r) => ({ id: r.id, name: r.name.trim(), due: r.date ? fromWall(r.date, r.time || "20:00") : null }));
export const newRoundId = (l: { id: string }[]) => { for (let n = 1; ; n++) if (!l.some((r) => r.id === `r${n}`)) return `r${n}`; };

const Box = ({ title, children }: { title: string; children: ReactNode }) => <section className={`${box} grid gap-3 p-4 text-sm`}><h2 className="!m-0 font-display text-lg font-bold text-[color:var(--t-title)]">{title}</h2>{children}</section>;

function About({ v, put }: { v: Draft; put: (p: Partial<Draft>) => void }) {
  const { boot } = useChk();
  const round = (at: number, p: Partial<RoundDraft>) => put({ rounds: v.rounds.map((r, i) => (i === at ? { ...r, ...p } : r)) });
  return (
    <>
      <Box title="Rounds">
        <p className={`!m-0 ${quiet}`}>Every item gets one tick per round. Most lists need just one.</p>
        {v.rounds.map((r, at) => (
          <div key={r.id} className="grid grid-cols-2 gap-2">
            <div className="col-span-2 flex items-end gap-1"><label className="grid min-w-0 flex-1 gap-1"><span className={lbl}>{v.rounds.length > 1 ? `Round ${at + 1}` : "Round"}</span><input required maxLength={30} value={r.name} onChange={(e) => round(at, { name: e.target.value })} className={`${inputCls} font-semibold`} /></label>
              {v.rounds.length > 1 && <button type="button" aria-label={`Remove ${r.name}`} onClick={() => put({ rounds: v.rounds.filter((_, i) => i !== at) })} className="min-h-10 px-2 text-lg">×</button>}</div>
            <label className="grid min-w-0 gap-1"><span className={lbl}>Due</span><input type="date" value={r.date} onChange={(e) => round(at, { date: e.target.value })} className={`${inputCls} min-w-0`} /></label>
            <label className="grid min-w-0 gap-1"><span className={lbl}>At</span><input type="time" value={r.time} disabled={!r.date} onChange={(e) => round(at, { time: e.target.value })} className={`${inputCls} min-w-0`} /></label>
          </div>
        ))}
        {v.rounds.length < 3 && <button type="button" onClick={() => put({ rounds: [...v.rounds, { id: newRoundId(v.rounds), name: "", date: "", time: "" }] })} className={`${lineBtn} w-fit`}>+ Add a round</button>}
      </Box>
      <Box title="People">
        <div className="grid gap-1"><span className={lbl}>Who runs it</span><PeoplePick label="Add someone who runs it" value={v.runners} onChange={(runners) => put({ runners })} /><span className={`text-[12.5px] ${quiet}`}>They can change the list, and they get an alert when something&apos;s stuck.</span></div>
        <label className="grid gap-1"><span className={lbl}>Sub-team it belongs to</span><TeamPick label="Sub-team it belongs to" value={v.subteam} onChange={(subteam) => put({ subteam })} none="Whole team" /></label>
        <Check on={v.assigned_only} onChange={(assigned_only) => put({ assigned_only })} title={RULE_TITLE}>{RULE_TEXT}</Check>
        <Check on={v.people_only} onChange={(people_only) => put({ people_only })} title="Only people on the list can see it">Everyone named on it, their sub-teams, and whoever can run any list.</Check>
        {boot.staff && <Check on={v.staff_only} onChange={(staff_only) => put({ staff_only })} title="Mentors and Leads only">Students and parents won&apos;t see it.</Check>}
      </Box>
    </>
  );
}

const loadTemplates = () => rpc<Template[] | null>("chk_templates_list");
interface Choices { events: { id: string; title: string; start: string; end: string; kind: string | null; hosts: boolean }[]; series: { id: string; title: string }[] }
const loadChoices = () => rpc<Choices | null>("chk_choices");
/** From the start of the first event to the end of the last one. */
const spanOf = (l: EventLink[]) => ({ start: l.reduce((a, e) => (!a || Date.parse(e.start) < Date.parse(a) ? e.start : a), ""), end: l.reduce((a, e) => (!a || Date.parse(e.end) > Date.parse(a) ? e.end : a), "") });
const sendLinks = (l: EventLink[]) => l.map(({ kind, id, occ }) => ({ kind, id, occ }));

export function Start() {
  const { uid, version } = useChk();
  const q = useSearchParams();
  const templates = useData<Template[] | null>(uid, "templates", loadTemplates, version), choices = useData<Choices | null>(uid, "choices", loadChoices, version);
  const cal = q.get("cal"), occ = q.get("occ") ?? "", event = q.get("event");
  const loadCal = useCallback(() => (cal ? rpc<{ title: string; start: string; end: string } | null>("chk_cal_info", { p_cal: cal }) : Promise.resolve(null)), [cal]);
  const info = useData(uid, `cal:${cal}`, loadCal, 0);
  const error = templates.error ?? choices.error;
  if (!templates.data || !choices.data || (cal && !info.fresh)) return <ChkPage back={{ href: "/portal/checklists", label: "All lists" }} title="Start a list">{error ? <ErrorBox>{error}</ErrorBox> : <Loading />}</ChkPage>;
  const ev = choices.data.events.find((e) => e.id === event);
  let to: EventLink[] = [];
  if (ev) to = [{ kind: "event", id: ev.id, occ: "", title: ev.title, start: ev.start, end: ev.end }];
  else if (cal && info.data) {
    // One date of a repeating event: as long as the first one.
    const start = occ || info.data.start;
    to = [{ kind: "cal", id: cal, occ, title: info.data.title, start, end: new Date(Date.parse(start) + Date.parse(info.data.end) - Date.parse(info.data.start)).toISOString() }];
  }
  return <StartForm templates={templates.data} events={choices.data.events} to={to} pick={q.get("template") ?? ""} />;
}

function StartForm({ templates, events, to, pick }: { templates: Template[]; events: Choices["events"]; to: EventLink[]; pick: string }) {
  const { boot, uid, can } = useChk();
  const router = useRouter();
  const titleFor = (t: Template | undefined, l: EventLink[]) => [l[0]?.title, t?.name].filter(Boolean).join(": ");
  // Only rounds the template has a rule for get a due time, so one typed by hand stays.
  const dueFor = (rounds: RoundDraft[], t: Template | undefined, l: EventLink[]) => rounds.map((r) => { const rule = t?.rounds.find((x) => x.id === r.id)?.due, s = spanOf(l); return rule && s.start ? roundOf(r, dueFrom(rule, s.start, s.end)) : r; });
  const fill = (t: Template | undefined, l: EventLink[]): Draft => ({
    title: titleFor(t, l), rounds: dueFor((t?.rounds ?? [{ id: "r1", name: "Done" }]).map((r) => roundOf(r, null)), t, l),
    runners: [uid], subteam: can("run_all") ? null : boot.subteams?.[0] ?? null, staff_only: t?.staff_only ?? false, people_only: false, assigned_only: t?.assigned_only ?? boot.settings.assigned_only,
  });
  const blank: DraftSection[] = [{ ...blankSection("Everything"), items: [] }];
  const first = templates.find((t) => t.id === pick);
  const [tid, setTid] = useState(first?.id ?? "");
  const [f, setF] = useState(to);
  const [v, setV] = useState<Draft>(() => fill(first, to));
  const [secs, setSecs] = useState<ESection[]>(() => toEdit(first?.sections ?? blank));
  const [dirty, setDirty] = useState(false);
  const [named, setNamed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const t = templates.find((x) => x.id === tid);
  const kinds = f.map((k) => events.find((e) => e.id === k.id)?.kind);
  // The ones made for this kind of event come first.
  const fits = (x: Template) => x.offer === "all" || (x.offer === "competition" && kinds.includes("competition")) || (x.offer === "outreach" && (kinds.includes("outreach") || kinds.includes("service")));
  const sorted = [...templates].sort((a, b) => Number(fits(b)) - Number(fits(a)));
  const pickT = (id: string) => {
    if (dirty && !window.confirm("Swap the items you changed for the ones in this template?")) return;
    const nt = templates.find((x) => x.id === id);
    setTid(id); setDirty(false); setSecs(toEdit(nt?.sections ?? blank));
    const d = fill(nt, f);
    setV((x) => ({ ...x, title: named ? x.title : d.title, rounds: d.rounds, staff_only: nt?.staff_only ?? false, assigned_only: nt?.assigned_only ?? boot.settings.assigned_only }));
  };
  const pickF = (l: EventLink[]) => { setF(l); setV((x) => ({ ...x, title: named ? x.title : titleFor(t, l), rounds: dueFor(x.rounds, t, l) })); };
  const save = async () => {
    const sections = clean(secs).filter((s) => s.name || s.items.length);
    if (nameless(secs)) { setErr("Every section needs a name."); return; }
    setBusy(true); setErr(null);
    try {
      const r = await change<{ id: string }>("chk_start", { p: { template: tid || null, links: sendLinks(f), event: f[0]?.kind === "event" ? f[0].id : null, cal: f[0]?.kind === "cal" ? f[0].id : null, occ: f[0]?.occ ?? "", ...v, rounds: sendRounds(v.rounds), sections } });
      router.replace(listHref(r.id));
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  const n = secs.reduce((x, s) => x + s.items.filter((i) => i.title.trim()).length, 0);
  return (
    <ChkPage back={{ href: "/portal/checklists", label: "All lists" }} title="Start a list">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <div className="grid min-w-0 gap-4">
          <Box title="The basics">
            <label className="grid gap-1"><span className={lbl}>Start from</span><select value={tid} onChange={(e) => pickT(e.target.value)} className={inputCls}><option value="">A blank list</option>{sorted.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.sections.reduce((a, s) => a + s.items.length, 0)} items)</option>)}</select></label>
            <label className="grid gap-1"><span className={lbl}>Name</span><input required maxLength={120} value={v.title} onChange={(e) => { setNamed(true); setV((x) => ({ ...x, title: e.target.value })); }} className={inputCls} /></label>
            <EventsPick value={f} onChange={pickF} name={named ? v.title : ""} />
            {!!t?.notes.length && <div className="rounded-xl bg-[color:var(--t-note)] p-3"><b>From last time</b>{t.notes.map((x) => <p key={x.at} className="!mb-0 !mt-1 break-words">{x.note} <span className={quiet}>({x.list})</span></p>)}</div>}
            {t && !f.length && t.rounds.some((r) => r.due) && <p className={`!m-0 ${quiet}`}>Add an event and the due times fill in by themselves ({t.rounds.filter((r) => r.due).map((r) => `${r.name}: ${ruleText(r.due).toLowerCase()}`).join("; ")}).</p>}
          </Box>
          <Editor value={secs} onChange={(x) => { setDirty(true); setSecs(x); }} rule={v.assigned_only} />
        </div>
        <div className="grid min-w-0 gap-4 lg:sticky lg:top-4"><About v={v} put={(p) => setV((x) => ({ ...x, ...p }))} />
          {err && <p role="alert" className={`!m-0 font-semibold ${lateText}`}>{err}</p>}
          <button disabled={busy || !n} className={`${solidBtn} min-h-12 w-full text-base`}>{busy ? "Starting…" : n ? `Start the list (${n} item${n === 1 ? "" : "s"})` : "Add an item first"}</button></div>
      </form>
    </ChkPage>
  );
}

export function EditList({ id }: { id: string }) {
  const { uid } = useChk();
  // Loaded once: someone else's tick mustn't wipe what's being typed.
  const load = useCallback(() => rpc<List | null>("chk_list", { p_list: id }), [id]);
  const { data, error, fresh } = useData<List | null>(uid, `list:${id}`, load, 0);
  const back = { href: listHref(id), label: data?.title ?? "The list" };
  if (!fresh) return <ChkPage back={back} title="Edit list">{error ? <ErrorBox>{error}</ErrorBox> : <Loading />}</ChkPage>;
  if (!data || !data.runs) return <ChkPage back={back} title="Edit list"><ErrorBox>{error ?? "Only the people who run this list can change it."}</ErrorBox></ChkPage>;
  return <EditForm l={data} />;
}

function EditForm({ l }: { l: List }) {
  const { refresh } = useChk();
  const router = useRouter();
  const [v, setV] = useState<Draft>({ title: l.title, rounds: l.rounds.map((r) => roundOf(r, r.due)), runners: l.runners, subteam: l.subteam, staff_only: l.staff_only, people_only: l.people_only, assigned_only: l.assigned_only });
  const [f, setF] = useState(() => linksOf(l));
  const [secs, setSecs] = useState<ESection[]>(() => toEdit(l.sections.map((s) => ({ ...s, items: l.items.filter((i) => i.section === s.id).map((i) => ({ id: i.id, title: i.title, count: i.count, optional: i.optional, photo: i.photo, note: i.note, bin: i.bin, part: i.part, subteam: i.subteam, assigned_only: i.assigned_only, who: i.who })) }))));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (nameless(secs)) { setErr("Every section needs a name."); return; }
    const gone = l.rounds.filter((r) => !v.rounds.some((x) => x.id === r.id) && r.done > 0);
    if (gone.length && !window.confirm(`Taking off ${gone.map((r) => r.name).join(" and ")} removes its ticks too. Go ahead?`)) return;
    setBusy(true); setErr(null);
    const sections = clean(secs).filter((s) => s.name || s.items.length), kept = new Set(sections.flatMap((s) => [s.id, ...s.items.map((i) => i.id)]));
    try {
      await change("chk_save_list", { p: { id: l.id, ...(l.links ? { links: sendLinks(f) } : {}), ...v, rounds: sendRounds(v.rounds), ...(dirty ? { sections, gone_items: l.items.filter((i) => !kept.has(i.id)).map((i) => i.id), gone_sections: l.sections.filter((s) => !kept.has(s.id)).map((s) => s.id) } : {}) } });
      refresh(); router.push(listHref(l.id));
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <ChkPage back={{ href: listHref(l.id), label: l.title }} title="Edit list">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <div className="grid min-w-0 gap-4">
          <Box title="The basics">
            <label className="grid gap-1"><span className={lbl}>Name</span><input required maxLength={120} value={v.title} onChange={(e) => setV((x) => ({ ...x, title: e.target.value }))} className={inputCls} /></label>
            {l.links ? <EventsPick value={f} onChange={setF} name={v.title} note="Due times don't move when you change this. They're under Rounds." /> : <p className={`!m-0 ${quiet}`}>Linking to events needs supabase/migrations/0125_checklist_events.sql. Run it in Supabase, then reload.</p>}
          </Box>
          <Editor value={secs} onChange={(f) => { setDirty(true); setSecs(f); }} rule={v.assigned_only} />
        </div>
        <div className="grid min-w-0 gap-4 lg:sticky lg:top-4"><About v={v} put={(p) => setV((x) => ({ ...x, ...p }))} />
          {err && <p role="alert" className={`!m-0 font-semibold ${lateText}`}>{err}</p>}
          <button disabled={busy} className={`${solidBtn} min-h-12 w-full text-base`}>{busy ? "Saving…" : "Save the list"}</button></div>
      </form>
    </ChkPage>
  );
}
