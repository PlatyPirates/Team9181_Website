"use client";
// For whoever runs the event: where our counts and the official scores disagree, robots two scouts saw differently,
// and scores nobody has published yet.
import Link from "next/link";
import { useMemo, useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { matchName } from "@/lib/scouting";
import { eventSums, type Strategy } from "@/lib/scouting-metrics";
import { btnGhost, card, inputBase, lbl, muted } from "./ui";
import { useSave } from "./shell";
import { useStrategy } from "./Strategy";

const round = Math.round;
export function Checks({ event }: { event: string }) {
  const { s, err, reload } = useStrategy(event);
  if (!s) return err ? <p role="alert" className="mt-5 text-[color:var(--p-error-text)]">{err}</p> : null;
  return <Body s={s} reload={reload} />;
}

function Body({ s, reload }: { s: Strategy; reload: () => Promise<void> }) {
  // Always checked against what scouts really counted, even while the official score corrects them elsewhere.
  const e = useMemo(() => eventSums({ ...s, event: { ...s.event, useOfficial: false } }), [s]), { save, busy, mark } = useSave();
  const [all, setAll] = useState(false);
  const off = e.checks.filter((c) => c.off), twice = e.twice.filter((t) => t.off), rows = all ? e.checks : off, item = "flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-[color:var(--t-row-line)] px-3.5 py-2.5 text-sm last:border-b-0";
  const open = s.matches.filter((m) => !m.score && e.checks.every((c) => c.key !== m.key || c.typed) && e.teams.some((t) => t.lines.some((l) => l.key === m.key)));
  return (
    <>
      <h2 className={`mb-1.5 mt-5 font-body ${lbl}`}>Our counts and the official scores</h2>
      <div className={card}>
        {rows.length ? <ul className="m-0 list-none p-0">{rows.map((c) => <li key={`${c.key}${c.red}`} className={item}><b className="w-20">{matchName(c.key)}</b><span className="font-semibold text-white"><span className={`rounded-full px-2 py-0.5 text-xs ${c.red ? "bg-[#b91c1c]" : "bg-[#1d4ed8]"}`}>{c.red ? "Red" : "Blue"}</span></span><span>We counted <b>{round(c.ours)}</b>, {c.typed ? "the score typed in says" : "the official score is"} <b>{round(c.official)}</b></span>{c.off && <span className="font-semibold text-[color:var(--t-late)]">{round(Math.abs(c.ours - c.official))} {c.ours > c.official ? "too many" : "missing"}</span>}<span className={`w-full ${muted}`}>{[...new Set(c.scouts)].join(", ")}</span></li>)}</ul>
          : <p className={`mb-0 p-4 text-sm ${muted}`}>{e.checks.length ? `✓ All ${e.checks.length} alliances we scouted in full are close to the score.` : "Once an alliance has all three robots scouted and a score, it's checked here."}</p>}
        <div className="flex flex-wrap items-center gap-3 border-t border-[color:var(--t-row-line)] px-3.5 py-3">
          {e.checks.length > off.length && <button type="button" className={btnGhost} onClick={() => setAll(!all)}>{all ? "Only show the ones that are off" : `Show all ${e.checks.length}`}</button>}
          <label className="flex min-w-0 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" disabled={busy} checked={s.event.useOfficial} onChange={(x) => { const on = x.target.checked; save(async () => { await rpc("sct_use_official", { p_event: s.event.id, p_on: on }); await reload(); }); }} /><span>Correct our counts with the official score <span className={muted}>(each robot keeps its share of what its alliance scored, on the dashboard, match plans and picklist)</span></span></label>{mark}
        </div>
      </div>
      {twice.length > 0 && <><h2 className={`mb-1.5 mt-5 font-body ${lbl}`}>Two scouts, different counts</h2>
        <ul className={`${card} m-0 list-none p-0`}>{twice.map((t) => <li key={`${t.key}${t.team}`} className={item}><b className="w-20">{matchName(t.key)}</b><b>{t.team}</b><span>{t.scouts.map((x) => `${x.name} ${round(x.total)}`).join(", ")}</span><Link href="/portal/scouting/data" className="ml-auto font-semibold">Entries →</Link></li>)}</ul>
        <p className={`mt-1.5 text-sm ${muted}`}>The two are averaged. To leave one out, remove it under Entries.</p></>}
      {open.length > 0 && <TypeScore s={s} open={open.map((m) => m.key)} reload={reload} />}
    </>
  );
}

function TypeScore({ s, open, reload }: { s: Strategy; open: string[]; reload: () => Promise<void> }) {
  const { save, busy, mark } = useSave(), [f, setF] = useState({ m: open.at(-1)!, r: "", b: "" }), key = open.includes(f.m) ? f.m : open.at(-1)!, had = s.matches.find((m) => m.key === key)?.typed;
  const num = (k: "r" | "b", l: string) => <input aria-label={`${l} score`} placeholder={had ? String(had[k === "r" ? 0 : 1]) : l} inputMode="numeric" className={`${inputBase} w-20`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, "").slice(0, 4) })} />;
  return (
    <><h2 className={`mb-1.5 mt-5 font-body ${lbl}`}>Matches with no official score</h2>
      <form className={`${card} flex flex-wrap items-center gap-2 p-4`} onSubmit={async (e) => { e.preventDefault(); await save(async () => { await rpc("sct_score_type", { p_event: s.event.id, p_match: key, p_red: Number(f.r), p_blue: Number(f.b) }); await reload(); }); setF({ m: key, r: "", b: "" }); }}>
        <select aria-label="Match" className={inputBase} value={key} onChange={(e) => setF({ m: e.target.value, r: "", b: "" })}>{open.map((k) => <option key={k} value={k}>{matchName(k)}{s.matches.find((m) => m.key === k)?.typed ? " ✓" : ""}</option>)}</select>{num("r", "Red")}{num("b", "Blue")}
        <button className={btnGhost} disabled={busy || !f.r || !f.b}>Save score</button>{mark}
        <p className={`mb-0 w-full text-sm ${muted}`}>Type what the screen showed. If an official score comes in later, it takes over.</p></form></>
  );
}
