"use client";
// The lists you write once: all of them, and the page that changes one.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BASE, OFFERS, blankSection, dayOf, ruleText, type DueRule, type Template } from "@/lib/checklists";
import { change, errMsg, rpc, useData } from "@/lib/checklists-client";
import { Check, Confirm, Empty, Loading, PeoplePick, RULE_TEXT, RULE_TITLE, box, inputCls, lateText, lbl, lineBtn, quiet, solidBtn } from "./bits";
import { Editor, clean, nameless, toEdit } from "./Editor";
import { newRoundId } from "./ListForm";
import { ChkPage, ErrorBox, useChk } from "./shell";

const load = () => rpc<Template[] | null>("chk_templates_list");
const BACK = { href: `${BASE}/templates`, label: "Templates" };

export function Templates() {
  const { uid, version, can } = useChk();
  const { data, error } = useData<Template[] | null>(uid, "templates", load, version);
  const starts = can("run_subteam") || can("run_all");
  return (
    <ChkPage title="Templates" sub="Write a list once, then start a fresh copy each time." actions={can("templates") && <Link href={`${BASE}/templates/new`} className={`${solidBtn} min-h-11 w-full text-[color:var(--p-cta-text)]! no-underline sm:w-auto`}>+ New template</Link>}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data ? !error && <Loading /> : !data.length ? <Empty>No templates yet.</Empty> : (
        <ul className="!m-0 grid list-none gap-3 !p-0 sm:grid-cols-2 xl:grid-cols-3">{data.map((t) => (
          <li key={t.id} className={`${box} flex flex-col p-4`}>
            <h2 className="!m-0 break-words font-display text-lg font-bold leading-tight text-[color:var(--t-title)]">{t.name}</h2>
            {t.about && <p className="!mb-0 !mt-1 break-words text-sm">{t.about}</p>}
            <p className={`!mb-3 !mt-1 text-[13px] ${quiet}`}>{[`${t.sections.reduce((n, s) => n + s.items.length, 0)} items`, t.rounds.length > 1 && t.rounds.map((r) => r.name).join(", "), t.used ? `used ${t.used} time${t.used === 1 ? "" : "s"}` : "not used yet", t.cal_title && `starts itself for ${t.cal_title}`, t.staff_only && "mentors and Leads only"].filter(Boolean).join(" · ")}</p>
            <div className="mt-auto flex gap-2">{starts && <Link href={`${BASE}/new?template=${t.id}`} aria-label={`Start ${t.name}`} className={`${solidBtn} min-h-10 flex-1 text-[color:var(--p-cta-text)]! no-underline`}>Start a list</Link>}<Link href={`${BASE}/templates/${t.id}`} aria-label={`${t.edits ? "Edit" : "See"} ${t.name}`} className={`${lineBtn} flex-1`}>{t.edits ? "Edit" : "See it"}</Link></div>
          </li>))}</ul>
      )}
    </ChkPage>
  );
}

const fresh = (assigned_only: boolean): Template => ({ id: "", name: "", about: null, rounds: [{ id: "r1", name: "Done", due: null }], sections: [blankSection("Everything")], offer: "all", staff_only: false, assigned_only, editors: [], cal: null, cal_title: null, edits: true, used: 0, updated_at: "", notes: [] });

export function TemplatePage({ id }: { id: string }) {
  const { uid, boot, can } = useChk();
  const { data, error, fresh: loaded } = useData<Template[] | null>(uid, "templates", load, 0);
  if (id === "new") return can("templates") ? <TemplateForm t={fresh(boot.settings.assigned_only)} /> : <ChkPage back={BACK} title="New template"><ErrorBox>You can&apos;t make templates. Ask a Lead.</ErrorBox></ChkPage>;
  const t = data?.find((x) => x.id === id);
  if (!loaded) return <ChkPage back={BACK} title={t?.name}>{error ? <ErrorBox>{error}</ErrorBox> : <Loading />}</ChkPage>;
  if (!t) return <ChkPage back={BACK} title="Template"><ErrorBox>{error ?? "That template is gone."}</ErrorBox></ChkPage>;
  return t.edits ? <TemplateForm key={t.id} t={t} /> : <Look t={t} />;
}

function Look({ t }: { t: Template }) {
  return (
    <ChkPage back={BACK} title={t.name} sub={t.about}>
      <div className="grid max-w-3xl gap-3">{t.sections.map((s, n) => <section key={n} className={`${box} p-4`}><h2 className="!mb-1 !mt-0 font-display text-lg font-bold text-[color:var(--t-title)]">{s.name}</h2><ul className="!m-0 pl-5 text-sm">{s.items.map((i, k) => <li key={k}>{i.count > 1 ? `${i.count} × ` : ""}{i.title}{i.optional ? " (optional)" : ""}</li>)}</ul></section>)}</div>
    </ChkPage>
  );
}

function Rule({ v, onChange, name }: { v: DueRule | null; onChange: (r: DueRule | null) => void; name: string }) {
  const kind = !v ? "" : `${v.from}${v.days < 0 ? "-" : v.days > 0 ? "+" : "0"}`;
  const pick = (k: string) => { if (!k) return onChange(null); const from = k.startsWith("end") ? "end" as const : "start" as const, sign = k.slice(-1); onChange({ from, days: sign === "-" ? -Math.max(1, Math.abs(v?.days ?? 1)) : sign === "+" ? Math.max(1, Math.abs(v?.days ?? 1)) : 0, time: v?.time ?? null }); };
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {v && v.days !== 0 && <input type="number" min={1} max={60} aria-label={`${name}: how many days`} value={Math.abs(v.days)} onChange={(e) => onChange({ ...v, days: Math.sign(v.days) * Math.min(60, Math.max(1, Math.floor(Number(e.target.value)) || 1)) })} className={`${inputCls} !w-16`} />}
        <select aria-label={`${name} is due`} value={kind} onChange={(e) => pick(e.target.value)} className={`${inputCls} !w-auto min-w-0 flex-1 basis-40`}>
          <option value="">No due time</option><option value="start-">{v && v.days < 0 && v.from === "start" ? "days before it starts" : "Days before it starts"}</option><option value="start0">The day it starts</option><option value="start+">{v && v.days > 0 && v.from === "start" ? "days after it starts" : "Days after it starts"}</option><option value="end0">The day it ends</option><option value="end+">{v && v.days > 0 && v.from === "end" ? "days after it ends" : "Days after it ends"}</option>
          {kind === "end-" && <option value="end-">days before it ends</option>}
        </select>
        {v && <input type="time" aria-label={`${name}: time`} value={v.time ?? ""} onChange={(e) => onChange({ ...v, time: e.target.value || null })} className={`${inputCls} !w-32`} />}
      </div>
      {v && <span className={`text-[12.5px] ${quiet}`}>{ruleText(v)}</span>}
    </div>
  );
}

const loadChoices = () => rpc<{ series: { id: string; title: string }[] } | null>("chk_choices");

function TemplateForm({ t }: { t: Template }) {
  const { uid, boot, can, run, refresh, version } = useChk();
  const router = useRouter();
  const series = useData(uid, "choices", loadChoices, version).data?.series ?? [];
  const [v, setV] = useState(t);
  const [secs, setSecs] = useState(() => toEdit(t.sections));
  const [state, setState] = useState<"" | "busy" | "saved">("");
  const [err, setErr] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const put = (p: Partial<Template>) => { setV((x) => ({ ...x, ...p })); setState(""); };
  const body = () => ({ id: t.id, name: v.name, about: v.about, rounds: v.rounds.filter((r) => r.name.trim()), sections: clean(secs).filter((s) => s.name || s.items.length), offer: v.offer, staff_only: v.staff_only, assigned_only: v.assigned_only, editors: v.editors, cal: v.cal });
  const save = async () => {
    if (nameless(secs)) { setErr("Every section needs a name."); return; }
    setState("busy"); setErr(null);
    try {
      const id = await change<string>("chk_save_template", { p: body() });
      refresh();
      if (!t.id) router.replace(`${BASE}/templates/${id}`); else setState("saved");
    } catch (e) { setErr(errMsg(e)); setState(""); }
  };
  const round = (at: number, p: Partial<Template["rounds"][number]>) => put({ rounds: v.rounds.map((r, i) => (i === at ? { ...r, ...p } : r)) });
  return (
    <ChkPage back={BACK} title={t.id ? t.name : "New template"} sub="Changes here show up in the next list you start. Lists already going stay as they are.">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <div className="grid min-w-0 gap-4">
          <section className={`${box} grid gap-3 p-4 text-sm`}><label className="grid gap-1"><span className={lbl}>Name</span><input required maxLength={80} value={v.name} onChange={(e) => put({ name: e.target.value })} className={inputCls} /></label><label className="grid gap-1"><span className={lbl}>What it&apos;s for</span><input maxLength={300} value={v.about ?? ""} onChange={(e) => put({ about: e.target.value })} className={inputCls} /></label></section>
          <Editor value={secs} onChange={(f) => { setSecs(f); setState(""); }} rule={v.assigned_only} />
        </div>
        <div className="grid min-w-0 gap-4 text-sm lg:sticky lg:top-4">
          <section className={`${box} grid gap-3 p-4`}><h2 className="!m-0 font-display text-lg font-bold text-[color:var(--t-title)]">Rounds</h2><p className={`!m-0 ${quiet}`}>Every item gets one tick per round, such as Pack, Load trailer and Bring home.</p>
            {v.rounds.map((r, at) => <div key={r.id} className="grid gap-1.5"><div className="flex items-center gap-1"><input required maxLength={30} aria-label={`Round ${at + 1}`} value={r.name} onChange={(e) => round(at, { name: e.target.value })} className={`${inputCls} font-semibold`} />{v.rounds.length > 1 && <button type="button" aria-label={`Remove ${r.name}`} onClick={() => put({ rounds: v.rounds.filter((_, i) => i !== at) })} className="min-h-10 px-2 text-lg">×</button>}</div><Rule name={r.name} v={r.due} onChange={(due) => round(at, { due })} /></div>)}
            {v.rounds.length < 3 && <button type="button" onClick={() => put({ rounds: [...v.rounds, { id: newRoundId(v.rounds), name: "", due: null }] })} className={`${lineBtn} w-fit`}>+ Add a round</button>}</section>
          <section className={`${box} grid gap-3 p-4`}><h2 className="!m-0 font-display text-lg font-bold text-[color:var(--t-title)]">How it&apos;s used</h2>
            <label className="grid gap-1"><span className={lbl}>Offer it on</span><select value={v.offer} onChange={(e) => put({ offer: e.target.value as Template["offer"] })} className={inputCls}>{OFFERS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label className="grid gap-1"><span className={lbl}>Start it by itself for</span><select value={v.cal ?? ""} onChange={(e) => put({ cal: e.target.value || null })} className={inputCls}><option value="">Nothing. Someone starts it</option>{v.cal && !series.some((s) => s.id === v.cal) && <option value={v.cal}>{v.cal_title}</option>}{series.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select><span className={`text-[12.5px] ${quiet}`}>A repeating Calendar event. A fresh list appears on the morning of each one.</span></label>
            <Check on={v.assigned_only} onChange={(assigned_only) => put({ assigned_only })} title={RULE_TITLE}>{RULE_TEXT}</Check>
            {boot.staff && <Check on={v.staff_only} onChange={(staff_only) => put({ staff_only })} title="Mentors and Leads only" />}
            {can("templates") && <div className="grid gap-1"><span className={lbl}>Who else can change it</span><PeoplePick label="Add someone who can change it" value={v.editors} onChange={(editors) => put({ editors })} /></div>}</section>
          {err && <p role="alert" className={`!m-0 font-semibold ${lateText}`}>{err}</p>}
          <div className="flex flex-wrap items-center gap-3"><button disabled={state === "busy"} className={`${solidBtn} min-h-12 w-full text-base sm:w-auto sm:px-6`}>{state === "busy" ? "Saving…" : "Save the template"}</button>{state === "saved" && <span role="status" className="font-semibold">✓ Saved</span>}</div>
          {t.id && <div className="flex flex-wrap gap-2">
            {can("templates") && <button type="button" onClick={async () => { const id = await run<string>("chk_save_template", { p: { ...body(), id: "", cal: null, name: `${v.name} (copy)`.slice(0, 80) } }); if (id) router.push(`${BASE}/templates/${id}`); }} className={lineBtn}>Make a copy</button>}
            {can("templates") && <button type="button" onClick={() => setGone(true)} className={`min-h-10 px-3 font-semibold ${lateText}`}>Delete</button>}</div>}
          {!!t.notes.length && <section className={`${box} p-4`}><b>Notes from past lists</b>{t.notes.map((x) => <p key={x.at} className="!mb-0 !mt-1 break-words">{x.note} <span className={quiet}>({x.list}, {dayOf(x.at)})</span></p>)}</section>}
        </div>
      </form>
      {gone && <Confirm title={`Delete ${t.name}?`} onCancel={() => setGone(false)} onConfirm={async () => { setGone(false); if ((await run("chk_delete_template", { p_id: t.id }, "Template deleted.")) !== undefined) router.push(`${BASE}/templates`); }}>Lists made from it stay.</Confirm>}
    </ChkPage>
  );
}
