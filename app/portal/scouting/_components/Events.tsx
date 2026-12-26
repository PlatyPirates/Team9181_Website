"use client";
import { useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { STATIONS, matchName, parseSchedule, parseTeams, stationName } from "@/lib/scouting";
import { btnCta, btnGhost, btnSmall, card, inputCls, muted, sectionTitle } from "@/app/portal/inventory/_components/ui";
import { Page, useLoad, useSave, useScouting, type EventRow } from "./shell";
import type { EventData } from "./Overview";

export function EventsPage() {
  const { boot } = useScouting();
  const [open, setOpen] = useState<string | "new" | null>(null);
  const id = open ?? boot.events.find((e) => e.active)?.id ?? (boot.events.length ? null : "new");
  const ev = boot.events.find((e) => e.id === id);
  return (
    <Page title="Events" need="manage_event" sub="Devices download the current event: its teams, its schedule and its questions." actions={<button className={btnCta} onClick={() => setOpen("new")}>+ New event</button>}>
      {boot.events.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {boot.events.map((e) => <button key={e.id} aria-pressed={e.id === id} onClick={() => setOpen(e.id)} className={`${card} px-4 py-2 text-left ${e.id === id ? "!border-[color:var(--p-accent)] ring-2 ring-[color:var(--p-accent)]" : ""}`}><b>{e.name}</b><span className={`block text-xs ${muted}`}>{e.active ? "Current event · " : ""}{e.teams} teams · {e.matches} matches · {e.entries} entries</span></button>)}
        </div>
      )}
      {(ev || id === "new") && <EventForm key={id} ev={ev} onSaved={setOpen} />}
      {ev && <Lists key={ev.id} ev={ev} />}
    </Page>
  );
}

function EventForm({ ev, onSaved }: { ev?: EventRow; onSaved: (id: string | null) => void }) {
  const { boot, reload } = useScouting();
  const [f, setF] = useState({ name: ev?.name ?? "", code: ev?.code ?? "", starts: ev?.starts ?? "", ends: ev?.ends ?? "", pack: ev?.pack ?? boot.packs.find((p) => p.version)?.id ?? "" });
  const { save, busy, mark } = useSave();
  const put = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className={`${card} grid gap-3 p-4 sm:grid-cols-2`} onSubmit={async (e) => {
      e.preventDefault();
      const id = await save(() => rpc<string>("sct_event_save", { p_id: ev?.id ?? null, p_name: f.name, p_code: f.code, p_starts: f.starts || null, p_ends: f.ends || null, p_pack: f.pack || null }));
      if (id) { await reload(); onSaved(id); }
    }}>
      <label className="sm:col-span-2">Name<input required maxLength={100} className={inputCls} value={f.name} onChange={put("name")} placeholder="Space City @ Friendswood #1" /></label>
      <label>Event code<input maxLength={12} className={inputCls} value={f.code} onChange={put("code")} placeholder="TXSPA" /></label>
      <label>Season pack<select className={inputCls} value={f.pack} onChange={put("pack")}><option value="">None yet</option>{boot.packs.map((p) => <option key={p.id} value={p.id}>{p.name}{p.version ? "" : " (not published)"}</option>)}</select></label>
      <label>First day<input type="date" className={inputCls} value={f.starts} onChange={put("starts")} /></label>
      <label>Last day<input type="date" className={inputCls} value={f.ends} onChange={put("ends")} /></label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className={btnCta} disabled={busy}>Save</button>
        {ev && !ev.active && <button type="button" className={btnGhost} onClick={async () => { await save(() => rpc("sct_event_activate", { p_id: ev.id }), "✓ This is the current event now. Devices pick it up the next time they're online."); await reload(); }}>Make this the current event</button>}
        {ev && !ev.entries && <button type="button" className={btnSmall} onClick={async () => { if (!window.confirm(`Delete ${ev.name}, with its teams and schedule?`)) return; const r = await save(async () => { await rpc("sct_event_delete", { p_id: ev.id }); return true; }); if (r) { onSaved(null); await reload(); } }}>Delete</button>}
        {mark}
      </div>
    </form>
  );
}

interface ListProps { ev: EventRow; data: EventData | null; reload: () => Promise<void> }
/** Teams and the schedule share one copy, because saving the schedule can add teams. */
function Lists({ ev }: { ev: EventRow }) {
  const { data, reload } = useLoad<EventData>(ev.id, () => rpc<EventData>("sct_event", { p_event: ev.id }));
  return <><Teams ev={ev} data={data} reload={reload} /><Schedule ev={ev} data={data} reload={reload} /></>;
}

function Teams({ ev, data, reload }: ListProps) {
  const { reload: boot } = useScouting();
  const [text, setText] = useState<string | null>(null);
  const { save, busy, mark } = useSave();
  const shown = text ?? (data?.teams ?? []).map(([n, nm]) => `${n} ${nm ?? ""}`.trim()).join("\n");
  const teams = parseTeams(shown);
  return (
    <section className={`${card} mt-4 p-4`}>
      <h2 className={sectionTitle}>Teams</h2>
      <p className={`mb-2 text-sm ${muted}`}>One team per line, number first. You can paste the list from the event&apos;s page or a spreadsheet. Pasting the schedule also adds any team that&apos;s missing.</p>
      <textarea aria-label="Teams" rows={8} className={`${inputCls} font-mono text-sm`} value={shown} onChange={(e) => setText(e.target.value)} placeholder={"9181 Platy Pirates\n118 Robonauts"} />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button className={btnCta} disabled={busy || text === null} onClick={async () => { const r = await save(async () => { await rpc("sct_teams_save", { p_event: ev.id, p_teams: teams }); return true; }); if (r) { await reload(); setText(null); await boot(); } }}>Save {teams.length} teams</button>{mark}
      </div>
    </section>
  );
}

function Schedule({ ev, data, reload }: ListProps) {
  const saved = data?.matches ?? [];
  const { reload: boot } = useScouting();
  const [text, setText] = useState("");
  const [clear, setClear] = useState(false);
  const { save, busy, mark } = useSave();
  const { matches, bad } = parseSchedule(text);
  return (
    <section className={`${card} mt-4 p-4`}>
      <h2 className={sectionTitle}>Match schedule</h2>
      <p className={`mb-2 text-sm ${muted}`}>Paste the schedule: the match, its time, then Red 1, 2, 3 and Blue 1, 2, 3. You can copy the whole table from the event&apos;s Qualification page on frc-events.firstinspires.org. Scores are ignored. Matches you paste again are updated.</p>
      <textarea aria-label="Match schedule" rows={8} className={`${inputCls} font-mono text-sm`} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Qualification 1  Sat 3/6 9:00 AM  9181 118 148 624 3847 1477"} />
      {text && (
        <div className="mt-2 text-sm">
          <p className="mb-1 font-semibold">{matches.length} {matches.length === 1 ? "match" : "matches"} found{matches.length ? `, ${matchName(matches[0]![0])} to ${matchName(matches[matches.length - 1]![0])}` : ""}</p>
          {matches[0] && <p className={`mb-1 ${muted}`}>Check the first one: {matchName(matches[0][0])}{matches[0][2] ? `, ${matches[0][2]}` : ""}. Red {matches[0][1].slice(0, 3).join(", ")}. Blue {matches[0][1].slice(3).join(", ")}.</p>}
          {bad.length > 0 && <p className="mb-1 text-[color:var(--p-error-text)]">{bad.length} {bad.length === 1 ? "line" : "lines"} left out, because they don&apos;t have a match number and six different teams: {bad.slice(0, 3).map((b) => `“${b.slice(0, 60)}”`).join(", ")}</p>}
        </div>
      )}
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> Remove saved matches that aren&apos;t in this list</label>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button className={btnCta} disabled={busy || !matches.length} onClick={async () => { const r = await save(async () => { await rpc("sct_matches_save", { p_event: ev.id, p_matches: matches, p_clear: clear }); return true; }, `✓ Saved ${matches.length} ${matches.length === 1 ? "match" : "matches"}`); if (r) { setText(""); await Promise.all([reload(), boot()]); } }}>Save schedule</button>{mark}
      </div>
      {saved.length > 0 && (
        <details open className="mt-5 border-t border-[color:var(--p-border)] pt-3">
          <summary className="cursor-pointer font-semibold">Saved schedule: {saved.length} {saved.length === 1 ? "match" : "matches"}</summary>
          <ul tabIndex={0} aria-label="Saved schedule" className="mb-0 mt-2 max-h-[26rem] list-none overflow-y-auto p-0 text-sm">
            {saved.map(([k, teams, time]) => (
              <li key={k} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--p-border)] py-2 pr-2">
                <b className="w-24">{matchName(k)}</b><span className={`min-w-0 flex-1 ${muted}`}>{time}</span>
                <span className="grid w-full grid-cols-6 gap-1 text-center font-mono text-[0.72rem] font-semibold sm:w-[24rem]">
                  {STATIONS.map((st, i) => <span key={st} title={stationName(st)} className={`truncate rounded border-2 py-0.5 ${st[0] === "r" ? "border-[#b91c1c]" : "border-[#1d4ed8]"}`}>{teams[i]}</span>)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
