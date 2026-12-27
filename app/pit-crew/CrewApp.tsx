"use client";
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import InstallHint, { keepPairing } from "@/components/InstallHint";
import { Btn, box, field, head, muted, Note, pickTheme, useTheme } from "@/app/scout/_components/ui";
import { PORTAL_THEMES } from "@/lib/portal-theme";
import { colorOf, isRed } from "@/lib/match-day";
import { pitTime } from "@/lib/pit-crew";
import { ProblemForm } from "./_components/ProblemForm";
import { MyReports, ProblemsTab } from "./_components/Problems";
import { BatteriesTab, ChecklistTab, HistoryTab, MatchesTab } from "./_components/Tabs";
import { CrewProvider, useCrew } from "./_components/state";

const never = () => () => {};
const page = "mx-auto grid max-w-3xl grid-cols-1 gap-4 p-4 sm:p-6";

export function CrewApp() {
  // The page is built ahead of time; everything it shows comes from this device.
  const here = useSyncExternalStore(never, () => true, () => false);
  const wait = <p className="p-8 text-center text-lg">Opening Pit Crew…</p>;
  return (
    <div data-portal-theme={useTheme()} className="portal-root min-h-[100dvh] bg-[color:var(--p-bg)] text-[color:var(--p-text)]">
      {here ? <CrewProvider loading={wait} Welcome={Welcome}><App /></CrewProvider> : wait}
    </div>
  );
}

function Welcome({ pair, problem }: { pair: (code: string) => Promise<void>; problem: string | null }) {
  const [code, setCode] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await pair(code); keepPairing(); } catch (x) { setErr(x instanceof Error && x.message !== "offline" ? x.message : "Couldn't reach the portal. Check the connection and try again."); }
    setBusy(false);
  };
  // A link to the report form still opens it after signing in.
  const next = encodeURIComponent(`/pit-crew${window.location.search}`);
  return (
    <main className="mx-auto grid max-w-md gap-4 p-4 pt-10 sm:p-6 sm:pt-16">
      <h1 className="mb-0 font-display text-3xl font-extrabold !text-[color:var(--p-text)]">Pit Crew</h1>
      {problem && <Note bad>{problem}</Note>}
      <a href={`/portal/login?next=${next}`} className="grid min-h-[56px] place-items-center rounded-2xl bg-[color:var(--p-cta-bg)] px-4 text-lg font-bold text-[color:var(--p-cta-text)]! no-underline">Sign in</a>
      <form onSubmit={go} className={`${box} grid gap-3`}>
        <h2 className={head}>Shared tablet</h2>
        <p className={`mb-0 ${muted}`}>Type the 6-digit code from Competition → Pit screen, so nobody has to sign in on it.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" aria-label="Pairing code" placeholder="000000" className={`${field} text-center font-mono !text-3xl tracking-[0.25em]`} />
        {err && <Note bad>{err}</Note>}
        <Btn type="submit" disabled={busy || code.length !== 6}>{busy ? "Pairing…" : "Pair this tablet"}</Btn>
        <InstallHint />
      </form>
    </main>
  );
}

type Tab = "problems" | "checklist" | "batteries" | "matches" | "history";
const TABS: [Tab, string, string][] = [["problems", "Robot", "🔧"], ["checklist", "Checklist", "☑"], ["batteries", "Batteries", "🔋"], ["matches", "Matches", "▶"], ["history", "History", "↺"]];

function App() {
  const { crew } = useCrew();
  const [tab, setTab] = useState<Tab>("problems");
  const [start] = useState(() => new URLSearchParams(window.location.search).has("report"));
  if (!crew.can.view) return <><Head /><Mini start={start} /></>;
  const waiting = crew.can.approve ? crew.problems?.filter((p) => p.status === "waiting").length ?? 0 : 0;
  return (
    <div className="pb-[calc(6rem+env(safe-area-inset-bottom))]">
      <Head />
      <main className={page}>
        <Trouble />
        {tab === "problems" ? <ProblemsTab start={start} /> : tab === "checklist" ? <ChecklistTab /> : tab === "batteries" ? <BatteriesTab /> : tab === "matches" ? <><MatchesTab /><Device /></> : <HistoryTab />}
      </main>
      <nav aria-label="Pit Crew" className="portal-surface fixed inset-x-0 bottom-0 z-30 mx-auto grid max-w-3xl grid-cols-5 gap-1 rounded-t-3xl border border-b-0 border-[color:var(--p-border)] bg-[color:var(--p-surface)] px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">
        {TABS.map(([k, label, icon]) => (
          <button key={k} type="button" aria-current={tab === k ? "page" : undefined} onClick={() => { setTab(k); window.scrollTo(0, 0); }}
            className={`relative min-h-[58px] min-w-0 touch-manipulation overflow-hidden rounded-2xl text-[11px] font-semibold min-[360px]:text-xs min-[420px]:text-sm ${tab === k ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : ""}`}>
            <span aria-hidden className="block text-xl leading-none">{icon}</span>{label}
            {k === "problems" && waiting > 0 && <span className="absolute left-1/2 top-1 ml-3 rounded-full bg-[#b91c1c] px-1.5 text-xs text-white">{waiting}<span className="sr-only"> to check</span></span>}
          </button>
        ))}
      </nav>
    </div>
  );
}

/** Always on top: which match is next, our color, and how long the robot can stay in the pit. */
function Head() {
  const { crew, next, now, online, waiting } = useCrew();
  const time = pitTime(next, now);
  return (
    <header className="sticky top-0 z-20 text-white" style={{ background: next ? colorOf(next) : "#3f0f1a" }}>
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:px-6">
        <div className="min-w-0 flex-1">
          <h1 className="mb-0 truncate font-display text-xl font-bold leading-tight !text-white">{next ? `${next.name} · ${isRed(next) ? "Red" : "Blue"}` : "Pit Crew"}</h1>
          {!online || waiting > 0 ? <p className="mb-0"><span className="inline-block rounded-full bg-[#c9a24b] px-2 text-sm font-bold text-[#3f0f1a]">{online ? "Sending" : "Offline"}{waiting ? ` · ${waiting} to send` : ""}</span></p>
          : <p className="mb-0 truncate text-sm">{next ? "Pit Crew" : crew.event?.name ?? "No event right now"}{crew.can.view ? "" : " · View only"}</p>}
        </div>
        {time && <div className="text-right leading-tight"><div className={`text-xl font-extrabold tabular-nums ${time.tone === "calm" ? "" : "rounded-lg bg-[#ffcf33] px-2 text-[#1f1503]"}`}>{time.text}</div>{time.tone !== "now" && <div className="text-sm">until {next?.queue ? "queue" : "match"}</div>}</div>}
      </div>
    </header>
  );
}

/** What didn't send, and why. */
function Trouble() {
  const { problem, failed, drop, token, forget } = useCrew();
  return (
    <>
      {problem && <Note bad>{problem.text} {problem.signIn && "What you added is safe on this device. "}{problem.signIn && (token ? <button type="button" className="font-bold underline" onClick={forget}>Pair again</button> : <a className="font-bold underline" href="/portal/login?next=/pit-crew">Sign in</a>)}</Note>}
      {failed.map((f) => <div key={f.id} role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-3 text-[color:var(--p-error-text)]"><span className="min-w-0 flex-1 basis-48 break-words"><b>{f.what}</b> wasn&apos;t saved. {f.err}</span><Btn className="!min-h-[44px]" onClick={() => drop(f.id)}>OK</Btn></div>)}
    </>
  );
}

/** For members without See Pit Crew: the small pit screen, and a way to report what they saw. */
function Mini({ start }: { start: boolean }) {
  const { token } = useCrew();
  const [form, setForm] = useState(start), [sent, setSent] = useState(false);
  if (form) return <main className={page}><Trouble /><section className={box}><h2 className={head}>Report a robot problem</h2><p className={`mb-4 ${muted}`}>Did you see something go wrong on the field? The pit crew checks it before it goes on their list.</p><ProblemForm onDone={() => { setForm(false); setSent(true); window.scrollTo(0, 0); }} onCancel={() => setForm(false)} /></section></main>;
  return (
    <main className={page}>
      <Trouble />
      {sent && <Note>✓ Thanks. The pit crew will check it.</Note>}
      {!token && <Btn main className="w-full" onClick={() => { setSent(false); setForm(true); }}>Report a robot problem</Btn>}
      <MatchesTab />
      <MyReports />
      <Device />
    </main>
  );
}

const THEME_NAME: Record<(typeof PORTAL_THEMES)[number], string> = { parchment: "Light", heritage: "Heritage", dark: "Dark" };
function Device(): ReactNode {
  const { crew, token, offline, forget } = useCrew();
  const theme = useTheme();
  return (
    <section className={`${box} grid gap-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><b>{crew.me}</b><div className="flex flex-wrap gap-2">{PORTAL_THEMES.map((t) => <Btn key={t} on={theme === t} className="!min-h-[44px] !px-3 text-sm" onClick={() => pickTheme(t)}>{THEME_NAME[t]}</Btn>)}</div></div>
      <p className={`mb-0 text-sm ${muted}`}>{offline?.app === "yes" ? "✓ This page also opens with no connection." : offline?.app === "old" ? "There's a new version. Close this page and open it again." : "This page needs a connection to open. Once it's open, what you add is saved here and sent later."}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
        {crew.can.pit && (crew.can.view || token) && <a href="/pit" className="underline">Full pit screen</a>}{!token && <a href="/portal" className="underline">Back to the portal</a>}
        {token && <button type="button" className="underline" onClick={() => { if (window.confirm("Unpair this tablet? It needs a new code after this.")) forget(); }}>Unpair this tablet</button>}
      </div>
    </section>
  );
}
