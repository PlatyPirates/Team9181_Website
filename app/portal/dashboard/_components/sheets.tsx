"use client";
// The windows on a dashboard: the widget list, one widget's settings, the custom widget builder, versions, and the two quick forms.
import { useCallback, useEffect, useRef, useState } from "react";
import { errMsg, rpc, sendAlerts } from "@/lib/dashboard-client";
import { change } from "@/lib/tasks-client";
import {
  BLOCKS, COLORS, CHARTS, LOOKS, MAX_BLOCKS, NUMS, SIZES, WIDGETS, titleOf, uid,
  type Block, type BlockType, type Cfg, type CustomDef, type Item, type NumAlert, type Size, type WidgetType,
} from "@/lib/dashboard";
import { Confirm, Sheet, btnGhost, btnSmall, errorBox, monoLabel, muted, toast } from "@/app/portal/inventory/_components/ui";
import { box, solidBtn } from "@/components/portal/look";
import { DashProvider, useDash } from "./ctx";
import { F, field, KindForm, NumPick, Tick } from "./forms";
import Frame from "./Frame";
import WidgetIcon from "./Icon";
import WidgetBody from "./views";

export interface Shared { id: string; name: string; def: CustomDef; by: string | null; mine: boolean }

// ------------------------------------------------------------------ the list to pick from
export function Library({ onPick, onBuild, onClose, canShare }: { onPick: (t: WidgetType, cfg: Cfg) => void; onBuild: () => void; onClose: () => void; canShare: boolean }) {
  const { ok, team } = useDash();
  const [q, setQ] = useState("");
  const [shared, setShared] = useState<Shared[] | null>(null);
  const [gone, setGone] = useState<Shared | null>(null);
  useEffect(() => { let live = true; rpc<Shared[]>("dash_shared").then((d) => { if (live) setShared(d ?? []); }).catch(() => { if (live) setShared([]); }); return () => { live = false; }; }, []);
  const find = q.trim().toLowerCase(), fits = (...t: string[]) => !find || t.some((x) => x.toLowerCase().includes(find));
  const list = (Object.keys(WIDGETS) as WidgetType[]).filter((k) => {
    const w = WIDGETS[k];
    return w.group && (!w.only || (w.only === "team") === team) && (!w.need || ok.has(w.need)) && fits(w.name, w.about);
  });
  // Each graph is worth its own line: people look for "hours", not for "graph".
  const graphs = Object.entries(CHARTS).filter(([, m]) => (!m.need || ok.has(m.need)) && (!team || m.team) && fits(m.label, "graph chart metrics"));
  const others = (shared ?? []).filter((s) => fits(s.name));
  const tile = "flex w-full items-start gap-3 rounded-xl border border-[color:var(--p-border)] p-2.5 text-left hover:border-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]";
  const badge = (icon: Parameters<typeof WidgetIcon>[0]["name"], color: string) => <span className="grid size-9 shrink-0 place-items-center rounded-lg text-white" style={{ background: color }}><WidgetIcon name={icon} className="size-5" /></span>;
  return (
    <Sheet title="Add a widget" onClose={onClose}>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search widgets" aria-label="Search widgets" className={field} />
      <button type="button" onClick={onBuild} className={`${tile} mt-3 border-2! border-dashed! border-[color:var(--p-accent)]!`}>
        {badge("star", "#6b1e2a")}<span><b className="block">Make your own</b><span className={`block text-sm leading-snug ${muted}`}>Pick blocks: numbers, graphs, lists, timers, buttons and alerts.</span></span>
      </button>
      {(["My work", "Team", "Competition", "Basics"] as const).map((g) => {
        const l = list.filter((k) => WIDGETS[k].group === g && k !== "chart");
        return !!l.length && <section key={g} className="mt-4"><h3 className={monoLabel}>{g}</h3><div className="mt-2 grid gap-2 sm:grid-cols-2">
          {l.map((k) => <button key={k} type="button" className={tile} onClick={() => onPick(k, WIDGETS[k].cfg ?? {})}>{badge(WIDGETS[k].icon, WIDGETS[k].color)}<span className="min-w-0"><b className="block">{WIDGETS[k].name}</b><span className={`block text-xs leading-snug ${muted}`}>{WIDGETS[k].about}</span></span></button>)}
        </div></section>;
      })}
      {!!graphs.length && <section className="mt-4"><h3 className={monoLabel}>Graphs</h3><div className="mt-2 grid gap-2 sm:grid-cols-2">
        {graphs.map(([k, m]) => <button key={k} type="button" className={`${tile} items-center`} onClick={() => onPick("chart", { metric: k, range: !m.now ? "8" : undefined })}>{badge("chart", "#1e40af")}<span className="min-w-0 text-sm font-bold">{m.label}</span></button>)}
      </div></section>}
      {!!others.length && <section className="mt-4"><h3 className={monoLabel}>Made by the team</h3><div className="mt-2 grid gap-2">
        {others.map((s) => <div key={s.id} className="flex items-center gap-2"><button type="button" className={tile} onClick={() => onPick("custom", freshIds(s.def))}>{badge("star", s.def.color ?? "#6b1e2a")}<span className="min-w-0"><b className="block">{s.name}</b><span className={`block text-xs leading-snug ${muted}`}>By {s.by ?? "a past member"}</span></span></button>
          {s.mine && <button type="button" className={btnSmall} onClick={() => setGone(s)}>Stop sharing</button>}</div>)}
      </div></section>}
      {!list.length && !graphs.length && !others.length && <p className={`mt-4 text-sm ${muted}`}>Nothing called that. Try another word, or make your own.</p>}
      {canShare && !find && shared?.length === 0 && <p className={`mt-4 text-xs ${muted}`}>Widgets you make can be shared with the team from their settings.</p>}
      {gone && <Confirm title={`Stop sharing ${gone.name}?`} confirmLabel="Stop sharing" onCancel={() => setGone(null)} onConfirm={async () => {
        const s = gone; setGone(null);
        try { await rpc("dash_unshare", { p_id: s.id }); setShared((l) => l?.filter((x) => x.id !== s.id) ?? null); } catch (e) { toast({ text: errMsg(e), bad: true }); }
      }}>People who already added it keep theirs.</Confirm>}
    </Sheet>
  );
}
/** A copy with its own ids, so ticks and timers never mix with the original's. */
export const freshIds = (d: CustomDef): Cfg => ({ name: d.name, color: d.color, alert: d.alert ?? null, blocks: d.blocks?.map((b) => ({ ...b, id: uid(), ...(b.list ? { list: b.list.map((x) => ({ ...x, id: uid() })) } : {}) })) });

// ------------------------------------------------------------------ one widget's settings
/** The widget as it will look, at its own size on the page and shrunk to fit the window. */
function Preview({ item, size }: { item: Item; size: Size }) {
  const box = useRef<HTMLDivElement>(null), dash = useDash();
  const [fit, setFit] = useState<{ w: number; h: number; k: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const go = () => {
      const real = document.querySelector<HTMLElement>(`[data-w="${item.id}"]`), s = SIZES[size], phone = window.innerWidth < 640, b = WIDGETS[item.type][phone ? "p" : "d"];
      const w = real?.offsetWidth || b[0] * (phone ? (window.innerWidth - 24) / 2 : 110), h = real?.offsetHeight || b[1] * (s.row + s.gap) - s.gap;
      setFit({ w, h, k: Math.min(1, el.clientWidth / w, 230 / h) });
    };
    const r = new ResizeObserver(go);
    r.observe(el);
    return () => r.disconnect();
  }, [item.id, item.type, size]);
  return (
    <div className="sticky top-[-1rem] z-10 -mx-4 border-b border-[color:var(--p-border)] bg-[color:var(--p-surface)] px-4 py-3">
      <div ref={box} inert aria-hidden className="flex justify-center overflow-hidden" style={{ height: fit ? fit.h * fit.k : 120 }}>
        {fit && <div className="shrink-0" style={{ width: fit.w * fit.k }}><div className="origin-top-left" style={{ width: fit.w, height: fit.h, transform: `scale(${fit.k})`, fontSize: SIZES[size].px }}>
          {/* Its own id, so a running timer isn't rung twice. */}
          <DashProvider value={{ ...dash, editing: false }}><Frame item={{ ...item, id: "preview" }} size={size} table={false} onTable={() => {}} /></DashProvider></div></div>}
      </div>
    </div>
  );
}
export function WidgetSettings({ item, size, isNew, onNeed, onSave, onRemove, onClose }: { item: Item; size: Size; isNew: boolean; onNeed: (c: Cfg) => void; onSave: (c: Cfg) => void; onRemove: () => void; onClose: () => void }) {
  const [cfg, setCfg] = useState<Cfg>(item.cfg), looks = item.type in LOOKS;
  // The preview counts to the real event, so ask for one that was just picked.
  useEffect(() => { if (looks) onNeed(cfg); }, [looks, cfg.event, cfg.occ]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet title={isNew ? `New: ${WIDGETS[item.type].name}` : `${WIDGETS[item.type].name} settings`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(cfg); }} className="grid gap-4">
        {looks && <Preview item={{ ...item, cfg }} size={size} />}
        <KindForm type={item.type} cfg={cfg} set={(c) => setCfg((o) => ({ ...o, ...c }))} />
        <F label={looks ? "Title bar (optional)" : "Name (optional)"}><input value={cfg.title ?? ""} onChange={(e) => setCfg({ ...cfg, title: e.target.value })} maxLength={60} placeholder={titleOf({ type: item.type, cfg: { ...cfg, title: "" } })} className={field} /></F>
        <div className="flex flex-wrap justify-between gap-2"><button type="button" className={btnGhost} onClick={onRemove}>{isNew ? "Don't add it" : "Remove widget"}</button><button type="submit" className={solidBtn}>{isNew ? "Add to page" : "Done"}</button></div>
      </form>
    </Sheet>
  );
}

// ------------------------------------------------------------------ make your own
export function Builder({ start, isNew, canShare, onNeed, onSave, onRemove, onClose }: {
  start: Cfg; isNew: boolean; canShare: boolean; onNeed: (c: Cfg) => void; onSave: (c: Cfg) => void; onRemove?: () => void; onClose: () => void;
}) {
  const dash = useDash(), { ok, team } = dash;
  const [cfg, setCfg] = useState<Cfg>({ name: "", color: "#6b1e2a", blocks: [], ...start });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(!start.blocks?.length);
  const [quit, setQuit] = useState(false);
  const [shared, setShared] = useState(false);
  const blocks = cfg.blocks ?? [], alert = cfg.alert;
  const setBlocks = (b: Block[]) => setCfg((c) => ({ ...c, blocks: b }));
  const src = JSON.stringify([blocks.map((b) => [b.type, b.src, b.metric, b.range, b.board, b.event, b.occ]), alert?.src]);
  // The preview shows real numbers, so ask for the ones a new block needs.
  useEffect(() => { onNeed(cfg); }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (type: BlockType) => {
    const first = (all: Record<string, { need?: string; team?: boolean }>, want?: string) => {
      const l = Object.entries(all).filter(([, v]) => (!v.need || ok.has(v.need)) && (!team || v.team)).map(([k]) => k);
      return want && l.includes(want) ? want : l[0];
    };
    const s = BLOCKS[type].start, b: Block = { id: uid(), type, ...structuredClone(s) };
    if (type === "num" || type === "bar") b.src = first(NUMS, s.src);
    if (type === "chart") b.metric = first(CHARTS, s.metric);
    if (type === "list" && ((team && s.src === "tasks") || !ok.has("tasks"))) b.src = "events";
    setBlocks([...blocks, b]); setOpen(b.id); setAdding(false);
  };
  const move = (i: number, d: number) => { const l = [...blocks]; [l[i], l[i + d]] = [l[i + d]!, l[i]!]; setBlocks(l); };
  const setAlert = (a: Partial<NumAlert>) => setCfg((c) => ({ ...c, alert: { src: "", op: "below", val: "", screen: true, phone: false, email: false, ...c.alert, ...a } }));
  const clean = (): Cfg => ({ ...cfg, name: cfg.name?.trim() || "My widget", alert: alert && alert.src && /^-?\d{1,9}(\.\d{1,3})?$/.test(alert.val) ? alert : null });
  const dirty = JSON.stringify(cfg) !== JSON.stringify({ name: "", color: "#6b1e2a", blocks: [], ...start });
  const share = async () => {
    try { await rpc("dash_share", { p_def: clean() }); setShared(true); toast({ text: "Shared. Everyone can add it from the widget list." }); } catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  const preview: Item = { id: "preview", type: "custom", d: { x: 0, y: 0, w: 4, h: 5 }, cfg };
  return (
    <Sheet title={isNew ? "Make your own widget" : "Edit your widget"} onClose={() => (dirty && !quit ? setQuit(true) : onClose())}>
      <div className="grid gap-4">
        <F label="Name"><input value={cfg.name ?? ""} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} maxLength={60} placeholder="Match day" className={field} /></F>
        <fieldset><legend className={monoLabel}>Color</legend><div className="mt-1.5 flex gap-2">
          {COLORS.map(([n, c]) => <button key={c} type="button" aria-label={n} aria-pressed={cfg.color === c} onClick={() => setCfg({ ...cfg, color: c })} className={`size-8 rounded-full border-2 ${cfg.color === c ? "border-[color:var(--p-text)] outline-2 outline-offset-2 outline-[color:var(--p-text)]" : "border-transparent"}`} style={{ background: c }} />)}
        </div></fieldset>

        <section><h3 className={monoLabel}>Blocks</h3>
          <div className="mt-1.5 grid gap-2">
            {blocks.map((b, i) => (
              <div key={b.id} className="rounded-xl border border-[color:var(--p-border-strong)]">
                <div className="flex items-center gap-1.5 p-2">
                  <button type="button" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)} className="min-w-0 flex-1 text-left"><b>{BLOCKS[b.type].name}</b> <span className={`text-sm ${muted}`}>{open === b.id ? "" : "Change"}</span></button>
                  <button type="button" className={btnSmall} disabled={!i} aria-label={`Move ${BLOCKS[b.type].name} up`} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className={btnSmall} disabled={i === blocks.length - 1} aria-label={`Move ${BLOCKS[b.type].name} down`} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className={btnSmall} aria-label={`Remove ${BLOCKS[b.type].name}`} onClick={() => setBlocks(blocks.filter((x) => x.id !== b.id))}>×</button>
                </div>
                {open === b.id && <div className="grid gap-3 border-t border-[color:var(--p-border)] p-3">
                  <KindForm type={b.type} cfg={b} block timer={blocks.some((x) => x.type === "timer")} set={(c) => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, ...c } : x)))} />
                  {b.type !== "text" && b.type !== "btns" && <F label="Label (optional)"><input value={b.label ?? ""} onChange={(e) => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, label: e.target.value } : x)))} maxLength={60} className={field} /></F>}
                </div>}
              </div>
            ))}
            {adding ? (
              <div className="grid grid-cols-2 gap-2 rounded-xl border-2 border-dashed border-[color:var(--p-border-strong)] p-2 sm:grid-cols-3">
                {(Object.keys(BLOCKS) as BlockType[]).map((k) => <button key={k} type="button" onClick={() => add(k)} className="rounded-lg border border-[color:var(--p-border)] p-2 text-left hover:bg-[color:var(--p-hint-bg)]"><b className="block text-sm">{BLOCKS[k].name}</b><span className={`block text-xs leading-snug ${muted}`}>{BLOCKS[k].about}</span></button>)}
              </div>
            ) : blocks.length < MAX_BLOCKS ? <button type="button" onClick={() => setAdding(true)} className={`${btnGhost} w-fit`}>+ Add a block</button> : <p className={`text-xs ${muted}`}>That&apos;s the most blocks one widget can hold.</p>}
          </div>
        </section>

        <section className="grid gap-3"><h3 className={monoLabel}>Alert</h3>
          <Tick on={!!alert} set={(v) => (v ? setAlert({}) : setCfg({ ...cfg, alert: null }))}>Tell {team ? "the team" : "me"} when a number passes a limit</Tick>
          {alert && <div className="grid gap-3 rounded-xl border border-[color:var(--p-border-strong)] p-3">
            <NumPick label="Number to watch" value={alert.src} set={(s) => setAlert({ src: s })} />
            <div className="grid grid-cols-2 gap-2"><F label="When it's"><select value={alert.op} onChange={(e) => setAlert({ op: e.target.value as NumAlert["op"] })} className={field}><option value="below">Below</option><option value="above">Above</option></select></F>
              <F label="Limit"><input type="number" step="any" value={alert.val} onChange={(e) => setAlert({ val: e.target.value })} className={field} /></F></div>
            <Tick on={alert.screen} set={(v) => setAlert({ screen: v })}>Highlight this widget</Tick>
            <Tick on={alert.phone} set={(v) => setAlert({ phone: v })} note="Checked about every half hour while background jobs run.">{team ? "Send to everyone's phones" : "Send to my phone"}</Tick>
            <Tick on={alert.email} set={(v) => setAlert({ email: v })}>Send an email</Tick>
            <p className={`text-xs ${muted}`}>Sent once when it passes the limit, and again only after it has gone back.</p>
          </div>}
        </section>

        {!!blocks.length && <section><h3 className={monoLabel}>Preview</h3>
          <div className={`${box} mt-1.5 max-h-72 overflow-hidden border-l-4 p-3 text-sm`} style={{ borderLeftColor: cfg.color }} inert>
            <DashProvider value={{ ...dash, editing: true }}><WidgetBody item={preview} table={false} /></DashProvider></div></section>}

        <div className="flex flex-wrap justify-end gap-2">
          {onRemove && <button type="button" className={`${btnGhost} mr-auto`} onClick={onRemove}>Remove widget</button>}
          {canShare && !!blocks.length && <button type="button" className={btnGhost} disabled={shared} onClick={share}>{shared ? "Shared" : "Share with the team"}</button>}
          <button type="button" className={solidBtn} disabled={!blocks.length} onClick={() => onSave(clean())}>{isNew ? "Add to page" : "Done"}</button>
        </div>
      </div>
      {quit && <Confirm title="Leave without saving?" confirmLabel="Leave" onConfirm={onClose} onCancel={() => setQuit(false)}>What you changed in this widget will be lost.</Confirm>}
    </Sheet>
  );
}

// ------------------------------------------------------------------ team page versions
export function Versions({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const [list, setList] = useState<{ v: number; at: string; by: string | null; n: number; now: boolean }[] | null>(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(0);
  useEffect(() => { let live = true; rpc<NonNullable<typeof list>>("dash_history").then((d) => { if (live) setList(d); }).catch((e) => { if (live) setErr(errMsg(e)); }); return () => { live = false; }; }, []);
  return (
    <Sheet title="Earlier versions" onClose={onClose}>
      {err && <p className={errorBox}>{err}</p>}
      {!list && !err && <p className={`text-sm ${muted}`}>Loading…</p>}
      {list && !list.length && <p className={`text-sm ${muted}`}>Nothing published yet.</p>}
      <ul className="divide-y divide-[color:var(--p-border)]">{list?.map((x) => (
        <li key={x.v} className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <span><b>{new Date(x.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</b><span className={`block text-xs ${muted}`}>{x.by ?? "A past member"} · {x.n} {x.n === 1 ? "widget" : "widgets"}</span></span>
          {x.now ? <span className="font-semibold">On the page now</span> : <button type="button" disabled={!!busy} className={btnGhost} onClick={async () => {
            setBusy(x.v); setErr("");
            try { await rpc("dash_restore", { p_version: x.v }); onBack(); } catch (e) { setErr(errMsg(e)); setBusy(0); }
          }}>{busy === x.v ? "Putting back…" : "Put back"}</button>}
        </li>
      ))}</ul>
      <p className={`mt-3 text-xs ${muted}`}>The last 20 are kept. Putting one back makes it the newest version, so nothing is lost.</p>
    </Sheet>
  );
}

// ------------------------------------------------------------------ what buttons open
export function QuickTask({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [boards, setBoards] = useState<{ id: string; t: string }[] | null>(null);
  const [title, setTitle] = useState(""), [board, setBoard] = useState(""), [due, setDue] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    rpc<{ boards?: { id: string; t: string }[] | null }>("dash_data", { p_keys: ["boards"] }).then((d) => { if (live) { setBoards(d.boards ?? []); setBoard(d.boards?.[0]?.id ?? ""); } }).catch((e) => { if (live) { setBoards([]); setErr(errMsg(e)); } });
    return () => { live = false; };
  }, []);
  return (
    <Sheet title="New task" onClose={onClose}>
      {boards && !boards.length ? <p className="text-sm">{err || "You can't add tasks. Ask a mentor or Lead."}</p> : (
        <form className="grid gap-4" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr("");
          try {
            const r = await change<{ n: number; idea: boolean }>("tsk_create", { p: { board, title: title.trim(), due } });
            toast({ text: r.idea ? `Suggested TSK-${r.n}. Someone who runs the board will look at it.` : `Added TSK-${r.n}.` });
            onDone(); onClose();
          } catch (x) { setErr(errMsg(x)); setBusy(false); }
        }}>
          <F label="What needs doing"><input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} className={field} /></F>
          <F label="Board"><select value={board} onChange={(e) => setBoard(e.target.value)} className={field}>{boards?.map((b) => <option key={b.id} value={b.id}>{b.t}</option>)}</select></F>
          <F label="Due (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={field} /></F>
          {err && <p className={errorBox}>{err}</p>}
          <button type="submit" disabled={busy || !board || !title.trim()} className={solidBtn}>{busy ? "Adding…" : "Add task"}</button>
        </form>
      )}
    </Sheet>
  );
}
export function AskHelp({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [list, setList] = useState<{ id: string; n: number; t: string }[] | null>(null);
  const [id, setId] = useState(""), [note, setNote] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    rpc<{ tasks?: { id: string; n: number; t: string }[] | null }>("dash_data", { p_keys: ["tasks"] }).then((d) => { if (live) { setList(d.tasks ?? []); setId(d.tasks?.[0]?.id ?? ""); } }).catch((e) => { if (live) { setList([]); setErr(errMsg(e)); } });
    return () => { live = false; };
  }, []);
  return (
    <Sheet title="Ask for help" onClose={onClose}>
      {list && !list.length ? <p className="text-sm">{err || "Help is asked for on a task, and you're not on any open ones. Pick one up in Tasks first, or ask a mentor in person."}</p> : (
        <form className="grid gap-4" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr("");
          try { await change("tsk_help", { p_task: id, p_note: note }); toast({ text: "Asked for help. The people who run that board have been told." }); onDone(); onClose(); } catch (x) { setErr(errMsg(x)); setBusy(false); }
        }}>
          <F label="Which task"><select value={id} onChange={(e) => setId(e.target.value)} className={field}>{list?.map((t) => <option key={t.id} value={t.id}>{t.t}</option>)}</select></F>
          <F label="What are you stuck on?"><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} className={field} /></F>
          {err && <p className={errorBox}>{err}</p>}
          <button type="submit" disabled={busy || !id} className={solidBtn}>{busy ? "Asking…" : "Ask for help"}</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ polls, shout-outs and TVs
interface PollWho { aud: string[]; people: string[] }
/** Who can see a poll. null = the whole team. */
function PollAudience({ value, set }: { value: PollWho | null; set: (v: PollWho | null) => void }) {
  const [got, setGot] = useState<{ me: string; people: { id: string; n: string }[]; groups: { k: string; n: string; ids: string[] }[] } | null>(null), [find, setFind] = useState(""), [err, setErr] = useState("");
  const some = !!value;
  useEffect(() => {
    if (!some) return;
    let live = true;
    rpc<NonNullable<typeof got>>("dash_poll_groups").then((d) => { if (live) setGot(d); }).catch((e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [some]);
  const v = value ?? { aud: [], people: [] }, f = find.trim().toLowerCase();
  const all = new Set([...v.people, ...(got?.groups ?? []).filter((g) => v.aud.includes(g.k)).flatMap((g) => g.ids)]);
  const nameOf = (id: string) => { const p = got?.people.find((x) => x.id === id); return p ? (id === got?.me ? `${p.n} (you)` : p.n) : ""; };
  const flip = (k: string) => set({ ...v, aud: v.aud.includes(k) ? v.aud.filter((x) => x !== k) : [...v.aud, k] });
  const list = (got?.people ?? []).filter((p) => !v.people.includes(p.id) && f && p.n.toLowerCase().includes(f)).slice(0, 20);
  const add = (id: string) => { set({ ...v, people: [...v.people, id] }); setFind(""); };
  return (
    <fieldset className="grid gap-2"><legend className={`mb-1.5 ${monoLabel}`}>Who can see it</legend>
      <select value={some ? "some" : "team"} onChange={(e) => set(e.target.value === "some" ? { aud: [], people: [] } : null)} aria-label="Who can see it" className={field}><option value="team">The whole team</option><option value="some">Only certain groups or people</option></select>
      {some && !got && !err && <p className={`text-sm ${muted}`}>Loading…</p>}
      {err && <p className={errorBox}>{err}</p>}
      {some && got && <>
        <div className="flex flex-wrap gap-1.5">{got.groups.map((g) => { const on = v.aud.includes(g.k); return <button key={g.k} type="button" aria-pressed={on} onClick={() => flip(g.k)} className={`rounded-full border px-3 py-1.5 text-sm ${on ? "border-[#7c3aed] bg-[#7c3aed] font-semibold text-white" : "border-[color:var(--p-border-strong)] hover:border-[#7c3aed]"}`}>{on ? "✓ " : ""}{g.n} <span className="opacity-80">{g.ids.length}</span></button>; })}</div>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (list[0]) add(list[0].id); } }} placeholder="Add a person by name" aria-label="Add a person by name" className={field} />
        {!!f && <ul className="max-h-40 overflow-y-auto rounded-lg border border-[color:var(--p-border)]">{list.map((p) => <li key={p.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-[color:var(--p-hint-bg)]" onClick={() => add(p.id)}>{nameOf(p.id)}</button></li>)}{!list.length && <li className={`px-3 py-2 text-sm ${muted}`}>Nobody else by that name.</li>}</ul>}
        {!!v.people.length && <div className="flex flex-wrap gap-1.5">{v.people.map((id) => <button key={id} type="button" className={`${btnSmall} font-semibold`} aria-label={`Take ${nameOf(id)} off`} onClick={() => set({ ...v, people: v.people.filter((x) => x !== id) })}>{nameOf(id)} ×</button>)}</div>}
        <p className={`text-xs ${muted}`}>{all.size ? `${all.size} ${all.size === 1 ? "person" : "people"} can vote. ` : "Pick at least one group or person. "}{all.size && !all.has(got.me) ? "You're not one of them: you'll see it, but can't vote. " : ""}Leads can always see it. It isn&apos;t shown on TVs.</p>
      </>}
    </fieldset>
  );
}
export function NewPoll({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState(""), [o, setO] = useState(["", ""]), [multi, setMulti] = useState(false), [named, setNamed] = useState(false), [phone, setPhone] = useState(false), [closes, setCloses] = useState(""), [nudge, setNudge] = useState("60"), [who, setWho] = useState<PollWho | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return (
    <Sheet title="New poll" onClose={onClose}>
      <form className="grid gap-4" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try { await rpc("dash_poll_new", { p: { q, o, multi, named, phone, closes: closes ? new Date(closes).toISOString() : null, nudge: closes ? nudge : null, ...(who ? { aud: who.aud, people: who.people } : {}) } }); if (phone) sendAlerts(); toast({ text: "The poll is up." }); onDone(); onClose(); } catch (x) { setErr(errMsg(x)); setBusy(false); }
      }}>
        <F label="Question"><input value={q} onChange={(e) => setQ(e.target.value)} required maxLength={200} placeholder="What's for lunch on Saturday?" className={field} /></F>
        <fieldset className="grid gap-2"><legend className={`mb-1.5 ${monoLabel}`}>Answers</legend>
          {o.map((x, i) => <div key={i} className="flex gap-2"><input value={x} onChange={(e) => setO(o.map((y, n) => (n === i ? e.target.value : y)))} required={i < 2} maxLength={80} aria-label={`Answer ${i + 1}`} className={field} />{o.length > 2 && <button type="button" className={btnSmall} aria-label={`Remove answer ${i + 1}`} onClick={() => setO(o.filter((_, n) => n !== i))}>×</button>}</div>)}
          {o.length < 8 && <button type="button" className={`${btnSmall} w-fit`} onClick={() => setO([...o, ""])}>+ Add an answer</button>}
        </fieldset>
        <PollAudience value={who} set={setWho} />
        <F label="Closes (optional)"><input type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} className={field} /></F>
        {closes && <F label="Remind people who haven't voted" note="A phone message to members who left Team Dashboard alerts on. On a short poll it waits until half the time is up."><select value={nudge} onChange={(e) => setNudge(e.target.value)} className={field}>
          <option value="15">15 minutes before it closes</option><option value="60">1 hour before it closes</option><option value="180">3 hours before it closes</option><option value="1440">1 day before it closes</option><option value="">No reminder</option></select></F>}
        <div className="grid gap-2">
          <Tick on={multi} set={setMulti}>People can pick more than one</Tick>
          <Tick on={named} set={setNamed} note="Good for food orders. Voters are told.">Show who picked what</Tick>
          <Tick on={phone} set={setPhone} note="To members who left Team Dashboard alerts on.">Send it to phones</Tick>
        </div>
        {err && <p className={errorBox}>{err}</p>}
        <button type="submit" disabled={busy || (!!who && !who.aud.length && !who.people.length)} className={solidBtn}>{busy ? "Starting…" : "Start the poll"}</button>
      </form>
    </Sheet>
  );
}

export function NewShout({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [people, setPeople] = useState<{ id: string; n: string }[] | null>(null), [to, setTo] = useState<string[]>([]), [find, setFind] = useState(""), [text, setText] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; rpc<NonNullable<typeof people>>("dash_people").then((d) => { if (live) setPeople(d ?? []); }).catch((e) => { if (live) { setPeople([]); setErr(errMsg(e)); } }); return () => { live = false; }; }, []);
  const f = find.trim().toLowerCase(), nameOf = (id: string) => people?.find((p) => p.id === id)?.n ?? "";
  const list = (people ?? []).filter((p) => !to.includes(p.id) && (!f || p.n.toLowerCase().includes(f)));
  return (
    <Sheet title="Thank someone" onClose={onClose}>
      <form className="grid gap-4" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try { await rpc("dash_shout", { p_to: to, p_text: text }); sendAlerts(); toast({ text: "Posted. They'll get a message if their phone alerts are on." }); onDone(); onClose(); } catch (x) { setErr(errMsg(x)); setBusy(false); }
      }}>
        <div className="grid gap-2"><F label="Who"><input type="search" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (f && list[0] && to.length < 8) { setTo([...to, list[0].id]); setFind(""); } } }} placeholder="Type a name" className={field} /></F>
          {!!to.length && <div className="flex flex-wrap gap-1.5">{to.map((id) => <button key={id} type="button" className={`${btnSmall} font-semibold`} aria-label={`Take ${nameOf(id)} off`} onClick={() => setTo(to.filter((x) => x !== id))}>{nameOf(id)} ×</button>)}</div>}
          {to.length < 8 && <ul className="max-h-40 overflow-y-auto rounded-lg border border-[color:var(--p-border)]">{people === null ? <li className={`px-3 py-2 text-sm ${muted}`}>Loading…</li> : list.map((p) => <li key={p.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-[color:var(--p-hint-bg)]" onClick={() => { setTo([...to, p.id]); setFind(""); }}>{p.n}</button></li>)}{people && !list.length && <li className={`px-3 py-2 text-sm ${muted}`}>Nobody by that name.</li>}</ul>}</div>
        <F label="What for" note={`${200 - text.length} letters left. Everyone on the team can read it.`}><textarea value={text} onChange={(e) => setText(e.target.value)} required rows={3} maxLength={200} placeholder="Stayed late to fix the intake before Saturday" className={field} /></F>
        {err && <p className={errorBox}>{err}</p>}
        <button type="submit" disabled={busy || !to.length || !text.trim()} className={solidBtn}>{busy ? "Posting…" : "Post it"}</button>
      </form>
    </Sheet>
  );
}

/** Open the page on this screen, or pair TVs that nobody is signed in on. */
export function Tvs({ canEdit, onClose }: { canEdit: boolean; onClose: () => void }) {
  const [list, setList] = useState<{ id: string; name: string; paired: boolean; seen: string | null }[] | null>(null), [name, setName] = useState(""), [code, setCode] = useState<{ id: string; code: string } | null>(null), [err, setErr] = useState(""), [gone, setGone] = useState<{ id: string; name: string } | null>(null);
  const load = useCallback(() => rpc<{ id: string; name: string; paired: boolean; seen: string | null }[]>("dash_screens_list").then((d) => setList(d ?? [])).catch((e) => setErr(errMsg(e))), []);
  useEffect(() => { if (canEdit) load(); }, [canEdit, load]);
  const pair = async (id: string | null, n?: string) => { setErr(""); try { const c = await rpc<{ id: string; code: string }>("dash_screen_code", { p_id: id, p_name: n ?? null }); setCode(c); setName(""); load(); } catch (e) { setErr(errMsg(e)); } };
  return (
    <Sheet title="Team Dashboard on a TV" onClose={onClose}>
      <div className="grid gap-4 text-sm">
        <div><a href="/team-tv" target="_blank" rel="noopener" className={`${solidBtn} inline-block no-underline`}>Show it on this screen ↗</a><p className={`mt-2 text-xs ${muted}`}>Fits the whole page on the screen and keeps itself up to date. Money, graphs of other teams, and anything personal are left out, because anyone walking by can read it.</p></div>
        {canEdit && <section className="grid gap-2 border-t border-[color:var(--p-border)] pt-4"><h3 className={monoLabel}>TVs with nobody signed in</h3>
          {code && <div className="rounded-xl border-2 border-[color:var(--p-accent)] p-3"><p>On the TV&apos;s browser, open <b>{window.location.host}/team-tv</b> and type this code. It works for 15 minutes. To open it like an app, add that page to the Home Screen first and type the code in the new icon.</p><p className="mt-2 text-center font-mono text-4xl font-extrabold tracking-[0.2em] text-[color:var(--p-accent)]">{code.code}</p></div>}
          <ul className="divide-y divide-[color:var(--p-border)]">{list?.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2 py-2"><span className="min-w-0 flex-1"><b className="break-words">{x.name}</b><span className={`block text-xs ${muted}`}>{x.paired ? `Paired${x.seen ? `, last seen ${new Date(x.seen).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}` : "Not paired"}</span></span>
              <button type="button" className={btnSmall} onClick={() => pair(x.id)}>New code</button><button type="button" className={btnSmall} aria-label={`Remove ${x.name}`} onClick={() => setGone(x)}>×</button></li>
          ))}</ul>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); pair(null, name); }}><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} aria-label="Name for a new TV" placeholder="Pit TV" className={field} /><button type="submit" className={`${btnGhost} shrink-0`}>Add a TV</button></form>
        </section>}
        {err && <p className={errorBox}>{err}</p>}
      </div>
      {gone && <Confirm title={`Remove ${gone.name}?`} confirmLabel="Remove" onCancel={() => setGone(null)} onConfirm={async () => { const g = gone; setGone(null); try { await rpc("dash_screen_delete", { p_id: g.id }); if (code?.id === g.id) setCode(null); load(); } catch (e) { setErr(errMsg(e)); } }}>That TV goes back to asking for a code.</Confirm>}
    </Sheet>
  );
}
