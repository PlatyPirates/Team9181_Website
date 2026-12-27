"use client";
// Pit Crew setup: the Drive Team badge, the before-match checklist, and the robot's parts. Shown under Competition > Admin > Pit Crew
// and in Settings > App settings, so it loads its own data instead of using the Competition pages' shared copy.
import { useCallback, useEffect, useState } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import { roleTreeLabel } from "@/lib/roles";
import { btnCta, btnSmall, card, errorBox, inputBase, muted, sectionTitle } from "./ui";
import { Page, useSave } from "./shell";

interface DrivePerson { id: string; name: string; role: string; student_title: string | null; mentor_title: string | null; is_alumni: boolean; on: boolean }
interface Setup { items: { id: string; text: string }[] | null; areas: string[] | null; people: DrivePerson[] | null }

export function CrewSetupPage() {
  return <Page title="Pit Crew" sub="Who is on the drive team, and what the pit crew checks before each match." need={["pit_setup", "give_drive_badge"]}><CrewSettings /></Page>;
}

export function CrewSettings() {
  const [data, setData] = useState<Setup | null>(null), [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => { try { setData(await rpc<Setup>("sct_crew_setup_get")); setErr(null); } catch (e) { setErr(errMsg(e)); } }, []);
  useEffect(() => { Promise.resolve().then(load); }, [load]);
  if (err) return <p role="alert" className={errorBox}>{err}</p>;
  if (!data) return <p className={muted}>Loading…</p>;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      {data.people && <DriveTeam people={data.people} onChange={(id, on) => setData((d) => d && { ...d, people: d.people!.map((p) => (p.id === id ? { ...p, on } : p)) })} />}
      {data.items && data.areas && <Lists items={data.items} areas={data.areas} reload={load} />}
    </div>
  );
}

function DriveTeam({ people, onChange }: { people: DrivePerson[]; onChange: (id: string, on: boolean) => void }) {
  const { save, busy, mark } = useSave();
  const [q, setQ] = useState("");
  const on = people.filter((p) => p.on), find = q.trim().toLowerCase();
  const others = find ? people.filter((p) => !p.on && p.name.toLowerCase().includes(find)).slice(0, 8) : [];
  const set = (p: DrivePerson, to: boolean) => save(async () => { await rpc("sct_drive_set", { p_user: p.id, p_on: to }); onChange(p.id, to); setQ(""); });
  const who = (p: DrivePerson) => <span className="min-w-0 flex-1"><b className="break-words">{p.name}</b><span className={`block text-xs ${muted}`}>{roleTreeLabel(p)}</span></span>;
  return (
    <section id="drive-team" className={`${card} min-w-0 scroll-mt-24 p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className={sectionTitle}>Drive Team badge</h2>{mark}</div>
      <p className={`mb-4 text-sm ${muted}`}>Students and mentors with the badge show as Drive Team across the portal. They get the Drive Team column in Competition&apos;s permissions, which starts with seeing Pit Crew, adding entries and approving reports.</p>
      {on.length ? <ul className="mb-4 grid list-none gap-2 p-0">{on.map((p) => <li key={p.id} className="flex items-center gap-3 border-b border-[color:var(--t-row-line)] pb-2 text-sm">{who(p)}<button className={btnSmall} disabled={busy} onClick={() => set(p, false)}>Take away</button></li>)}</ul> : <p className="mb-4 text-sm">Nobody has the badge yet.</p>}
      <input className={`${inputBase} w-full`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student or mentor to add" aria-label="Find a student or mentor to add" />
      {find && <ul className="mb-0 mt-2 grid list-none gap-2 p-0">{others.map((p) => <li key={p.id} className="flex items-center gap-3 text-sm">{who(p)}<button className={btnSmall} disabled={busy} onClick={() => set(p, true)}>Give the badge</button></li>)}{!others.length && <li className={`text-sm ${muted}`}>Nobody else with that name.</li>}</ul>}
    </section>
  );
}

function Lists({ items: from, areas: parts, reload }: { items: { id: string; text: string }[]; areas: string[]; reload: () => Promise<void> }) {
  const { save, busy, mark, clear } = useSave();
  const [items, setItems] = useState<{ key: string; id: string | null; text: string }[]>(() => from.map((i) => ({ key: i.id, ...i })));
  const [areas, setAreas] = useState(parts.join("\n"));
  const put = (next: typeof items) => { setItems(next); clear(); };
  const move = (i: number, by: number) => { const n = [...items], [x] = n.splice(i, 1); n.splice(i + by, 0, x!); put(n); };
  const go = () => save(async () => {
    const list = items.filter((i) => i.text.trim());
    await rpc("sct_crew_setup", { p_items: list.map(({ id, text }) => ({ id, text })), p_areas: [...new Set(areas.split("\n").map((a) => a.trim()).filter(Boolean))] });
    const now = await rpc<Setup>("sct_crew_setup_get");
    setItems(now.items!.map((i) => ({ key: i.id, ...i }))); setAreas(now.areas!.join("\n"));
    await reload();
  });
  return (
    <form className={`${card} min-w-0 p-5`} onSubmit={(e) => { e.preventDefault(); go(); }}>
      <h2 id="checklist" className={`${sectionTitle} scroll-mt-24`}>Before-match checklist</h2>
      <p className={`mb-3 text-sm ${muted}`}>Every match starts with all of these open.</p>
      <ol className="mb-3 grid list-none gap-2 p-0">
        {items.map((i, n) => (
          <li key={i.key} className="flex items-center gap-1.5">
            <input className={`${inputBase} min-w-0 flex-1`} maxLength={120} value={i.text} aria-label={`Line ${n + 1}`} onChange={(e) => put(items.map((x) => (x.key === i.key ? { ...x, text: e.target.value } : x)))} />
            <button type="button" className={btnSmall} disabled={!n} aria-label={`Move line ${n + 1} up`} onClick={() => move(n, -1)}>↑</button>
            <button type="button" className={btnSmall} disabled={n === items.length - 1} aria-label={`Move line ${n + 1} down`} onClick={() => move(n, 1)}>↓</button>
            <button type="button" className={btnSmall} aria-label={`Remove line ${n + 1}`} onClick={() => put(items.filter((x) => x.key !== i.key))}>✕</button>
          </li>
        ))}
      </ol>
      <button type="button" className={btnSmall} onClick={() => put([...items, { key: crypto.randomUUID(), id: null, text: "" }])}>+ Add a line</button>
      <h2 id="robot-parts" className={`${sectionTitle} mt-6 scroll-mt-24`}>Parts of the robot</h2>
      <label className={`mb-1 block text-sm ${muted}`} htmlFor="crew-areas">One per line. The crew picks one for each problem, and the history counts them.</label>
      <textarea id="crew-areas" rows={8} className={`${inputBase} w-full`} value={areas} onChange={(e) => { setAreas(e.target.value); clear(); }} />
      <div className="mt-4 flex items-center gap-3"><button className={btnCta} disabled={busy}>{busy ? "Saving…" : "Save"}</button>{mark}</div>
    </form>
  );
}
