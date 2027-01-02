"use client";
// My Dashboard and the Team Dashboard. Everything is read from and saved to Supabase by the browser; see lib/dashboard-client.ts.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { alertPart, errMsg, publishTeam, rpc, saveMine, sendAlerts, usePage, usePing } from "@/lib/dashboard-client";
import {
  addItem, arrange, dayStarter, keysOf, layoutOf, MAX_WIDGETS, PHONE_STRUCTURES, places, POLLS_CHANGED, PREFS, settle, showsFor, SIZES, starter, STRUCTURES, teamLayout, teamPages, titleOf, withPlaces,
  type Button, type Cfg, type Item, type Loaded, type Prefs, type Size, type TimerValue, type WidgetType,
} from "@/lib/dashboard";
import { Confirm, Sheet, Toaster, btnGhost, btnSmall, errorBox, hintBox, muted, toast } from "@/app/portal/inventory/_components/ui";
import { box, h1Cls, Seg, solidBtn } from "@/components/portal/look";
import { celebratePunch, type PunchAnswer } from "@/lib/celebrate";
import { pingOfficial } from "@/lib/official-ping";
import type { Day } from "@/lib/match-day";
import { DashProvider, type Ask, type DashCtx } from "./ctx";
import Frame from "./Frame";
import Grid from "./Grid";
import PollBar from "@/components/PollBar";
import PortalIcon from "@/components/PortalIcon";
import { PastPolls } from "./PollSheets";
import { PollSheet } from "./PollEdit";
import { dropPollPics } from "../poll-actions";
import { CountStrip, LiveDay, usesLive } from "./live";
import { AskHelp, Builder, freshIds, Library, NewPoll, NewShout, QuickTask, Tvs, Versions, WidgetSettings } from "./sheets";

const serverNow = (skew: number) => new Date(Date.now() + skew);
const PHONE = "(max-width: 767px)";
const usePhone = () => useSyncExternalStore((f) => { const m = window.matchMedia(PHONE); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => window.matchMedia(PHONE).matches, () => false);
/** Kinds that say nothing until they're set up, so adding one opens its settings. */
const ASK_FIRST = new Set<WidgetType>(["cd", "btns", "todo", "news", "timer"]);
const ROLES: Record<string, [string, string]> = {
  parent: ["parent", "parents"], student: ["student", "students"], student_leader: ["Sub-Team Lead", "Sub-Team Leads"], team_captain: ["Team Captain", "Team Captains"], mentor: ["mentor", "mentors"], mentor_business: ["business mentor", "business mentors"],
  lead: ["Lead", "Leads"], lead_finance: ["Finance Lead", "Finance Leads"], team_admin: ["Team Admin", "Team Admins"],
};

export default function Dashboard({ me, shown, onBusy }: { /** Whose it is. */ me: string; shown: boolean; onBusy: (busy: boolean) => void }) {
  const [tab, setTab] = useState<"mine" | "team">(() => (window.location.hash === "#team" ? "team" : "mine"));
  const [seen, setSeen] = useState({ mine: tab === "mine", team: tab === "team" });
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [canTeam, setCanTeam] = useState<boolean | null>(null);
  const [busy, setBusy] = useState({ mine: false, team: false });
  const [bump, setBump] = useState(0);
  useEffect(() => { onBusy(busy[tab]); }, [busy, tab, onBusy]);
  // #team in the address, so the team page can be linked to and stays after a reload.
  useEffect(() => {
    if (!shown || window.location.pathname !== "/portal/dashboard") return;
    const want = tab === "team" ? "#team" : "";
    if (window.location.hash !== want) window.history.replaceState(null, "", `/portal/dashboard${want}`);
  }, [shown, tab]);
  useEffect(() => {
    const f = () => { if (window.location.pathname === "/portal/dashboard") { const t = window.location.hash === "#team" ? "team" : "mine"; setTab(t); setSeen((s) => ({ ...s, [t]: true })); } };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  const pick = (t: "mine" | "team") => { setTab(t); setSeen((s) => ({ ...s, [t]: true })); };
  const savePrefs = useCallback((p: Partial<Prefs>, from: Prefs) => {
    setPrefs({ ...from, ...p });
    rpc("dash_prefs_save", { p }).catch((e) => toast({ text: errMsg(e), bad: true }));
  }, []);
  const mineBusy = useCallback((b: boolean) => setBusy((x) => (x.mine === b ? x : { ...x, mine: b })), []);
  const teamBusy = useCallback((b: boolean) => setBusy((x) => (x.team === b ? x : { ...x, team: b })), []);
  const common = { me, prefs, savePrefs, onCan: setCanTeam, onPick: pick, canTeam, onCopied: () => setBump((n) => n + 1) };
  return (
    <div className="mx-auto max-w-[1500px] px-3 pb-28 pt-5 sm:px-8 md:pb-12 xl:px-14">
      {seen.mine && <div hidden={tab !== "mine"}><Page key={`mine${bump}`} team={false} shown={shown && tab === "mine"} onBusy={mineBusy} {...common} /></div>}
      {seen.team && <div hidden={tab !== "team"}><Page team shown={shown && tab === "team"} onBusy={teamBusy} {...common} /></div>}
      {shown && <Toaster />}
    </div>
  );
}

/** The two dashboards by name, side by side in the middle of the page, with the one you're on filled in. */
function Flip({ team, onPick }: { team: boolean; onPick: (t: "mine" | "team") => void }) {
  return (
    <div className="flex w-full justify-center @min-[1180px]:col-start-2 @min-[1180px]:w-auto">
      <div role="group" aria-label="Which dashboard" className="portal-surface grid w-full max-w-[480px] grid-cols-2 gap-1 rounded-2xl border-2 border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-1 shadow-sm">
        {([["mine", "My Dashboard", "profile"], ["team", "Team Dashboard", "roster"]] as const).map(([k, name, icon]) => {
          const on = team === (k === "team");
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => onPick(k)}
              className={`flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-1.5 py-2.5 font-display text-[clamp(12.5px,3.9vw,20px)] font-extrabold leading-tight sm:gap-2.5 sm:px-5 ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)] shadow" : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"}`}>
              <PortalIcon name={icon} className="size-[1.1em] shrink-0" />{name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** `on`: whether the event day page comes up by itself. */
type Draft = { main?: Item[]; day?: Item[]; on?: boolean };
type Open = { k: "add" } | { k: "new"; item: Item } | { k: "set"; item: Item } | { k: "build"; item?: Item } | { k: "layout" | "reset" | "discard" | "versions" | "task" | "help" | "tv" } | Ask | null;

function Page({ me, team, shown, prefs: chosen, savePrefs, onBusy, onCan, onPick, canTeam, onCopied }: {
  me: string; team: boolean; shown: boolean; prefs: Prefs | null; savePrefs: (p: Partial<Prefs>, from: Prefs) => void; onBusy: (b: boolean) => void;
  onCan: (v: boolean) => void; onPick: (t: "mine" | "team") => void; canTeam: boolean | null; onCopied: () => void;
}) {
  const { page, setPage, error, load, need } = usePage(team, shown, me);
  const phone = usePhone();
  const [editing, setEditing] = useState(false);
  /** Changes not saved yet. On your own page they save by themselves a moment later; the team's wait for Publish. */
  const [local, setLocal] = useState<Draft | null>(null);
  const [past, setPast] = useState<(Draft | null)[]>([]);
  /** The team's event day page or its every day one. Null: whichever today calls for. */
  const [side, setSide] = useState<"main" | "day" | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [tables, setTables] = useState<Record<string, boolean>>({});
  const [working, setWorking] = useState(false);
  const base = useRef(0);

  const prefs = chosen ?? page?.prefs ?? PREFS, size: Size = phone ? prefs.size_phone : prefs.size_wide;
  const ok = useMemo(() => new Set(page?.ok ?? []), [page?.ok]);
  const role = page?.role ?? "", layout = page?.page?.layout, pages = useMemo(() => teamPages(layout), [layout]), saved = pages.main, fresh = !!page && !saved;
  const first = useMemo(() => starter(team, role, ok), [team, role, ok]), firstDay = useMemo(() => dayStarter(ok), [ok]);
  const event = page?.event ?? null, auto = local?.on ?? pages.on, which = !team ? "main" : side ?? (event?.today && auto ? "day" : "main");
  const main = local?.main ?? saved ?? first, all = which === "day" ? local?.day ?? pages.day ?? firstDay : main;
  const items = useMemo(() => (editing ? all : all.filter((i) => showsFor(i, ok))), [all, editing, ok]);
  const at = useMemo(() => places(items, phone, size), [items, phone, size]);
  const canEdit = !team || !!page?.can.edit;

  const busy = editing || open !== null;
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  const view = page?.can.view;
  useEffect(() => { if (view !== undefined) onCan(view); }, [view, onCan]);
  // Data for a page that isn't saved yet, or a widget just added.
  const missing = JSON.stringify(layoutOf(all).keys);
  useEffect(() => { if (page) need(JSON.parse(missing) as string[]); }, [missing, !!page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 1800); return () => clearTimeout(t); }, [flash]);

  // ---------------------------------------------------------------- saving
  const latest = useRef<{ items: Item[]; was: string } | null>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), chain = useRef<Promise<unknown>>(Promise.resolve());
  const putSaved = useCallback((list: Item[], id?: string, version?: number) => setPage((p) => p && { ...p, page: {
    ...(p.page ?? { at: new Date().toISOString(), by: null, lock: null, version: 0, id: "" }), ...(id ? { id } : {}), ...(version ? { version } : {}), layout: layoutOf(list) } }), [setPage]);
  /** Writes your page now. One at a time, so an older save can't land after a newer one. */
  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    const run = chain.current.then(async () => {
      const w = latest.current;
      if (!w) return true;
      latest.current = null;
      try {
        const id = await saveMine(w.items);
        putSaved(w.items, id);
        if (alertPart(w.items) !== w.was) sendAlerts();
        if (!latest.current) setLocal((l) => (l?.main === w.items ? null : l));
        return true;
      } catch (e) {
        latest.current ??= w;
        toast({ text: `Not saved: ${errMsg(e)}`, bad: true });
        return false;
      }
    });
    chain.current = run;
    return run;
  }, [putSaved]);
  useEffect(() => {
    if (team) return;
    const f = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", f);
    return () => { document.removeEventListener("visibilitychange", f); flush(); };
  }, [team, flush]);

  /** Still showing the copy from this device. Saving on top of it could undo what was changed somewhere else. */
  const tooSoon = () => { if (page?.old) toast({ text: error ? "Not saved: your dashboard couldn't be updated yet." : "One moment, your dashboard is still updating.", bad: true }); return !!page?.old; };
  const change = (next: Item[], undoable = true) => {
    if (tooSoon()) return;
    if (undoable) setPast((p) => [...p.slice(-40), local]);
    setLocal((l) => ({ ...l, [which]: next }));
    if (team) return;
    queue(next);
  };
  const queue = (next: Item[]) => {
    latest.current = { items: next, was: latest.current?.was ?? alertPart(saved ?? []) };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 800);
  };
  const undo = () => { if (!past.length) return; const last = past.at(-1) ?? null; setPast((p) => p.slice(0, -1)); setLocal(last); if (!team) queue(last?.main ?? saved ?? first); };

  // ---------------------------------------------------------------- the team page: one editor at a time
  const startEdit = async () => {
    if (!team) { setEditing(true); return; }
    setWorking(true);
    try {
      const r = await rpc<{ ok: boolean; version?: number; name?: string; quiet?: number }>("dash_lock");
      if (!r.ok) toast({ text: `${r.name} is editing this page${r.quiet ? `, last active ${r.quiet} min ago` : ""}. You can take over 10 minutes after they stop.`, bad: true });
      else {
        // Someone may have published since this page was opened.
        if (r.version !== page?.page?.version) await load();
        base.current = r.version ?? 0;
        setPast([]); setEditing(true);
      }
    } catch (e) { toast({ text: errMsg(e), bad: true }); }
    setWorking(false);
  };
  useEffect(() => {
    if (!team || !editing) return;
    const beat = setInterval(() => { rpc<{ ok: boolean; name?: string }>("dash_lock").then((r) => { if (!r.ok) toast({ text: `${r.name} took over editing. Copy anything you need before you discard.`, bad: true }); }).catch(() => {}); }, 120_000);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => { clearInterval(beat); window.removeEventListener("beforeunload", warn); rpc("dash_lock", { p_off: true }).catch(() => {}); };
  }, [team, editing]);
  const publish = async () => {
    setWorking(true);
    try {
      const next = { main, day: local?.day ?? pages.day, on: auto }, v = await publishTeam(next, base.current);
      setPage((p) => p && { ...p, page: { ...(p.page ?? { at: "", by: null, lock: null, id: "" }), version: v, layout: teamLayout(next) } });
      sendAlerts();
      setLocal(null); setPast([]); setEditing(false);
      toast({ text: "Published. Everyone sees it now." });
    } catch (e) { toast({ text: errMsg(e), bad: true }); }
    setWorking(false);
  };
  const done = async () => { if (await flush()) { setEditing(false); setPast([]); } };

  // ---------------------------------------------------------------- using widgets
  const put = useCallback(async (w: string, k: string, v: unknown): Promise<boolean> => {
    if (page?.old) { toast({ text: "One moment, your dashboard is still updating.", bad: true }); return false; }
    setPage((p) => p && { ...p, state: [...p.state.filter((s) => s.w !== w || s.k !== k), ...(v === null ? [] : [{ w, k, v }])] });
    try {
      // Ticks belong to a saved page, so a starting page is saved the first time it's used.
      if (!team) { if (!saved && !latest.current) latest.current = { items: main, was: alertPart([]) }; if (latest.current && !(await flush())) return false; }
      await rpc("dash_state_set", { p_team: team, p_widget: w, p_key: k, p_value: v });
      if (k.startsWith("t:")) sendAlerts();
      return true;
    } catch (e) { toast({ text: errMsg(e), bad: true }); load(); return false; }
  }, [team, saved, main, flush, load, setPage, page?.old]);

  const again = async (keys: string[]) => { const have = page?.data ?? {}; await need(keys.filter((k) => k in have), true); };
  // A vote from the bar at the top shows in the widget right away.
  const polls = useRef(() => {});
  useEffect(() => { polls.current = () => { if (shown) again(["polls"]); }; });
  useEffect(() => { const f = () => polls.current(); window.addEventListener(POLLS_CHANGED, f); return () => window.removeEventListener(POLLS_CHANGED, f); }, []);
  const taskKeys = () => Object.keys(page?.data ?? {}).filter((k) => /^(wait|boards|help)$|^num\|.*(tasks|help)|^chart\|.*tasks/.test(k));
  // Scouts and scores: asked for again at most every 10 seconds, and only what's on the page.
  const [scouted, setScouted] = useState(0), comp = useRef<{ at: number; t?: ReturnType<typeof setTimeout> }>({ at: 0 }), refresh = useRef(() => {});
  useEffect(() => { refresh.current = () => { comp.current.at = Date.now(); setScouted((n) => n + 1); need(Object.keys(page?.data ?? {}).filter((k) => /^(match|sofar|scouted|batteries|scouting_data)$|^chart\|our_scores|^num\|batteries/.test(k)), true); }; });
  const compOn = shown && items.some((i) => layoutOf([i]).keys.some((k) => /^(match|sofar|scouted|batteries|scouting_data)$|our_scores|batteries_ready/.test(k)));
  usePing("scouting", compOn, () => { const c = comp.current; c.t ??= setTimeout(() => { c.t = undefined; if (document.visibilityState === "visible") refresh.current(); }, Math.max(400, c.at + 10_000 - Date.now())); });
  useEffect(() => { const c = comp.current; return () => { clearTimeout(c.t); c.t = undefined; }; }, []);
  useEffect(() => { if (!compOn || !event?.code) return; const go = () => pingOfficial(event); go(); const t = setInterval(go, 150_000); return () => clearInterval(t); }, [compOn, event]);
  const day = ((page?.data.match ?? page?.data.batteries) as { day?: Day | null } | null | undefined)?.day ?? null;
  const ctx: DashCtx = {
    team, runs: canEdit, editing, tv: false, event, canPoll: !!page?.can.edit, scouted, ask: (a) => setOpen(a), sound: prefs.sound, skew: page?.skew ?? 0, data: page?.data ?? {}, ok,
    state: useMemo(() => new Map((page?.state ?? []).map((s) => [`${s.w}|${s.k}`, s.v])), [page?.state]),
    put, again,
    patch: (id, cfg) => change(all.map((i) => (i.id === id ? { ...i, cfg: { ...i.cfg, ...cfg } } : i)), false),
    tickTask: async (id, on) => {
      try {
        const how = await rpc<string>("dash_task_tick", { p_task: id, p_on: on });
        fetch("/api/tasks/notify", { method: "POST", keepalive: true }).catch(() => {});
        need(taskKeys(), true);
        return how;
      } catch (e) { toast({ text: errMsg(e), bad: true }); return null; }
    },
    press: async (b: Button, item: Item) => {
      if (b.do === "task" || b.do === "help") { setOpen({ k: b.do }); return; }
      if (b.do === "timer") {
        const t = item.cfg.blocks?.find((x) => x.type === "timer");
        if (!t) { toast({ text: "Add a timer to this widget first.", bad: true }); return; }
        if (!canEdit) { toast({ text: "Only people who edit this page can start its timer.", bad: true }); return; }
        const now = serverNow(page?.skew ?? 0), cur = page?.state.find((s) => s.w === item.id && s.k === `t:${t.id}`)?.v as TimerValue | undefined;
        if (cur?.end || cur?.from) { toast({ text: "It's already running." }); return; }
        put(item.id, `t:${t.id}`, t.mode === "up" ? { from: now.toISOString(), base: cur?.base ?? 0 } : { end: new Date(now.getTime() + (cur?.left ?? t.secs ?? 600) * 1000).toISOString() });
        return;
      }
      if (b.do === "checkin") {
        const m = page?.data.meet as { open?: { at: string } | null } | null | undefined;
        try {
          const r = await rpc<PunchAnswer>("att_check", { p_action: m?.open ? "out" : "in", p_online: false });
          celebratePunch(m?.open ? "out" : "in", r);
          toast({ text: m?.open ? "Checked out." : r.kind === "tracked" ? "No meeting right now, so your hours are being tracked. Press again to stop." : `You're checked in${r.meeting ? ` to ${r.meeting}` : ""}.` });
          await need(["meet"], true); again(["hours", "deck"]);
        } catch (e) { toast({ text: errMsg(e), bad: true }); }
      }
    },
  };
  const copy = async (item: Item) => {
    try {
      const r = await rpc<Loaded>("dash_open", { p_team: false });
      const mine = r.page?.layout?.items ?? starter(false, r.role, new Set(r.ok ?? []));
      if (mine.length >= MAX_WIDGETS) throw new Error(`Your page already has ${MAX_WIDGETS} widgets.`);
      const cfg = item.type === "custom" ? { ...freshIds(item.cfg), alert: null } : item.cfg;
      await saveMine(addItem(mine, item.type, cfg, phone ? prefs.size_phone : prefs.size_wide));
      onCopied();
      toast({ text: `${titleOf(item)} is on your dashboard too.` });
    } catch (e) { toast({ text: errMsg(e), bad: true }); }
  };

  // ---------------------------------------------------------------- arranging
  const add = (type: WidgetType, cfg: Cfg) => {
    const next = addItem(all, type, cfg, size), n = next.at(-1)!;
    if (ASK_FIRST.has(type)) { setOpen({ k: "new", item: n }); return; }
    change(next); setOpen(null); setFlash(n.id);
  };
  const setCfg = (id: string, cfg: Cfg) => change(all.map((i) => (i.id === id ? { ...i, cfg } : i)));
  const remove = (id: string) => { change(all.filter((i) => i.id !== id)); setOpen(null); };
  const sort = (cols: number[]) => { change(withPlaces(all, settle(arrange(at, cols)), phone)); setOpen(null); };

  // ---------------------------------------------------------------- drawing
  const lock = page?.page?.lock;
  // The switch is the page's title too. Shown until it's known that the team page isn't open to this person, so it doesn't pop in.
  const flip = !editing && (canTeam !== false || team);
  const sizes = <Seg label="Grid size" active={size} onPick={(k) => savePrefs(phone ? { size_phone: k as Size } : { size_wide: k as Size }, prefs)} items={(Object.keys(SIZES) as Size[]).map((k) => ({ key: k, label: phone ? k.toUpperCase() : SIZES[k].name }))} />;
  return (
    <DashProvider value={ctx}>
      {/* While editing the header sticks to the top, and its buttons to the bottom of a phone, so nothing may box it in. */}
      <div className={flip ? "@container" : "contents"}>
      <header className={`mb-4 flex flex-wrap items-center gap-x-3 ${flip ? "gap-y-3 @min-[1180px]:grid @min-[1180px]:grid-cols-[1fr_auto_1fr]" : "gap-y-2"} ${editing ? "md:sticky md:top-[61px] md:z-30 md:-mx-4 md:border-b md:border-[color:var(--p-border)] md:bg-[color:var(--p-bg)] md:px-4 md:py-2.5" : ""}`}>
        <h1 className={`${flip ? "sr-only" : ""} ${h1Cls} ${editing ? "text-xl! sm:text-2xl!" : "text-[26px]! sm:text-[30px]!"}`}>{team ? "Team Dashboard" : "My Dashboard"}</h1>
        {flip && <Flip team={team} onPick={onPick} />}
        {page && <div className={`ml-auto flex flex-wrap items-center justify-end gap-2 ${flip ? "@min-[1180px]:col-start-3" : ""}`}>
          {sizes}
          {editing ? (
            // Along the bottom of a phone, in reach of a thumb while dragging.
            <div className="flex items-center gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:justify-center max-md:gap-1.5 max-md:border-t max-md:border-[color:var(--p-border-strong)] max-md:bg-[color:var(--p-bg)] max-md:px-2 max-md:pb-[calc(0.5rem+env(safe-area-inset-bottom))] max-md:pt-2 max-md:[&>button]:px-2.5 max-md:[&>button]:text-[13px]">
              <button type="button" className={btnGhost} disabled={all.length >= MAX_WIDGETS} onClick={() => setOpen({ k: "add" })}>+ Add<span className="max-md:sr-only"> widget</span></button>
              <button type="button" className={btnGhost} onClick={() => setOpen({ k: "layout" })}>Structure</button>
              <button type="button" className={btnGhost} disabled={!past.length} onClick={undo}>Undo</button>
              {team ? <><button type="button" className={btnGhost} onClick={() => (local ? setOpen({ k: "discard" }) : setEditing(false))}>{local ? "Discard" : "Cancel"}</button>
                <button type="button" className={solidBtn} disabled={working || !local} onClick={publish}>{working ? "Publishing…" : "Publish"}</button></>
                : <button type="button" className={solidBtn} onClick={done}>Done</button>}
            </div>
          ) : <>{team && page.can.view && <button type="button" className={`${btnGhost} max-md:hidden`} onClick={() => setOpen({ k: "tv" })}>TV</button>}{canEdit && <>{team && <button type="button" className={btnGhost} onClick={() => setOpen({ k: "versions" })}>Versions</button>}<button type="button" className={solidBtn} disabled={working || page.old} onClick={startEdit}>Edit</button></>}</>}
        </div>}
      </header>
      </div>

      {error && <p className={`${errorBox} mb-4 flex flex-wrap items-center justify-between gap-2`}><span>{page ? `Showing what was here before. ${error}` : error}</span><button type="button" className={btnSmall} onClick={load}>Try again</button></p>}
      {!page && !error && <Skeleton phone={phone} />}
      {page && team && !page.can.view && <p className={`${box} p-5`}>The Team Dashboard isn&apos;t open to you. A Lead can turn it on in Settings.</p>}
      {page && (!team || page.can.view) && (
        <>
          {!editing && !team && fresh && <p className={`${hintBox} mb-4`}>Here&apos;s a page to start with. Press Edit to move things around, change their size, or add your own.</p>}
          {!editing && team && lock && !lock.me && page.can.edit && <p className={`mb-3 text-sm ${muted}`}>{lock.name} is editing this page now.</p>}
          {!editing && shown && page.can.view && <PollBar live />}
          {!editing && all.every((i) => i.type !== "season") && <CountStrip />}
          {team && (editing || (event?.today && auto)) && (
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <Seg label="Which team page" active={which} onPick={(k) => setSide(k as "main" | "day")} items={[{ key: "main", label: "Every day" }, { key: "day", label: "Event day" }]} />
              {editing ? <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={auto} onChange={(e) => { setPast((p) => [...p.slice(-40), local]); setLocal((l) => ({ ...l, on: e.target.checked })); }} className="size-4.5 accent-[#6b1e2a]" />Show the event day page by itself during events</label>
                : <span className={muted}>{event?.name} is on.</span>}
            </div>
          )}
          {editing && team && <Audience items={all} />}
          {editing && <p className={`mb-3 text-sm ${muted}`}>{phone ? "Drag a widget by its bar and pull its corner to size it. This changes your phone's layout only." : "Drag a widget to move it and pull its corner to size it."}{team ? " Nothing changes for the team until you publish." : " It saves by itself."}</p>}
          <LiveDay day={day} on={shown && items.some(usesLive)}><Grid items={items} at={at} size={size} phone={phone} editing={editing} flash={flash} onPlace={(p) => change(withPlaces(all, p, phone))}
            render={(i) => <Frame item={i} size={size} table={!!tables[i.id]} onTable={() => setTables((t) => ({ ...t, [i.id]: !t[i.id] }))} onCopy={team && !editing && i.type !== "news" ? () => copy(i) : undefined} />}
            tools={(i) => (
              <span className="flex shrink-0 items-center">
                {(i.type === "custom" || SETTABLE.has(i.type)) && <button type="button" aria-label={`${titleOf(i)} settings`} title="Settings" className="grid size-9 place-items-center text-[color:var(--p-accent)]" onClick={() => setOpen(i.type === "custom" ? { k: "build", item: i } : { k: "set", item: i })}><Gear /></button>}
                <button type="button" aria-label={`Remove ${titleOf(i)}`} title="Remove" className="grid size-9 place-items-center text-xl leading-none text-[color:var(--p-accent)]" onClick={() => remove(i.id)}>×</button>
              </span>
            )} /></LiveDay>
          {!items.length && <p className={`${box} p-6 text-center`}>{editing ? "Nothing here yet. Press Add." : team ? "Nothing on the team's page yet." : "Your page is empty. Press Edit to add a widget."}</p>}
          {editing && !team && <button type="button" className={`mt-4 text-sm underline ${muted}`} onClick={() => setOpen({ k: "reset" })}>Start over with the page for my role</button>}
          {!editing && !team && !page.phone && all.some(buzzes) && <p className={`mt-4 text-xs ${muted}`}>Timers ring on this screen only. To have your phone buzz too, turn on phone alerts in <Link href="/portal/settings">Settings</Link>.</p>}
        </>
      )}

      {open?.k === "add" && <Library canShare={!!page?.can.share} onPick={add} onBuild={() => setOpen({ k: "build" })} onClose={() => setOpen(null)} />}
      {open?.k === "new" && <WidgetSettings key={open.item.id} item={open.item} size={size} onNeed={(c) => need(keysOf({ type: open.item.type, cfg: c }))} isNew onClose={() => setOpen(null)} onRemove={() => setOpen(null)}
        onSave={(cfg) => { const next = addItem(all, open.item.type, cfg, size); change(next); setFlash(next.at(-1)!.id); setOpen(null); }} />}
      {open?.k === "set" && <WidgetSettings key={open.item.id} item={open.item} size={size} onNeed={(c) => need(keysOf({ type: open.item.type, cfg: c }))} isNew={false} onClose={() => setOpen(null)} onRemove={() => remove(open.item.id)} onSave={(cfg) => { setCfg(open.item.id, cfg); setOpen(null); }} />}
      {open?.k === "build" && <Builder start={open.item?.cfg ?? {}} isNew={!open.item} canShare={!!page?.can.share} onNeed={(c) => need(keysOf({ type: "custom", cfg: c }))} onClose={() => setOpen(null)}
        onRemove={open.item && (() => remove(open.item!.id))} onSave={(cfg) => { if (open.item) { setCfg(open.item.id, cfg); setOpen(null); } else add("custom", cfg); }} />}
      {open?.k === "layout" && (
        <Sheet title="Arrange into columns" onClose={() => setOpen(null)}>
          <p className={`mb-3 text-sm ${muted}`}>Sorts what&apos;s on the page into columns. You can still move and size everything after.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{(phone ? PHONE_STRUCTURES : STRUCTURES).map((s) => (
            <button key={s.name} type="button" onClick={() => sort(s.cols)} className="rounded-xl border border-[color:var(--p-border)] p-2.5 text-left text-sm font-semibold hover:border-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]">
              <span aria-hidden className="mb-1.5 flex h-10 gap-1">{s.cols.map((c, i) => <span key={i} className="rounded bg-[color:var(--p-accent)] opacity-70" style={{ flex: c }} />)}</span>{s.name}
            </button>
          ))}</div>
          {phone && all.some((i) => i.p) && <button type="button" className={`${btnGhost} mt-3`} onClick={() => { change(all.map((i) => { const c = { ...i }; delete c.p; return c; })); setOpen(null); }}>Same order as on a computer</button>}
        </Sheet>
      )}
      {open?.k === "reset" && <Confirm title="Start over?" confirmLabel="Start over" onCancel={() => setOpen(null)} onConfirm={async () => {
        setOpen(null); clearTimeout(timer.current); latest.current = null;
        try { await chain.current; await saveMine(null); sendAlerts(); setLocal(null); setPast([]); setEditing(false); await load(); } catch (e) { toast({ text: errMsg(e), bad: true }); }
      }}>Your widgets, their ticks and your notes are removed, and the page your role starts with comes back.</Confirm>}
      {open?.k === "discard" && <Confirm title="Discard your changes?" confirmLabel="Discard" onCancel={() => setOpen(null)} onConfirm={() => { setLocal(null); setPast([]); setEditing(false); setOpen(null); }}>The team keeps seeing the page as it was.</Confirm>}
      {open?.k === "versions" && <Versions onClose={() => setOpen(null)} onBack={() => { setOpen(null); sendAlerts(); load(); toast({ text: "Put back. Everyone sees it now." }); }} />}
      {open?.k === "tv" && <Tvs canEdit={canEdit} onClose={() => setOpen(null)} />}
      {open?.k === "poll" && <NewPoll onClose={() => setOpen(null)} onDone={() => need(["polls"], true)} />}
      {open?.k === "poll-past" && <PastPolls onClose={() => setOpen(null)} onChanged={() => again(["polls"])} />}
      {open?.k === "poll-win" && <PollSheet open={open.w} onClose={() => setOpen(null)} onDone={() => need(["polls"], true)} />}
      {open?.k === "shout" && <NewShout onClose={() => setOpen(null)} onDone={() => need(["shouts"], true)} />}
      {open?.k === "poll-del" && <Confirm title="Delete this poll?" confirmLabel="Delete" onCancel={() => setOpen(null)} onConfirm={async () => { const id = open.id; setOpen(null); try { await rpc("dash_poll_set", { p_poll: id, p_do: "delete" }); dropPollPics(id).catch(() => {}); need(["polls"], true); } catch (e) { toast({ text: errMsg(e), bad: true }); } }}>&quot;{open.name}&quot; and its votes are gone for everyone, and it won&apos;t be in Past polls. To keep the results, close it instead.</Confirm>}
      {open?.k === "task" && <QuickTask onClose={() => setOpen(null)} onDone={() => need(["tasks", ...taskKeys()].filter((k) => k in (page?.data ?? {})), true)} />}
      {open?.k === "help" && <AskHelp onClose={() => setOpen(null)} onDone={() => need(taskKeys(), true)} />}
    </DashProvider>
  );
}
const SETTABLE = new Set<WidgetType>(["cd", "timer", "btns", "chart", "hours", "todo", "news", "note", "match", "season", "trip", "poll"]);
const buzzes = (i: Item) => i.type === "timer" || (i.type === "match" && !!i.cfg.phone) || (i.type === "cd" && !!i.cfg.phone) || (i.type === "custom" && !!(i.cfg.alert?.phone || i.cfg.blocks?.some((b) => b.type === "timer" || (b.type === "count" && b.phone))));

/** Which widgets some of the team won't get, because they can't open the app behind them. */
function Audience({ items }: { items: Item[] }) {
  const [who, setWho] = useState<Record<string, Record<string, number>>>({});
  const keys = JSON.stringify(layoutOf(items).keys);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { rpc<typeof who>("dash_audience", { p_keys: JSON.parse(keys) }).then((r) => { if (live) setWho(r ?? {}); }).catch(() => {}); }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [keys]);
  const lines = items.map((i) => {
    const most: Record<string, number> = {};
    for (const k of keysOf(i)) for (const [r, n] of Object.entries(who[k] ?? {})) most[r] = Math.max(most[r] ?? 0, n);
    const t = Object.entries(most).filter(([, n]) => n > 0).map(([r, n]) => `${n} ${ROLES[r]?.[n === 1 ? 0 : 1] ?? r}`);
    return t.length ? { id: i.id, name: titleOf(i), t: t.join(", "), part: i.type === "custom" } : null;
  }).filter((x) => x !== null);
  if (!lines.length) return null;
  return (
    <details className={`${hintBox} mb-3`}><summary className="cursor-pointer font-semibold">Some people won&apos;t see {lines.length === 1 ? "1 widget" : `${lines.length} widgets`}</summary>
      <ul className="mt-1.5 grid gap-1">{lines.map((l) => <li key={l.id}><b>{l.name}</b>{l.part ? ", in part" : ""}: {l.t} can&apos;t open that app.</li>)}</ul></details>
  );
}
function Gear() {
  return <svg viewBox="0 0 24 24" aria-hidden className="size-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>;
}
function Skeleton({ phone }: { phone: boolean }) {
  return <div role="status" aria-label="Loading your dashboard" className={`grid gap-3 ${phone ? "grid-cols-2" : "grid-cols-3"}`}>{Array.from({ length: 6 }, (_, i) => <div key={i} className={`${box} h-40 animate-pulse motion-reduce:animate-none`} />)}</div>;
}
