"use client";
// The four screens around the forms: matches, pits, sending, collecting, and this device.
import { useCallback, useMemo, useRef, useState } from "react";
import { STATIONS, entryTitle, matchName, matchSort, shiftsOf, stationName, type Bundle, type Entry, type Match } from "@/lib/scouting";
import { Catcher, packEntries, unpackEntries, type Parcel } from "@/lib/scouting-qr";
import { allEntries, mark, putEntries, typeScore, type Kept } from "@/lib/scouting-store";
import { merge } from "@/lib/scouting-docs";
import { useDeskMaybe } from "@/components/scouting/strategy";
import { Codes } from "./Codes";
import { Scan } from "./Scan";
import { fixDraft, startDraft } from "./Form";
import { useScout } from "./state";
import { Btn, box, field, head, lbl, muted, Note, Pill, pickTheme, useTheme } from "./ui";

const page = "mx-auto grid max-w-3xl gap-4 p-4 sm:p-6";

function WhoScouts() {
  const { who, bundle, prefs, setPrefs } = useScout();
  if (who?.mode !== "tablet") return null;
  return (
    <label className="block font-semibold">Who&apos;s scouting?
      <select className={`mt-1 ${field}`} value={prefs.scout?.[0] ?? ""} onChange={(e) => { const s = bundle?.scouts.find(([id]) => id === e.target.value); setPrefs({ scout: s ?? null }); }}>
        <option value="">Pick your name</option>
        {bundle?.scouts.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
      </select>
    </label>
  );
}

// ---------------------------------------------------------------- matches
export function MatchTab() {
  const { bundle, kept, prefs, setPrefs, name, draft, begin, who } = useScout();
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [other, setOther] = useState({ level: "q", n: "", team: "" });
  const mine = useMemo(() => new Set(kept.filter((k) => !k.carried && k.e.event === bundle?.event.id && k.e.kind === "match").map((k) => k.e.match)), [kept, bundle]);
  if (!bundle) return null;
  const last = [...mine].filter(Boolean).sort((a, b) => matchSort(a!, b!)).at(-1);
  // Someone with shifts goes straight to their next one, on their robot.
  const shifts = shiftsOf(bundle, name?.[0]), coming = bundle.matches.filter(([k]) => shifts.has(k) && !mine.has(k) && (!last || matchSort(k, last) > 0));
  const next = coming[0] ?? bundle.matches.find(([k]) => !last || matchSort(k, last) > 0) ?? bundle.matches.at(-1);
  const match: Match | undefined = bundle.matches.find(([k]) => k === picked) ?? next;
  // Tapping another robot wins over the shift, for that match only.
  const own = match && shifts.get(match[0]), station = (own && over !== match[0] ? own : prefs.station) as (typeof STATIONS)[number] | null;
  const i = station ? STATIONS.indexOf(station) : -1;
  const team = match && i >= 0 ? match[1][i]! : null;
  const ready = !!name && i >= 0 && !draft;
  const go = (practice: boolean) => begin(startDraft({ kind: "match", match: match![0], team, station, scout: name!, practice }));
  const otherKey = Number(other.n) ? `${other.level}${Number(other.n)}` : null;
  return (
    <main className={page}>
      <WhoScouts />
      {shifts.size > 0 && (
        <div className={box}>
          <div className={lbl}>Your shifts</div>
          {coming.length ? <ul className="m-0 mt-1 list-none p-0">{coming.slice(0, 4).map(([k, teams, t]) => <li key={k} className="flex flex-wrap items-baseline gap-x-3 py-0.5"><b>{matchName(k)}</b><span>{stationName(shifts.get(k)!)}, team {teams[STATIONS.indexOf(shifts.get(k)!)]}</span><span className={`text-sm ${muted}`}>{t}</span></li>)}</ul> : <p className="mb-0 mt-1">You&apos;re done. Thank you!</p>}
          {coming.length > 4 && <p className={`mb-0 text-sm ${muted}`}>and {coming.length - 4} more</p>}
        </div>
      )}
      <div>
        <div className={lbl}>{own && station === own ? "Your robot in this match" : "Which robot do you watch?"}</div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {STATIONS.map((s, k) => (
            <button key={s} type="button" aria-pressed={station === s} onClick={() => { setPrefs({ station: s }); setOver(match?.[0] ?? null); }}
              className={`min-h-[60px] rounded-2xl border-[3px] font-bold ${s[0] === "r" ? "border-[#b91c1c]" : "border-[#1d4ed8]"} ${station === s ? (s[0] === "r" ? "bg-[#b91c1c] text-white" : "bg-[#1d4ed8] text-white") : "portal-surface bg-[color:var(--p-surface)] text-[color:var(--p-text)]"}`}>
              {stationName(s)}{match && <span className="block text-sm font-semibold opacity-85">{match[1][k]}</span>}
            </button>
          ))}
        </div>
      </div>
      {match && (
        <div className={box}>
          <label className="block font-semibold">Match
            <select className={`mt-1 ${field}`} value={match[0]} onChange={(e) => setPicked(e.target.value)}>
              {bundle.matches.map(([k, , t]) => <option key={k} value={k}>{mine.has(k) ? "✓ " : ""}{matchName(k)}{t ? ` · ${t}` : ""}</option>)}
            </select>
          </label>
          <Btn main className="mt-3 min-h-[72px] w-full text-xl" disabled={!ready} onClick={() => go(false)}>{team ? `Scout ${team} in ${matchName(match[0])}` : "Pick a robot first"}</Btn>
          {!name && <p className={`mb-0 mt-2 ${muted}`}>Pick your name first.</p>}
          {mine.has(match[0]) && <p className={`mb-0 mt-2 ${muted}`}>You already scouted this match on this device.</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Btn className="text-base" disabled={!ready} onClick={() => go(true)}>Practice</Btn>
            <Btn className="text-base" disabled={!name || i < 0 || !!draft} onClick={() => begin(startDraft({ kind: "notes", match: match[0], team: null, station: station![0]!, scout: name! }))}>{i < 0 ? "Alliance notes" : `Notes on all of ${i < 3 ? "red" : "blue"}`}</Btn>
          </div>
          <p className={`mb-0 mt-2 text-sm ${muted}`}>Practice isn&apos;t saved or sent.</p>
        </div>
      )}
      <details className={box} open={!match}>
        <summary className="cursor-pointer text-lg font-bold">A match that isn&apos;t on the schedule</summary>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <select aria-label="Kind of match" className={field} value={other.level} onChange={(e) => setOther({ ...other, level: e.target.value })}><option value="p">Practice</option><option value="q">Qualification</option><option value="e">Playoff</option></select>
          <input aria-label="Match number" placeholder="Match" inputMode="numeric" className={field} value={other.n} onChange={(e) => setOther({ ...other, n: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
          <input aria-label="Team number" placeholder="Team" inputMode="numeric" className={field} value={other.team} onChange={(e) => setOther({ ...other, team: e.target.value.replace(/\D/g, "").slice(0, 5) })} />
        </div>
        <Btn className="mt-3 w-full" disabled={!ready || !otherKey || !Number(other.team)} onClick={() => begin(startDraft({ kind: "match", match: otherKey, team: Number(other.team), station, scout: name! }))}>Scout it</Btn>
      </details>
      {who?.mode === "member" && <p className="mb-0"><a href="/pit-crew?report=1" className="font-semibold text-[color:var(--p-accent)] underline">Saw our robot break? Tell the pit crew</a></p>}
    </main>
  );
}

// ---------------------------------------------------------------- pits
export function PitTab() {
  const { bundle, kept, name, draft, begin } = useScout();
  const [q, setQ] = useState("");
  const done = useMemo(() => new Map(kept.filter((k) => k.e.kind === "pit" && k.e.event === bundle?.event.id).map((k) => [k.e.team, k])), [kept, bundle]);
  if (!bundle) return null;
  const teams = bundle.teams.filter(([n, nm]) => !q || String(n).includes(q) || nm?.toLowerCase().includes(q.toLowerCase()));
  // Teams nobody on this device has visited stay at the top.
  const list = [...teams.filter(([n]) => !done.has(n)), ...teams.filter(([n]) => done.has(n))];
  const typed = Number(q);
  const start = (team: number) => begin(startDraft({ kind: "pit", match: null, team, station: null, scout: name! }));
  return (
    <main className={page}>
      <WhoScouts />
      <input className={field} placeholder="Find a team" aria-label="Find a team" value={q} onChange={(e) => setQ(e.target.value)} />
      {!name && <Note>Pick your name first.</Note>}
      <p className={`mb-0 ${muted}`}>{done.size} of {bundle.teams.length} pits visited from this device</p>
      <div className="grid gap-2">
        {list.map(([n, nm]) => (
          <button key={n} type="button" disabled={!name || !!draft} onClick={() => (done.has(n) ? begin(fixDraft(done.get(n)!.e, name!)) : start(n))} className={`${box} flex items-center gap-3 py-3 text-left disabled:opacity-60`}>
            <span className="font-display text-xl font-bold">{n}</span><span className="min-w-0 flex-1 truncate">{nm}</span>
            {done.has(n) ? <span className="font-semibold text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]">✓ Change</span> : <span aria-hidden className="text-2xl leading-none">›</span>}
          </button>
        ))}
        {!teams.length && typed > 0 && <Btn disabled={!name || !!draft} onClick={() => start(typed)}>Visit team {typed}, not on the list</Btn>}
      </div>
    </main>
  );
}

// ---------------------------------------------------------------- sending
export function SendTab({ first, onShown }: { /** Just finished: show this one's code. */ first: string | null; onShown: () => void }) {
  const { kept, reload, online, problem, sync, busy, who, photos, name, draft, begin } = useScout();
  const [mode, setMode] = useState<{ ids: string[] } | null>(null);
  const waiting = useMemo(() => kept.filter((k) => k.state === "waiting"), [kept]);
  const own = kept.filter((k) => !k.carried);
  const ids = first && !mode ? (kept.some((k) => k.id === first && k.state === "waiting") ? [first] : null) : mode?.ids ?? null;
  const key = ids?.join();
  // Entries never change, so the ids are enough to know what's on screen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (key ? kept.filter((k) => key.split(",").includes(k.id)) : []), [key]);
  const parcel = useMemo<Parcel | null>(() => (shown.length ? packEntries(shown.map((k) => k.e)) : null), [shown]);
  const close = () => { setMode(null); onShown(); };

  if (parcel) {
    const sent = shown.every((k) => kept.find((x) => x.id === k.id)?.state === "sent");
    return (
      <main className="mx-auto grid max-w-3xl gap-3 p-4 text-center">
        <h2 className="mb-0 font-display text-2xl font-bold text-[color:var(--p-text)]">{shown.length === 1 ? entryTitle(shown[0]!.e) : `${shown.length} entries`}</h2>
        <Codes parcel={parcel} label="Code for the collector's phone to scan" />
        <p className={`mb-0 text-lg ${muted}`}>{sent ? "✓ Already in the portal. There's no need to scan it." : "Hold this up to the collector's phone"}</p>
        <div className="grid grid-cols-2 gap-3">
          {waiting.length > shown.length && !sent ? <Btn onClick={() => { setMode({ ids: waiting.slice(0, 40).map((k) => k.id) }); onShown(); }}>Show all {Math.min(waiting.length, 40)} waiting</Btn> : <Btn onClick={close}>Not now</Btn>}
          <Btn main onClick={async () => { await mark(shown.map((k) => k.id), "handed"); await reload(); close(); }}>✓ {sent ? "OK" : "Scanned"}</Btn>
        </div>
      </main>
    );
  }
  return (
    <main className={page}>
      <div className={box}>
        <div className="text-lg"><b>{waiting.length ? `${waiting.length} waiting` : "Nothing waiting"}</b>{photos > 0 && ` · ${photos} photo${photos === 1 ? "" : "s"} to upload`}</div>
        <p className={`mb-0 ${muted}`}>{problem ? problem.text : online ? "This device is online, so entries go straight to the portal." : "No connection. Entries are safe on this device. Show the code to the collector."}</p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Btn main disabled={!waiting.length} onClick={() => setMode({ ids: waiting.slice(0, 40).map((k) => k.id) })}>Show code</Btn>
          <Btn disabled={busy || !who} onClick={sync}>{busy ? "Sending…" : "Send now"}</Btn>
        </div>
      </div>
      <div className={lbl}>On this device</div>
      {!own.length && <p className={`mb-0 ${muted}`}>What you scout shows up here.</p>}
      {own.map((k) => <Row key={k.id} k={k} onShow={() => setMode({ ids: [k.id] })} onFix={name && !draft && !own.some((x) => x.e.replaces === k.id) ? () => begin(fixDraft(k.e, name)) : undefined} replaced={own.some((x) => x.e.replaces === k.id)} />)}
    </main>
  );
}

function Row({ k, onShow, onFix, replaced }: { k: Kept; onShow: () => void; onFix?: () => void; replaced: boolean }) {
  return (
    <div className={`${box} flex flex-wrap items-center gap-2 py-3`}>
      <div className="min-w-0 flex-1 basis-56">
        <div className="font-bold">{entryTitle(k.e)}</div>
        <div className={`text-sm ${muted}`}>{k.e.name} · {new Date(k.e.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}{replaced ? " · replaced by a correction" : k.e.replaces ? " · correction" : ""}</div>
        {k.err && <div className="text-sm text-[color:var(--p-error-text)]">Not accepted: {k.err}</div>}
      </div>
      <span className="text-sm font-semibold">{k.state === "sent" ? "✓ In the portal" : k.state === "handed" ? "Handed over" : "Waiting"}</span>
      {k.state !== "sent" && <Btn className="min-h-[44px] px-3 text-base" onClick={onShow}>Code</Btn>}
      {onFix && <Btn className="min-h-[44px] px-3 text-base" onClick={onFix}>Fix</Btn>}
    </div>
  );
}

// ---------------------------------------------------------------- collecting
let audio: AudioContext | null = null;
function beep(ok: boolean) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = ok ? 1047 : 220; g.gain.value = 0.15;
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.14);
  } catch { /* no sound */ }
  navigator.vibrate?.(ok ? 80 : [60, 60, 60]);
}

export function CollectTab({ eventOnly, onDone }: { /** A tablet picking up event data. */ eventOnly?: boolean; onDone?: () => void }) {
  const { bundle, kept, coverage, reload, sync, online, problem, takeBundle } = useScout(), desk = useDeskMaybe();
  const catcher = useRef<Catcher>(null!);
  catcher.current ??= new Catcher();
  const [part, setPart] = useState<[number, number] | null>(null);
  const [last, setLast] = useState<{ es: Entry[]; fresh: number; ids: string[] } | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [good, setGood] = useState(false);

  const code = useCallback(async (text: string) => {
    try {
      const r = await catcher.current.add(text);
      if (!r) return;
      setPart(r.parcel || r.of === 1 ? null : [r.have, r.of]);
      if (!r.parcel) return;
      if (r.parcel.t === "b") {
        await takeBundle(r.parcel.b);
        setMsg({ text: `✓ Got ${r.parcel.b.event.name}: ${r.parcel.b.teams.length} teams, ${r.parcel.b.matches.length} matches.` });
      } else if (r.parcel.t === "p") {
        const { ev, m, p } = r.parcel;
        if (!desk || ev !== desk.s.event.id) throw new Error(desk ? "That plan is for a different event." : "This device doesn't have match plans yet. Open Strategy once while it's online, then scan this again.");
        // Anything already drawn here for the same match stays.
        desk.put(m, merge(null, p, desk.plan(m)));
        setLast(null); setMsg({ text: `✓ Got the plan for ${matchName(m)}. It's under Strategy.` });
      } else {
        const es = unpackEntries(r.parcel.x), have = new Set((await allEntries()).map((k) => k.id));
        const fresh = es.filter((e) => !have.has(e.id));
        await putEntries(fresh.map((e) => ({ id: e.id, e, state: "waiting", carried: true })));
        setLast({ es, fresh: fresh.length, ids: es.map((e) => e.id) });
        setMsg(null);
        await reload();
        sync();
      }
      beep(true); setGood(true); setTimeout(() => setGood(false), 900);
    } catch (e) { catcher.current.forget(); setPart(null); beep(false); setMsg({ text: e instanceof Error ? e.message : "That code didn't work.", bad: true }); }
  }, [reload, sync, takeBundle, desk]);

  const carried = kept.filter((k) => k.carried && k.state !== "sent").length;
  const at = last?.es.find((e) => e.match)?.match ?? null;
  const got = new Set([...(at ? coverage[at] ?? [] : []), ...kept.filter((k) => k.e.kind === "match" && k.e.match === at && !kept.some((x) => x.e.replaces === k.id)).map((k) => k.e.station)]);
  const have = STATIONS.filter((s) => got.has(s)).length;
  const up = last?.ids.every((id) => kept.find((k) => k.id === id)?.state === "sent");
  return (
    <main className={`${page} max-w-xl`}>
      <Scan onCode={code} good={good} />
      {part && <Note>Reading… {part[0]} of {part[1]} codes. Keep holding still.</Note>}
      {msg && <Note bad={msg.bad}>{msg.text}</Note>}
      {last && !eventOnly && (
        <div className="portal-surface rounded-2xl border-2 border-[#15803d] bg-[#dcfce7] p-4 text-[#14532d]" role="status">
          <div className="text-lg font-bold">✓ Got {last.es.length === 1 ? entryTitle(last.es[0]!) : `${last.es.length} entries`}</div>
          <div>{last.fresh ? "" : "You already had this. "}{up ? "In the portal" : online && !problem ? "Uploading…" : "Saved on this phone. It uploads when there's signal."}</div>
        </div>
      )}
      {at && !eventOnly && (
        <div>
          <div className={lbl}>{matchName(at)} so far: {have} of 6</div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {STATIONS.map((s) => <div key={s} className={`portal-surface rounded-xl border-2 py-3 text-center font-bold ${got.has(s) ? "border-[#15803d] bg-[#dcfce7] text-[#14532d]" : "border-dashed border-[#b45309] bg-[#fffdf8] text-[#92400e]"}`}>{got.has(s) ? "✓ " : ""}{stationName(s)}</div>)}
          </div>
        </div>
      )}
      {eventOnly ? <><p className={`mb-0 text-center ${muted}`}>Point this at the code on a phone or tablet that already has {bundle ? "the newest schedule" : "the event"}.</p><Btn main onClick={onDone}>Done</Btn></>
        : <p className={`mb-0 text-center ${muted}`}>{carried ? `${carried} on this phone, waiting to upload` : last ? "Everything you've scanned is in the portal." : "Point this at the code on a scout's tablet."}</p>}
      {!eventOnly && bundle && <TypeScore />}
      {problem && !eventOnly && <Note bad>{problem.text}{problem.signIn && <> <a href="/portal/login?next=/scout" className="font-bold underline">Sign in</a></>}</Note>}
    </main>
  );
}

/** For events where nobody publishes the scores: what the big screen said. */
function TypeScore() {
  const { bundle, kept, sync } = useScout(), last = kept.filter((k) => k.e.kind === "match" && k.e.match && k.e.event === bundle!.event.id).map((k) => k.e.match!).sort(matchSort).at(-1);
  const [f, setF] = useState<{ m: string | null; r: string; b: string }>({ m: null, r: "", b: "" }), [said, setSaid] = useState<string | null>(null), m = f.m ?? last ?? bundle!.matches[0]?.[0] ?? "";
  const num = (k: "r" | "b", l: string) => <input aria-label={`${l} score`} placeholder={l} inputMode="numeric" className={field} value={f[k]} onChange={(e) => { setSaid(null); setF({ ...f, [k]: e.target.value.replace(/\D/g, "").slice(0, 4) }); }} />;
  if (!bundle!.matches.length) return null;
  return (
    <details className={box}>
      <summary className="cursor-pointer text-lg font-bold">Type in a score</summary>
      <p className={`mb-3 mt-1 ${muted}`}>Only needed at events that don&apos;t put scores online. An official score takes over if one comes in.</p>
      <div className="grid gap-3"><select aria-label="Match" className={field} value={m} onChange={(e) => { setSaid(null); setF({ m: e.target.value, r: "", b: "" }); }}>{bundle!.matches.map(([k]) => <option key={k} value={k}>{matchName(k)}</option>)}</select>
        <div className="grid grid-cols-2 gap-3">{num("r", "Red")}{num("b", "Blue")}</div>
        <Btn disabled={!f.r || !f.b} onClick={async () => { await typeScore(bundle!.event.id, m, [Number(f.r), Number(f.b)]); setSaid(`✓ ${matchName(m)} saved: red ${f.r}, blue ${f.b}. It's sent when there's a connection.`); setF({ m, r: "", b: "" }); sync(); }}>Save score</Btn>
        {said && <p role="status" className="mb-0 font-semibold">{said}</p>}</div>
    </details>
  );
}

// ---------------------------------------------------------------- this device
export function DeviceTab() {
  const theme = useTheme();
  const { who, bundle, offline, kept, forget, sync, busy, online, problem, draft } = useScout();
  const [view, setView] = useState<"show" | "scan" | null>(null);
  const [sure, setSure] = useState(false);
  const parcel = useMemo<Parcel | null>(() => (bundle ? { t: "b", b: withoutPicture(bundle) } : null), [bundle]);
  const unsent = kept.filter((k) => k.state !== "sent").length + (draft ? 1 : 0);
  if (view === "scan") return <CollectTab eventOnly onDone={() => setView(null)} />;
  if (view === "show" && parcel) {
    return (
      <main className="mx-auto grid max-w-3xl gap-3 p-4 text-center">
        <h2 className="mb-0 font-display text-2xl font-bold text-[color:var(--p-text)]">{bundle!.event.name}</h2>
        <Codes parcel={parcel} label="Event data" />
        <p className={`mb-0 ${muted}`}>On the other tablet, open Device, then &ldquo;Get event by scanning&rdquo;.</p>
        <Btn main onClick={() => setView(null)}>Done</Btn>
      </main>
    );
  }
  const checks: [boolean, string, string][] = [
    [offline?.app === "yes" || offline?.app === "old", "App saved on this device", offline?.app === "dev" ? "Only the real website saves itself. This is a development copy." : "Stay online on this page for a moment, then tap Check again."],
    [!!bundle?.pack, "Event, schedule and questions downloaded", bundle ? "The event has no published season pack yet." : "Nobody has set the current event yet, or this device hasn't been online."],
    [!!offline?.installed, "Opened from the Home Screen icon", "iPad and iPhone: Share, then Add to Home Screen. Android: the ⋮ menu, then Install app or Add to Home screen. Then always open it from the icon."],
  ];
  const ready = checks[0]![0] && checks[1]![0];
  return (
    <main className={page}>
      <div className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className={head}>{ready ? "✓ Ready for offline" : "Not ready for offline yet"}</div>{ready ? <Pill tone="green">Safe to go</Pill> : <Pill>Not yet</Pill>}</div>
        <ul className="mt-3 grid list-none gap-3 p-0">
          {checks.map(([ok, t, how]) => <li key={t}><b>{ok ? "✓" : "○"} {t}</b>{!ok && <span className={`block ${muted}`}>{how}</span>}</li>)}
          {offline && !offline.kept && <li className={muted}>The browser hasn&apos;t promised to keep this app&apos;s data. Opening it from the Home Screen icon usually fixes that.</li>}
        </ul>
        {offline?.app === "old" && <div className="mt-3"><Note>A newer version of the app is ready. <button type="button" className="font-bold underline" onClick={() => window.location.reload()}>Update now</button></Note></div>}
        <Btn className="mt-3 w-full" disabled={busy} onClick={async () => { await sync(); if (!ready && navigator.onLine) window.location.reload(); }}>{busy ? "Checking…" : "Check again"}</Btn>
        {(problem || !online) && <p className={`mb-0 mt-2 ${muted}`}>{problem?.text ?? "No connection right now."}</p>}
      </div>
      <div className={box}>
        <div className={head}>{bundle?.event.name ?? "No event yet"}</div>
        {bundle && <p className={`mb-0 ${muted}`}>{bundle.teams.length} teams, {bundle.matches.length} matches{bundle.pack ? `, ${bundle.pack.data.game} questions v${bundle.pack.version}` : ""}</p>}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Btn onClick={() => setView("scan")}>Get event by scanning</Btn>
          <Btn disabled={!bundle} onClick={() => setView("show")}>Share event as a code</Btn>
        </div>
        <p className={`mb-0 mt-2 text-sm ${muted}`}>For a tablet that can&apos;t get online when the schedule changes.</p>
      </div>
      <div className={box}>
        <div className={head}>Colors</div>
        <p className={`mb-3 ${muted}`}>Light is easiest to read in the sun. Only this device changes.</p>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Colors">
          {([["parchment", "Light"], ["heritage", "Heritage"], ["dark", "Dark"]] as const).map(([t, l]) => <Btn key={t} on={theme === t} className="!px-1 text-base" onClick={() => pickTheme(t)}>{l}</Btn>)}
        </div>
      </div>
      <div className={box}>
        <div className={head}>{who?.mode === "tablet" ? `Team tablet: ${who.name}` : who?.name}</div>
        <p className={`mb-3 ${muted}`}>{who?.mode === "tablet" ? "Anyone can scout on it by picking their name." : "This device scouts and collects as you."}</p>
        {who?.mode === "member" && <a className="mr-5 inline-block py-2 text-lg font-semibold" href="/portal/scouting">Open Competition in the portal</a>}
        {!sure ? <button type="button" className={`py-2 text-base underline ${muted}`} onClick={() => setSure(true)}>{who?.mode === "tablet" ? "Unpair this tablet" : "Use this device as a team tablet instead"}</button>
          : unsent || !online ? <Note bad>{unsent ? `${unsent} ${unsent === 1 ? "entry hasn't" : "entries haven't"} reached the portal yet. Send ${unsent === 1 ? "it" : "them"} first.` : "Do this while you're online, or you'd be locked out of the app."}</Note>
          : <Btn alert onClick={forget}>Yes, {who?.mode === "tablet" ? "unpair it" : "switch"}</Btn>}
      </div>
    </main>
  );
}

const withoutPicture = (b: Bundle): Omit<Bundle, "hash"> => ({ event: b.event, teams: b.teams, matches: b.matches, scouts: b.scouts, crew: b.crew, shifts: b.shifts, pack: b.pack && { ...b.pack, data: { ...b.pack.data, field: { ...b.pack.data.field, image: null } } } });
