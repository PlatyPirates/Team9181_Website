"use client";
// The Teams tab: a card for each team, and a page per team with its robot, pit answers and match numbers.
import Link from "next/link";
import { useMemo, useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { viewUrls } from "@/lib/files-client";
import { BLUE, Field, INK, PathLine, RED, Robot } from "@/components/scouting/Field";
import { OUR_TEAM, matchName, type Match, type Scores } from "@/lib/scouting";
import { round, teamRecord, teamStats, type TeamStats } from "@/lib/scouting-stats";
import { spread, type OfficialTeam } from "@/lib/scouting-metrics";
import { btnGhost, card, inputBase, muted } from "./ui";
import { Detail, PLAIN, packFor, type Loaded } from "./Data";
import { Page, useLoad, useScouting, type EventRow } from "./shell";

interface TeamInfo { team: number; name: string | null; place: string | null; photo: string | null; logo: string | null; official?: OfficialTeam | null }
interface TeamList { teams: TeamInfo[]; matches: [...Match, Scores | null][] }
type Everything = Loaded & TeamList;

const heading = "font-display text-xl font-bold text-[color:var(--p-text)]";
const eventOf = (events: EventRow[], id?: string) => events.find((e) => e.id === id) ?? events[0];
const teamHref = (team: number, ev: EventRow) => `/portal/scouting/teams/${team}${ev.active ? "" : `?event=${ev.id}`}`;
const isPicture = (u: string) => /\.(?:jpe?g|png|webp|gif)(?:\?.*)?$/i.test(u);
/** Imgur's "m" pictures are 320 wide; "l" is the same picture at 640. */
const bigger = (u: string) => u.replace(/^(https:\/\/i\.imgur\.com\/\w{7})m(\.\w+)$/, "$1l$2");

async function load(event: string, team?: number): Promise<Everything> {
  const [d, t] = await Promise.all([rpc<Loaded>("sct_entry_list", { p_event: event, p_team: team ?? null }), rpc<TeamList>("sct_team_list", { p_event: event })]);
  // The list only shows one picture per team, so it only asks for those.
  const want = team ? d.photos : d.photos.filter((p, i) => d.photos.findIndex((x) => x.team === p.team) === i);
  const urls = want.length ? await viewUrls("scouting", want.map((p) => p.path)) : {};
  return { ...d, ...t, photos: want.map((p) => ({ ...p, url: urls[p.path] })) };
}

/** A picture from someone else's site can disappear, so it steps aside if it doesn't load. */
function Picture({ src, alt, className, none = null }: { src: string; alt: string; className: string; none?: React.ReactNode }) {
  const [bad, setBad] = useState(false);
  // eslint-disable-next-line @next/next/no-img-element
  return bad ? none : <img src={src} alt={alt} className={className} loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />;
}
const Badge = ({ t, big }: { t: TeamInfo; big?: boolean }) => {
  const box = `grid shrink-0 place-items-center overflow-hidden rounded-xl bg-[color:var(--p-hint-bg)] font-display font-extrabold ${big ? "size-20 text-2xl" : "size-12 text-sm"}`;
  return <span className={box}>{t.logo ? <Picture src={t.logo} alt="" className="size-full object-contain" none={t.team} /> : t.team}</span>;
};
const recordText = (r: NonNullable<ReturnType<typeof teamRecord>>) => `${r.won}–${r.lost}${r.tied ? `–${r.tied}` : ""}`;

export function TeamsPage({ event }: { event?: string }) {
  const { boot } = useScouting();
  const [picked, setPicked] = useState(event);
  const ev = eventOf(boot.events, picked);
  const { data, err } = useLoad<Everything | null>(ev?.id ?? "", () => (ev ? load(ev.id) : Promise.resolve(null)));
  const [find, setFind] = useState("");
  const [sort, setSort] = useState<"team" | "points" | "record">("team");
  const rows = useMemo(() => (data?.teams ?? []).map((t) => {
    const s = teamStats(t.team, data!.entries, packFor(data!));
    return { t, s, r: teamRecord(t.team, data!.matches), pit: data!.entries.some((e) => e.kind === "pit" && e.team === t.team && !e.removed && !e.replaced), photo: data!.photos.find((p) => p.team === t.team)?.url ?? (t.photo && isPicture(t.photo) ? t.photo : null) };
  }), [data]);
  const word = find.trim().toLowerCase();
  const shown = rows.filter(({ t }) => !word || String(t.team).startsWith(word) || t.name?.toLowerCase().includes(word)).sort((a, b) => {
    const rate = (r: typeof a.r) => (r ? (r.won + r.tied / 2) / (r.won + r.lost + r.tied) : -1);
    return (sort === "points" ? (b.s.matches.length ? b.s.average : -1) - (a.s.matches.length ? a.s.average : -1) : sort === "record" ? rate(b.r) - rate(a.r) : 0) || a.t.team - b.t.team;
  });
  return (
    <Page title="Teams" need="see_data" sub="Open a team to see its robot, what the pit scouts learned, and how it does in matches.">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {boot.events.length > 1 && <select aria-label="Event" className={inputBase} value={ev?.id} onChange={(e) => setPicked(e.target.value)}>{boot.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}
        <input type="search" aria-label="Find a team" placeholder="Team number or name" className={`${inputBase} w-full sm:w-64`} value={find} onChange={(e) => setFind(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">Sort by <select className={inputBase} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="team">Team number</option><option value="points">Average points</option><option value="record">Win record</option></select></label>
      </div>
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {data && !shown.length && <p className={muted}>{data.teams.length ? `No team matches “${find.trim()}”.` : "No teams yet. Paste the team list under Admin → Events."}</p>}
      <ul className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {ev && shown.map(({ t, s, r, pit, photo }) => (
          <li key={t.team} className="min-w-0">
            <Link href={teamHref(t.team, ev)} className={`${card} flex h-full min-w-0 gap-3 p-3 text-[color:var(--p-text)] no-underline hover:!border-[color:var(--p-accent)] ${t.team === OUR_TEAM ? "!border-[#c9a24b] ring-1 ring-[#c9a24b]" : ""}`}>
              {photo ? <Picture src={photo} alt={`Robot ${t.team}`} className="size-20 shrink-0 rounded-lg object-cover" none={<Badge t={t} big />} /> : <Badge t={t} big />}
              <span className="min-w-0 flex-1">
                <span className="block font-display text-lg font-bold leading-tight">{t.team}</span>
                <span className="block truncate text-sm">{t.name}</span>
                <span className={`mt-1 block text-sm ${muted}`}>{s.matches.length ? <><b className="text-[color:var(--p-text)]">{round(s.average)}</b> points a match</> : "Not scouted yet"}{r ? ` · ${recordText(r)}` : ""}</span>
                <span className={`block text-sm ${muted}`}>{pit ? "✓ Pit visited" : "○ Pit not visited"}{s.matches.length > 0 && s.clean < s.matches.length ? ` · ⚠ trouble in ${s.matches.length - s.clean}` : ""}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}

export function TeamPage({ team, event }: { team: number; event?: string }) {
  const { boot } = useScouting();
  const ev = eventOf(boot.events, event);
  const { data, err } = useLoad<Everything | null>(ev?.id ?? "", () => (ev ? load(ev.id, team) : Promise.resolve(null)));
  const back = `/portal/scouting/teams${ev && !ev.active ? `?event=${ev.id}` : ""}`;
  const t = data?.teams.find((x) => x.team === team);
  return (
    <Page title={t ? <span className="flex items-center gap-3"><Badge t={t} big />{/* The number is already in the badge when there's no logo. */}<span className="min-w-0 break-words">{t.logo || !t.name ? team : ""} {t.name}</span></span> : `Team ${team}`} need="see_data"
      sub={[t?.place, ev?.name].filter(Boolean).join(" · ")} actions={<Link href={back} className={btnGhost}>← All teams</Link>}>
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {data && (t ? <Team t={t} data={data} /> : <p className={muted}>Team {team} isn&apos;t on this event&apos;s list.</p>)}
    </Page>
  );
}

function Team({ t, data }: { t: TeamInfo; data: Everything }) {
  const { team } = t;
  const packOf = packFor(data);
  const s = teamStats(team, data.entries, packOf), r = teamRecord(team, data.matches), n = s.matches.length;
  const pit = data.entries.filter((e) => e.kind === "pit" && e.team === team && !e.removed && !e.replaced).sort((a, b) => b.at.localeCompare(a.at))[0];
  const theirs = data.matches.filter(([, l]) => l.includes(team));
  const field = data.field ?? PLAIN;
  const tiles: [string, string, string?][] = [
    ...(n ? [[round(s.average), "points a match", `from ${round(s.worst)} to ${round(s.best)}${n > 1 ? `, usually within ${round(spread(s.matches.map((m) => m.total)))}` : ""}`], [`${s.clean} of ${n}`, "matches with no trouble", s.clean < n ? `${Math.round((100 * s.clean) / n)}% reliable` : "Nothing broke"]] as [string, string, string][] : []),
    ...(r ? [[recordText(r), `wins–losses${r.tied ? "–ties" : ""}`, "official scores"], [round(r.average), "alliance score", "official average"]] as [string, string, string][] : []),
  ];
  const pics = data.photos.filter((p) => p.url);
  return (
    <>
      {tiles.length > 0 && (
        <section aria-label="Summary" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map(([v, l, d]) => <div key={l} className={`${card} px-4 py-3`}><div className="font-display text-2xl font-bold">{v}</div><div className="text-sm">{l}</div><div className={`text-sm ${muted}`}>{d}</div></div>)}
        </section>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Robot">
            <h2 className={heading}>Robot</h2>
            <div className="mt-2 flex flex-wrap gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {pics.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Robot ${team}`} className="max-h-80 max-w-full rounded-lg" /></a>)}
              {t.photo && isPicture(t.photo) && <a href={bigger(t.photo)} target="_blank" rel="noreferrer"><Picture src={bigger(t.photo)} alt={`Robot ${team}`} className="max-h-80 max-w-full rounded-lg" none={<span className={muted}>The linked picture didn&apos;t load.</span>} /></a>}
            </div>
            {t.photo && !isPicture(t.photo) && <p className="mb-0 mt-2"><a href={t.photo} target="_blank" rel="noreferrer" className="font-semibold underline">See the robot on {new URL(t.photo).hostname.replace(/^www\./, "").replace("instagram.com", "Instagram")} ↗</a></p>}
            {!pics.length && !t.photo && <p className={muted}>No picture yet. Pit scouts can take one in the scouting app.</p>}
          </section>
          <section aria-label="Pit scouting">
            <h2 className={heading}>Pit scouting</h2>
            {pit ? <div className={`${card} mt-2 p-4`}><Detail e={pit} pack={packOf(pit)} field={field} stacked /><p className={`mb-0 mt-3 text-sm ${muted}`}>By {pit.name}, {new Date(pit.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p></div> : <p className={muted}>Nobody has scouted this pit yet.</p>}
          </section>
          {s.autos.length > 0 && (
            <section aria-label="Autos">
              <h2 className={heading}>Autos</h2>
              <p className={`mb-2 text-sm ${muted}`}>Where it started and drove in {s.autos.length === 1 ? matchName(s.autos[0]!.match) : `its last ${Math.min(6, s.autos.length)} scouted matches`}, turned so the team is always blue. The newest is darkest.</p>
              <Field field={field} label={`Autos of team ${team}`}>
                {s.autos.slice(-6).map((a, i, l) => <g key={a.match} opacity={i === l.length - 1 ? 1 : 0.4}>{a.path && a.path.p.length > 0 && <PathLine start={a.spot} p={a.path.p} s={[]} color={INK} />}{a.spot && <Robot at={a.spot} color={BLUE} text={matchName(a.match).replace("Match ", "M")} />}</g>)}
              </Field>
            </section>
          )}
          {s.notes.length > 0 && (
            <section aria-label="Scout notes">
              <h2 className={heading}>Scout notes</h2>
              <ul className="mt-2 grid list-none gap-2 p-0">{s.notes.map((x, i) => <li key={i} className={`${card} px-4 py-2`}><p className="mb-0 whitespace-pre-line break-words">{x.text}</p><p className={`mb-0 text-sm ${muted}`}>{matchName(x.match)}, {x.by}</p></li>)}</ul>
            </section>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          {t.official && <Outside o={t.official} />}
          {n > 0 ? <Numbers s={s} /> : <p className={muted}>No matches scouted yet, so there are no numbers.</p>}
          {theirs.length > 0 && (
            <section aria-label="Matches">
              <h2 className={heading}>Matches</h2>
              <ul className="mt-1 list-none p-0 text-sm">
                {theirs.map(([k, l, time, sc]) => {
                  const red = l.indexOf(team) < 3, m = s.matches.find((x) => x.key === k), us = sc && (red ? sc[0] : sc[1]), them = sc && (red ? sc[1] : sc[0]);
                  return (
                    <li key={k} className="border-b border-[color:var(--p-border)] py-2">
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <b className="w-20">{matchName(k)}</b><span className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: red ? RED : BLUE }}>{red ? "Red" : "Blue"}</span>
                        {sc ? <span className="font-semibold tabular-nums">{us! > them! ? "Won" : us! < them! ? "Lost" : "Tied"} {us}–{them}</span> : <span className={muted}>{time}</span>}
                        <span className={`ml-auto ${muted}`}>{m ? `${round(m.total)} points scouted` : "Not scouted"}</span>
                      </span>
                      <span className={`block ${muted}`}>with {l.slice(red ? 0 : 3, red ? 3 : 6).filter((x) => x !== team).join(", ")} · against {l.slice(red ? 3 : 0, red ? 6 : 3).join(", ")}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

/** Estimates and ranks from other sites, kept apart from what our scouts counted. */
function Outside({ o }: { o: OfficialTeam }) {
  const rows: [string, string][] = [...(o.rank ? [["Rank", `${o.rank}${o.record ? ` (${o.record.join("–")})` : ""}`] as [string, string]] : []), ...(o.rp !== undefined ? [["Ranking points a match", round(o.rp)] as [string, string]] : []), ...(o.epa !== undefined ? [["Expected points (EPA)", `${round(o.epa)}${o.epaAuto !== undefined ? `, ${round(o.epaAuto)} of it in auto` : ""}`] as [string, string]] : []), ...(o.opr !== undefined ? [["Share of its alliances' scores (OPR)", round(o.opr)] as [string, string]] : [])];
  if (!rows.length) return null;
  return (
    <section aria-label="From other sites"><h2 className={heading}>From other sites</h2>
      <dl className={`${card} mb-0 mt-2 p-4 text-sm`}>{rows.map(([l, v]) => <div key={l} className="flex flex-wrap items-baseline gap-x-3 border-b border-[color:var(--p-border)] py-1 last:border-0"><dt className={`min-w-0 flex-1 basis-40 ${muted}`}>{l}</dt><dd className="m-0 font-bold">{v}</dd></div>)}</dl>
      <p className={`mb-0 mt-1 text-sm ${muted}`}>Estimates from whole-alliance scores, by Statbotics and The Blue Alliance. Go by our scouts&apos; counts once there are a few.</p></section>
  );
}

function Numbers({ s }: { s: TeamStats }) {
  const top = Math.max(1, s.best), trouble = s.matches.filter((m) => m.trouble.length);
  return (
    <>
      <section aria-label="Points by match">
        <h2 className={heading}>Points by match</h2>
        <p className={`mb-2 text-sm ${muted}`}>What scouts counted for this robot alone: <Key c={1}>auto</Key>, <Key c={2}>teleop</Key> and <Key c={3}>endgame</Key>.{trouble.length ? " ⚠ marks a match with trouble." : ""}</p>
        <div className="overflow-x-auto">
          <ol className="flex h-44 min-w-full list-none items-end gap-1.5 p-0">
            {s.matches.map((m) => {
              const say = `${matchName(m.key)}: ${round(m.total)} points (auto ${round(m.auto)}, teleop ${round(m.teleop)}, endgame ${round(m.end)})${m.trouble.length ? `. ${m.trouble.join(", ")}` : ""}`;
              return (
                <li key={m.key} title={say} aria-label={say} className="flex h-full min-w-9 max-w-16 flex-1 flex-col items-center justify-end text-xs">
                  <span className="tabular-nums">{m.trouble.length ? "⚠ " : ""}{Math.round(m.total)}</span>
                  <span className="flex w-6 flex-col-reverse gap-[2px] overflow-hidden rounded-t" style={{ height: `${(m.total / top) * 75}%`, minHeight: 2 }}>{([[m.auto, 1], [m.teleop, 2], [m.end, 3]] as const).filter(([v]) => v > 0).map(([v, c]) => <span key={c} style={{ flexGrow: v, background: `var(--c-${c})` }} />)}</span>
                  <span className={`mt-1 whitespace-nowrap ${muted}`}>{matchName(m.key).replace("Match ", "M").replace("Playoff ", "P").replace("Practice ", "Pr")}</span>
                </li>
              );
            })}
          </ol>
        </div>
        {trouble.length > 0 && <ul className="mb-0 mt-3 list-none p-0 text-sm">{trouble.map((m) => <li key={m.key}>⚠ <b>{matchName(m.key)}</b>: {m.trouble.join(", ")}</li>)}</ul>}
      </section>
      <section aria-label="In matches">
        <h2 className={heading}>In matches</h2>
        <div className={`${card} mt-2 grid gap-4 p-4`}>
          {s.groups.map((g) => (
            <div key={g.title}><h3 className="mb-1 font-display text-base font-bold text-[color:var(--p-text)]">{g.title}</h3>
              <dl className="mb-0 text-sm">{g.lines.map((l) => <div key={l.label} className="flex flex-wrap items-baseline gap-x-3 border-b border-[color:var(--p-border)] py-1 last:border-0"><dt className={`min-w-0 flex-1 basis-40 ${muted}`}>{l.label}</dt><dd className="m-0"><b>{l.value}</b>{l.detail && <span className={muted}> · {l.detail}</span>}</dd></div>)}</dl>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

const Key = ({ c, children }: { c: number; children: React.ReactNode }) => <span className="whitespace-nowrap"><span aria-hidden className="mr-1 inline-block size-2.5 rounded-[3px]" style={{ background: `var(--c-${c})` }} />{children}</span>;
