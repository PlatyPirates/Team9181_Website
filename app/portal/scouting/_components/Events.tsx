"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { OUR_TEAM, STATIONS, matchName, parseSchedule, parseTeams, stationName } from "@/lib/scouting";
import { btnCta, btnGhost, btnSmall, card, inputCls, muted, sectionTitle } from "./ui";
import { addFromScouting } from "@/app/portal/events/actions";
import { Page, useLoad, useSave, useScouting, type EventRow } from "./shell";
import type { EventData } from "./Overview";
import type { TeamCode } from "@/lib/nexus";

const NexusScan = dynamic(() => import("./NexusScan").then((m) => m.NexusScan), { ssr: false });

export function EventsPage({ first, scan = false }: { first?: string; scan?: boolean }) {
  const { boot } = useScouting();
  const [open, setOpen] = useState<string | "new" | null>(scan ? "new" : boot.events.some((e) => e.id === first) ? first! : null);
  // What happened in Team Events after a new event was saved. The form itself starts over by then.
  const [note, setNote] = useState<string | null>(null);
  const id = open ?? boot.events.find((e) => e.active)?.id ?? (boot.events.length ? null : "new");
  const ev = boot.events.find((e) => e.id === id);
  return (
    <Page title="Events" need="manage_event" sub="Devices download the current event: its teams, its schedule and its questions." actions={<button className={btnCta} onClick={() => { setNote(null); setOpen("new"); }}>+ New event</button>}>
      {boot.events.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {boot.events.map((e) => <button key={e.id} aria-pressed={e.id === id} onClick={() => { setNote(null); setOpen(e.id); }} className={`${card} px-4 py-2 text-left ${e.active ? "" : "opacity-55 transition-opacity hover:opacity-100 focus-visible:opacity-100"} ${e.id === id ? "!border-[color:var(--p-accent)] ring-2 ring-[color:var(--p-accent)]" : ""}`}><b>{e.name}</b><span className={`block text-xs ${muted}`}>{e.active ? "Current event · " : ""}{e.teams} teams · {e.matches} matches · {e.entries} entries</span></button>)}
        </div>
      )}
      {note && <p role="status" className="mb-3 font-semibold">{note}</p>}
      {(ev || id === "new") && <EventForm key={`form-${id}`} ev={ev} scanFirst={scan && id === "new"} onSaved={(to, said) => { setNote(said ?? null); setOpen(to); }} />}
      {ev && <Lists key={`lists-${ev.id}`} ev={ev} />}
    </Page>
  );
}

interface PortalEvents { picked: string | null; /** Picked, or found by its dates. */ found: string | null; create: boolean; options: { id: string; title: string; starts: string }[] }
/** Which Team Events page goes with this event. Dates usually settle it. */
function PageLink({ ev }: { ev: EventRow }) {
  const { data, reload } = useLoad<PortalEvents>(`${ev.id}${ev.starts}${ev.ends}`, () => rpc<PortalEvents>("sct_portal_events", { p_event: ev.id }));
  const { save, busy, mark } = useSave();
  if (!data) return null;
  const page = data.options.find((o) => o.id === data.found);
  return (
    <section className={`${card} mt-4 p-4`}>
      <h2 className={sectionTitle}>Team Events page</h2>
      <p className={`mb-2 text-sm ${muted}`}>{page ? <>Our matches also show on <Link href={`/portal/events/${page.id}`} className="font-semibold underline">{page.title}</Link>.{data.picked ? " If it moves or is renamed there, this event follows." : ""}</> : "This event isn't in Team Events yet, so there's no sign-up page for it."}</p>
      <div className="flex flex-wrap items-center gap-3">
        {data.options.length > 0 && (
          <select aria-label="Team Events page" className={`${inputCls} sm:!w-96`} disabled={busy} value={data.picked ?? ""} onChange={(e) => { const v = e.target.value || null; save(async () => { await rpc("sct_event_link", { p_event: ev.id, p_portal: v }); await reload(); }); }}>
            <option value="">Find it by the dates</option>
            {data.options.map((o) => <option key={o.id} value={o.id}>{o.title} ({new Date(o.starts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })})</option>)}
          </select>
        )}
        {!page && data.create && <button type="button" className={btnGhost} disabled={busy || !ev.starts} title={ev.starts ? undefined : "Add the first and last day first"} onClick={() => save(async () => { const r = await addFromScouting(ev.id); if (r.error) throw new Error(r.error); await reload(); }, "✓ Added as a Draft, and to the Calendar")}>Add it to Team Events</button>}
        {mark}
      </div>
    </section>
  );
}

function EventForm({ ev, scanFirst = false, onSaved }: { ev?: EventRow; scanFirst?: boolean; onSaved: (id: string | null, note?: string) => void }) {
  const { boot, reload } = useScouting();
  const [f, setF] = useState({ name: ev?.name ?? "", code: ev?.code ?? "", starts: ev?.starts ?? "", ends: ev?.ends ?? "", pack: ev?.pack ?? boot.packs.find((p) => p.version)?.id ?? "" });
  const { save, busy, mark } = useSave();
  // Only offered to people who may create team events.
  const [mayAdd, setMayAdd] = useState(false);
  const [add, setAdd] = useState(true);
  const fresh = !ev;
  useEffect(() => { if (fresh) rpc<boolean>("evt_can", { want: "create" }).then((x) => setMayAdd(x === true)).catch(() => {}); }, [fresh]);
  // The code is enough for the name and the dates.
  const [look, setLook] = useState<{ busy?: boolean; said?: string }>({});
  const [scan, setScan] = useState(scanFirst);
  // Kept with the event once it's saved, so members can use it for Nexus's own alerts.
  const [code, setCode] = useState<TeamCode | null>(null);
  const scanned = async (c: TeamCode) => {
    const { event, team } = c;
    setScan(false); setCode(c);
    // The handout for another team still names the right event.
    const other = team === OUR_TEAM ? "" : ` That was team ${team}'s code, so use ours for Nexus's own notifications.`;
    const have = boot.events.find((e) => e.id !== ev?.id && e.code && (/^demo/i.test(e.code) ? e.code : `${e.starts?.slice(0, 4)}${e.code}`).toLowerCase() === event);
    if (have) return setLook({ said: `You already have this event: ${have.name}.${other}` });
    if (/^demo/.test(event)) {
      const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      // A demo isn't a real competition, so it stays out of Team Events.
      setAdd(false);
      setF((x) => ({ ...x, code: event, name: x.name || "Nexus demo", starts: x.starts || today, ends: x.ends || today }));
      return setLook({ said: `✓ Read the code for a Nexus demo event.${other}` });
    }
    setF((x) => ({ ...x, code: event.slice(4).toUpperCase() }));
    await find(event, other);
  };
  const find = async (code = f.code, more = "") => {
    setLook({ busy: true });
    const r = await fetch("/api/scouting/official", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }).then((x) => x.json() as Promise<{ info?: { code: string; name: string; starts: string | null; ends: string | null } | null; error?: string }>).catch(() => ({ error: "Couldn't reach the server. Try again.", info: undefined }));
    if (r.info) { const i = r.info; setF((x) => ({ ...x, code: i.code, name: i.name, starts: i.starts ?? x.starts, ends: i.ends ?? x.ends })); }
    setLook({ said: (r.error ?? (r.info ? `✓ Found the ${r.info.starts?.slice(0, 4) ?? ""} event.${more ? "" : " For another year, put it in front, like 2026TXCLE."}` : "No event has that code. Check it on FIRST's event site.")) + more });
  };
  const put = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
    {scan && <NexusScan onEvent={scanned} onClose={() => setScan(false)} />}
    <form className={`${card} grid gap-3 p-4 sm:grid-cols-2`} onSubmit={async (e) => {
      e.preventDefault();
      const id = await save(() => rpc<string>("sct_event_save", { p_id: ev?.id ?? null, p_name: f.name, p_code: f.code.trim().replace(/^\d{4}(?=[a-z])/i, ""), p_starts: f.starts || null, p_ends: f.ends || null, p_pack: f.pack || null }));
      if (!id) return;
      // The event is saved either way. If this fails, Match day offers to scan it again.
      if (code?.key && code.team === OUR_TEAM) await rpc("sct_nexus_link", { p_token: null, p_event: id, p_key: code.event, p_team: code.team, p_code: code.key }).catch(() => {});
      let note: string | undefined;
      if (fresh && mayAdd && add && f.starts) {
        const r = await addFromScouting(id).catch(() => ({ error: "Couldn't reach Team Events." }));
        note = r.error ? `Saved here, but not added to Team Events: ${r.error}` : `✓ Saved. ${"message" in r ? r.message : ""}`;
      }
      await reload();
      onSaved(id, note);
    }}>
      <label className="sm:col-span-2">Name<input required maxLength={100} className={inputCls} value={f.name} onChange={put("name")} placeholder="Space City @ Friendswood #1" /></label>
      <div><label>Event code<input maxLength={12} className={inputCls} value={f.code} onChange={put("code")} placeholder="TXSPA" /></label>
        <span className="mt-1.5 flex flex-wrap items-center gap-2"><button type="button" className={btnSmall} disabled={look.busy || f.code.trim().length < 3 || /^demo/i.test(f.code.trim())} onClick={() => find()}>{look.busy ? "Looking…" : "Fill in the name and dates"}</button><button type="button" className={btnSmall} onClick={() => { setLook({}); setScan(true); }}>Scan the Nexus QR code</button>{look.said && <span role="status" className={`text-sm font-normal ${muted}`}>{look.said}</span>}</span></div>
      <label>Season pack<select className={inputCls} value={f.pack} onChange={put("pack")}><option value="">None yet</option>{boot.packs.map((p) => <option key={p.id} value={p.id}>{p.name}{p.version ? "" : " (not published)"}</option>)}</select></label>
      <label>First day<input type="date" className={inputCls} value={f.starts} onChange={put("starts")} /></label>
      <label>Last day<input type="date" className={inputCls} value={f.ends} onChange={put("ends")} /></label>
      {fresh && mayAdd && (
        <label className="!flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" className="mt-1" checked={add && !!f.starts} disabled={!f.starts} onChange={(e) => setAdd(e.target.checked)} />
          <span>Add it to Team Events too <span className={muted}>{f.starts ? "(as a Draft competition, and on the team Calendar right away)" : "(needs the first day)"}</span></span></label>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className={btnCta} disabled={busy}>Save</button>
        {ev && !ev.active && <button type="button" className={btnGhost} onClick={async () => { await save(() => rpc("sct_event_activate", { p_id: ev.id }), "✓ This is the current event now. Devices pick it up the next time they're online."); await reload(); }}>Make this the current event</button>}
        {ev && !ev.entries && <button type="button" className={btnSmall} onClick={async () => { if (!window.confirm(`Delete ${ev.name}, with its teams and schedule?`)) return; const r = await save(async () => { await rpc("sct_event_delete", { p_id: ev.id }); return true; }); if (r) { onSaved(null); await reload(); } }}>Delete</button>}
        {mark}
      </div>
    </form>
    </>
  );
}

interface ListProps { ev: EventRow; data: EventData | null; reload: () => Promise<void> }
/** Teams and the schedule share one copy, because saving the schedule can add teams. */
function Lists({ ev }: { ev: EventRow }) {
  const { data, reload } = useLoad<EventData>(ev.id, () => rpc<EventData>("sct_event", { p_event: ev.id }));
  return <><Official ev={ev} reload={reload} /><PageLink ev={ev} /><Teams ev={ev} data={data} reload={reload} /><Schedule ev={ev} data={data} reload={reload} /></>;
}

/** Everything the other sites know about the event, by its code. */
function Official({ ev, reload }: { ev: EventRow; reload: () => Promise<void> }) {
  const { reload: boot } = useScouting(), { save, busy, mark } = useSave();
  const [said, setSaid] = useState<string | null>(null);
  const go = async () => {
    setSaid(null);
    const r = await save(async () => {
      const res = await fetch("/api/scouting/official", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event: ev.id }) });
      const x = (await res.json().catch(() => ({ error: "Couldn't reach the server. Try again." }))) as { error: string | null; source?: string | null; teams?: number; matches?: number };
      if (x.error) throw new Error(x.error);
      return x;
    }, "✓ Done");
    if (r) { setSaid(`${r.teams} ${r.teams === 1 ? "team" : "teams"} and ${r.matches} ${r.matches === 1 ? "match" : "matches"} from ${r.source}.${r.matches ? "" : " The schedule usually comes out the evening before matches start."}`); await Promise.all([reload(), boot()]); }
  };
  return (
    <section className={`${card} mt-4 p-4`}>
      <h2 className={sectionTitle}>Fill in from The Blue Alliance</h2>
      <p className={`mb-2 text-sm ${muted}`}>{ev.code ? `Gets the teams, schedule, scores and rankings for ${ev.code}${ev.starts ? ` ${ev.starts.slice(0, 4)}` : ""}. During the current event it also checks by itself every few minutes. Nothing you pasted in is deleted.` : "Save an event code above first. Pasting the lists below always works too."}</p>
      <div className="flex flex-wrap items-center gap-3"><button type="button" className={btnGhost} disabled={busy || !ev.code} onClick={go}>{busy ? "Getting it…" : "Get it now"}</button>{mark}{said && <span role="status" className="text-sm">{said}</span>}</div>
    </section>
  );
}

function Teams({ ev, data, reload }: ListProps) {
  const { reload: boot } = useScouting();
  const [text, setText] = useState<string | null>(null);
  const { save, busy, mark } = useSave();
  const shown = text ?? (data?.teams ?? []).map(([n, nm]) => `${n} ${nm ?? ""}`.trim()).join("\n");
  const teams = parseTeams(shown), extra = teams.filter((t) => t[2] || t[3]).length;
  return (
    <section className={`${card} mt-4 p-4`}>
      <h2 className={sectionTitle}>Teams</h2>
      <p className={`mb-2 text-sm ${muted}`}>One team per line, number first. You can also paste a file with columns like team_number, team_name, city and robot_image_url: the city and picture go on the team&apos;s page. Pasting the schedule also adds any team that&apos;s missing.</p>
      <textarea aria-label="Teams" rows={8} className={`${inputCls} font-mono text-sm`} value={shown} onChange={(e) => setText(e.target.value)} placeholder={"9181 Platy Pirates\n118 Robonauts"} />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button className={btnCta} disabled={busy || text === null} onClick={async () => { const r = await save(async () => { await rpc("sct_teams_save", { p_event: ev.id, p_teams: teams }); return true; }); if (r) { await reload(); setText(null); await boot(); } }}>Save {teams.length} teams</button>{mark}
        {text !== null && extra > 0 && <span className={`text-sm ${muted}`}>With {teams.filter((t) => t[2]).length} cities and {teams.filter((t) => t[3]).length} robot pictures or links</span>}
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
      <p className={`mb-2 text-sm ${muted}`}>Paste the schedule: the match, its time, then Red 1, 2, 3 and Blue 1, 2, 3. You can copy the whole table from the event&apos;s Qualification page on frc-events.firstinspires.org, or paste a file with columns like match_key and red1. Official scores are kept for the team pages. Matches you paste again are updated.</p>
      <textarea aria-label="Match schedule" rows={8} className={`${inputCls} font-mono text-sm`} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Qualification 1  Sat 3/6 9:00 AM  9181 118 148 624 3847 1477"} />
      {text && (
        <div className="mt-2 text-sm">
          <p className="mb-1 font-semibold">{matches.length} {matches.length === 1 ? "match" : "matches"} found{matches.length ? `, ${matchName(matches[0]![0])} to ${matchName(matches[matches.length - 1]![0])}` : ""}</p>
          {matches[0] && <p className={`mb-1 ${muted}`}>Check the first one: {matchName(matches[0][0])}{matches[0][2] ? `, ${matches[0][2]}` : ""}. Red {matches[0][1].slice(0, 3).join(", ")}. Blue {matches[0][1].slice(3).join(", ")}.{matches[0][3] ? ` Score ${matches[0][3].join(" to ")}.` : ""}</p>}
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
