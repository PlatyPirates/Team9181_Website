"use client";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import type { Entry } from "@/lib/scouting";
import { entryTitle } from "@/lib/scouting";
import { Form } from "./_components/Form";
import { PhotoPage } from "./_components/Photo";
import { ScoutProvider, useScout } from "./_components/state";
import { StrategyHost, StrategyTab } from "./_components/Strategy";
import { CollectTab, DeviceTab, MatchTab, PitTab, SendTab } from "./_components/Tabs";
import { Btn, field, muted, Note, Pill, useTheme } from "./_components/ui";

const Shell = ({ children }: { children: React.ReactNode }) => <div data-portal-theme={useTheme()} className="portal-root min-h-[100dvh] bg-[color:var(--p-bg)] pb-[env(safe-area-inset-bottom)] text-[color:var(--p-text)]">{children}</div>;

const never = () => () => {};
export function ScoutApp() {
  // The page is built ahead of time; everything it shows comes from this device.
  const here = useSyncExternalStore(never, () => true, () => false);
  const wait = <p className="p-8 text-center text-lg">Opening Scouting…</p>;
  return <Shell>{here ? <ScoutProvider loading={wait}><StrategyHost><App /></StrategyHost></ScoutProvider> : wait}</Shell>;
}

type Tab = "match" | "pit" | "send" | "collect" | "strategy" | "device";

function App() {
  const s = useScout();
  const [tab, setTab] = useState<Tab>("match");
  const [first, setFirst] = useState<string | null>(null);
  const [photo, setPhoto] = useState(() => { const q = new URLSearchParams(window.location.search); const t = Number(q.get("photo")), e = q.get("event"); return t && e ? { team: t, event: e } : null; });

  if (!s.who) return <Welcome back={photo ? window.location.search : ""} />;
  if (photo && s.who.mode === "member") return <><Head /><PhotoPage {...photo} onDone={() => { window.history.replaceState(null, "", "/scout"); setPhoto(null); }} /></>;

  const pack = s.bundle?.pack?.data;
  
  const finished = (e: Entry | null) => {
    window.scrollTo(0, 0);
    s.setOpen(false);
    if (!e) return;
    // Straight to the code: with no signal that's the next thing to do. Online it sends itself.
    setTab("send"); setFirst(e.id);
    if (navigator.onLine) s.sync();
  };
  if (s.draft && pack && s.open) return <Form d={s.draft!} pack={pack} onDone={finished} />;

  const waiting = s.kept.filter((k) => k.state === "waiting").length;
  const tabs: [Tab, string, string][] = [["match", "Match", "▶"], ["pit", "Pits", "⚒"], ["send", "Send", "⇪"], ...(s.who.mode === "member" ? [["collect", "Collect", "⌗"] as [Tab, string, string]] : []), ...(s.who.mode === "member" && s.who.perms.includes("see_data") ? [["strategy", "Strategy", "◴"] as [Tab, string, string]] : []), ["device", "Device", "⚙"]];
  return (
    <div className="pb-24">
      <Head />
      {s.problem?.signIn && (
        <div className="p-4 pb-0"><Note bad>{s.problem.text} Your entries are safe on this device.{" "}
          {s.who.mode === "member" ? <a className="font-bold underline" href="/portal/login?next=/scout">Sign in</a> : "Pair it again under Device."}</Note>
        </div>
      )}
      {s.draft && pack && (
        <div className="mx-auto max-w-3xl p-4 pb-0 sm:px-6"><Btn main className="min-h-[68px] w-full" onClick={() => s.setOpen(true)}>Continue {entryTitle(s.draft)}</Btn></div>
      )}
      {!s.bundle || !pack ? tab !== "device" && (
        <div className="mx-auto max-w-3xl p-4 sm:p-6"><Note>{s.busy ? "Getting the event…" : s.bundle ? "This event has no published season pack yet. A Lead picks one in the portal, under Competition → Admin → Events." : s.online ? "No event is set up yet. Someone who runs events adds it in the portal, under Competition → Admin → Events." : "This device needs to go online once to get the event, or scan it from another device under Device."}</Note></div>
      ) : tab === "strategy" ? <StrategyTab /> : tab === "match" ? <MatchTab /> : tab === "pit" ? <PitTab />
        : tab === "send" ? <SendTab first={first} onShown={() => setFirst(null)} /> : null}
      {tab === "collect" && <CollectTab />}
      {tab === "device" && <DeviceTab />}
      <nav aria-label="Scouting" className="portal-surface fixed inset-x-0 bottom-0 z-30 mx-auto flex max-w-[1200px] gap-1 rounded-t-3xl border border-b-0 border-[color:var(--p-border)] bg-[color:var(--p-surface)] px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] shadow-[0_-4px_18px_rgba(0,0,0,0.14)]">
        {tabs.map(([k, label, icon]) => (
          <button key={k} type="button" aria-current={tab === k ? "page" : undefined} onClick={() => { setTab(k); setFirst(null); window.scrollTo(0, 0); }}
            className={`relative min-h-[58px] min-w-0 flex-1 touch-manipulation overflow-hidden rounded-2xl text-[11px] min-[360px]:text-xs min-[420px]:text-sm font-semibold transition-colors ${tab === k ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-accent)]"}`}>
            <span aria-hidden className="block text-xl leading-none">{icon}</span>{label}
            {k === "send" && waiting > 0 && <span className="absolute left-1/2 top-1 ml-3 rounded-full bg-[#b91c1c] px-1.5 text-xs text-white">{waiting}</span>}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Head() {
  const { bundle, online, problem, kept } = useScout();
  const waiting = kept.filter((k) => k.state === "waiting").length;
  const off = !online || !!problem;
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--p-border)] bg-[#3f0f1a] px-4 py-3 text-[#fffdf8] sm:px-6">
      <span className="font-display text-xl font-bold">Scouting</span>
      <span className="min-w-0 flex-1 truncate text-sm opacity-85">{bundle?.event.name}</span>
      <Pill tone={off ? "gold" : "green"}>{off ? "Offline" : "Online"}{waiting ? ` · ${waiting} to hand off` : ""}</Pill>
    </header>
  );
}

function Welcome({ back }: { back: string }) {
  const { pair, online, problem } = useScout();
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await pair(code); } catch (x) { setErr(x instanceof Error && x.message !== "offline" ? x.message : "Couldn't reach the portal. Check the connection and try again."); }
    setBusy(false);
  };
  return (
    <main className="mx-auto grid min-h-[100dvh] max-w-md content-center gap-5 p-6">
      <div className="text-center"><div className="font-mono text-xs uppercase tracking-[0.16em] text-[color:var(--p-accent)]">Platy Pirates 9181</div><h1 className="mb-0 mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Scouting</h1></div>
      {!online && <Note bad>Set this device up while it&apos;s online. After that it works anywhere.</Note>}
      {problem && !problem.signIn && <Note bad>{problem.text}</Note>}
      <a href={`/portal/login?next=${encodeURIComponent(`/scout${back}`)}`} className="flex min-h-[64px] items-center justify-center rounded-2xl bg-[color:var(--p-cta-bg)] text-xl font-bold !text-[color:var(--p-cta-text)] no-underline">My own phone or laptop: sign in</a>
      <form onSubmit={go} className="grid gap-3 border-t border-[color:var(--p-border-strong)] pt-5">
        <label className="text-center text-lg font-bold" htmlFor="pair">Team tablet: type its code</label>
        <input id="pair" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="off" placeholder="000000" className={`${field} text-center font-mono text-3xl tracking-[0.35em]`} />
        <Btn type="submit" disabled={busy || code.length !== 6}>{busy ? "Pairing…" : "Pair this tablet"}</Btn>
        {err && <Note bad>{err}</Note>}
        <p className={`mb-0 text-center ${muted}`}>A Lead gets the code in the portal, under Competition → Admin → Tablets.</p>
      </form>
    </main>
  );
}
