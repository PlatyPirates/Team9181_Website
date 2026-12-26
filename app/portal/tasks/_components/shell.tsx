"use client";
// Tasks shell: what every page shares (statuses, boards, people, counts), the desktop tabs, and the
// phone bottom bar (same as Inventory's). Data loads in the browser from Supabase.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Board, Boot, Person, Status, TskPerm } from "@/lib/tasks";
import { change, errMsg, readCache, rpc, useList, useTaskPing, writeCache } from "@/lib/tasks-client";
import { Loading, Toaster, toast } from "@/app/portal/inventory/_components/ui";
import { LinkProvider } from "./Deps";
import { AdminSlot, Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import { useTucked } from "@/components/useTucked";
import { AddSheet, type AddDefaults } from "./AddSheet";

interface Tasks {
  uid: string;
  boot: Boot;
  can: (p: TskPerm) => boolean;
  board: (id: string) => Board | undefined;
  status: (id: string) => Status | undefined;
  person: (id: string | null) => Person | undefined;
  /** Goes up whenever tasks change, here or on someone else's screen. */
  version: number;
  refresh: () => void;
  /** Run a change; shows the reason if it's refused. Returns undefined when it failed. */
  run: <T = unknown>(fn: string, args: Record<string, unknown>, ok?: string) => Promise<T | undefined>;
  add: (d?: AddDefaults) => void;
  /** How big tasks are written on a phone. */
  text: TextSize; setText: (t: TextSize) => void;
  /** What tasks leave out on a phone. */
  off: Stat[]; setOff: (s: Stat[]) => void;
  /** Opens or closes the subtasks of every task on these boards. `folds` goes up each time, so lists on screen follow. */
  foldAll: (boards: string[], open: boolean) => void; folds: number;
}

export type TextSize = "xxs" | "xs" | "s" | "m" | "l";
/** Phones only. Title, details, faces, tap height, space around a row, around its name and between details, inside a card.
 *  The small sizes also keep a task's name on one line. */
export const TEXT: Record<TextSize, { name: string; px: number; css: string }> = {
  xxs: { name: "Extra extra small", px: 10.5, css: "max-md:[--tt:10.5px] max-md:[--td:8.5px] max-md:[--face:15px] max-md:[--hit:20px] max-md:[--rp:1px] max-md:[--tp:0px] max-md:[--dg:6px] max-md:[--cp:4px]" },
  xs: { name: "Extra small", px: 11.5, css: "max-md:[--tt:11.5px] max-md:[--td:9.5px] max-md:[--face:17px] max-md:[--hit:24px] max-md:[--rp:2px] max-md:[--tp:1px] max-md:[--dg:7px] max-md:[--cp:5px]" },
  s: { name: "Small", px: 12.5, css: "max-md:[--tt:12.5px] max-md:[--td:10px] max-md:[--face:19px] max-md:[--hit:24px] max-md:[--rp:4px] max-md:[--tp:2px] max-md:[--dg:8px] max-md:[--cp:7px]" },
  m: { name: "Medium", px: 13.5, css: "max-md:[--tt:13.5px] max-md:[--td:11px]" },
  l: { name: "Large", px: 16, css: "max-md:[--tt:16px] max-md:[--td:13px] max-md:[--face:28px]" },
};

/** Which tasks on a board show their subtasks: all or none of them, except `not`. */
export interface Subs { all: boolean; not: string[] }

export type Stat = "status" | "due" | "who" | "progress" | "rest";
export const STATS: { key: Stat; label: string }[] = [
  { key: "status", label: "Status" }, { key: "due", label: "Due date" }, { key: "who", label: "Assignees" }, { key: "progress", label: "Progress" }, { key: "rest", label: "Priority, task size and the rest" },
];

const Ctx = createContext<Tasks | null>(null);
export const useTasks = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTasks outside TasksProvider");
  return v;
};

const loadBoot = () => rpc<Boot | null>("tsk_boot");

/** `bare` leaves out the phone bar: the Settings app shows Tasks' settings under its own. */
export function TasksProvider({ uid, bare, children }: { uid: string; bare?: boolean; children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useTaskPing(refresh);
  const { data: boot, error, fresh } = useList<Boot | null>(uid, "boot", loadBoot, version);
  const [adding, setAdding] = useState<AddDefaults | null>(null);
  const [text, putText] = useState<TextSize>(() => readCache<TextSize>(uid, "text") ?? "s");
  const [folds, setFolds] = useState(0);
  const [off, putOff] = useState<Stat[]>(() => readCache<Stat[]>(uid, "stats-off") ?? []);

  const run = useCallback(async <T,>(fn: string, args: Record<string, unknown>, ok?: string) => {
    try {
      const r = await change<T>(fn, args);
      if (ok) toast({ text: ok });
      return (r ?? true) as T;
    } catch (e) {
      toast({ text: errMsg(e), bad: true });
      return undefined;
    } finally {
      refresh();
    }
  }, [refresh]);

  const value = useMemo<Tasks | null>(() => {
    if (!boot) return null;
    const boards = new Map(boot.boards.map((b) => [b.id, b]));
    const statuses = new Map(boot.statuses.map((s) => [s.id, s]));
    const people = new Map(boot.people.map((p) => [p.id, p]));
    const perms = new Set(boot.perms);
    return {
      uid, boot, version, refresh, run,
      can: (p) => perms.has(p), board: (id) => boards.get(id), status: (id) => statuses.get(id), person: (id) => (id ? people.get(id) : undefined),
      add: (d) => setAdding(d ?? {}),
      text, setText: (t) => { putText(t); writeCache(uid, "text", t); },
      off, setOff: (s) => { putOff(s); writeCache(uid, "stats-off", s); },
      folds, foldAll: (ids, open) => {
        for (const id of ids) {
          writeCache(uid, `subs:${id}`, { all: open, not: [] } satisfies Subs);
          // A closed group would still hide its tasks.
          if (open) writeCache(uid, `shut:${id}`, []);
        }
        setFolds((n) => n + 1);
      },
    };
  }, [uid, boot, version, refresh, run, text, off, folds]);

  if (!value && bare) {
    return error || fresh ? <ErrorBox>{error ?? "Tasks isn't turned on for your account. Ask a Lead."}</ErrorBox> : <Loading />;
  }
  if (!value) {
    return (
      <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 md:py-10">
        <h1 className="font-display text-3xl font-extrabold text-[color:var(--p-text)]">Tasks</h1>
        <div className="mt-5">
          {error ? <ErrorBox>{error}</ErrorBox> : fresh ? <ErrorBox>Tasks isn&apos;t turned on for your account. Ask a Lead.</ErrorBox> : <Loading />}
        </div>
      </main>
    );
  }
  if (bare) return <Ctx.Provider value={value}>{children}<Toaster /></Ctx.Provider>;
  return (
    <Ctx.Provider value={value}>
      <LinkProvider>
        <div data-fit={text !== "m" && text !== "l" ? "one" : undefined} data-off={off.join(" ")} data-bare={off.length === STATS.length || undefined} className={`group/tx pb-24 max-md:[--ind:16px] md:pb-0 ${TEXT[text].css}`}>{children}</div>
        <BottomNav />
        {adding && <AddSheet defaults={adding} onClose={() => setAdding(null)} />}
      </LinkProvider>
      <Toaster />
    </Ctx.Provider>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return <p role="alert" className="mb-4 rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-3 text-sm text-[color:var(--p-error-text)]">{children}</p>;
}

type Tab = "mine" | "boards" | "blocked" | "search" | "admin";
const BASE = "/portal/tasks";
const ADMIN: { href: string; label: string; perm?: TskPerm; /** Also for anyone who runs a board. */ runs?: boolean }[] = [
  { href: `${BASE}/admin/templates`, label: "Templates", perm: "boards", runs: true },
  { href: `${BASE}/admin/statuses`, label: "Statuses", perm: "statuses" },
  { href: `${BASE}/admin/access`, label: "Permissions", perm: "manage_permissions" },
  { href: `${BASE}/admin/settings`, label: "Settings", perm: "settings" },
  { href: `${BASE}/admin/tv`, label: "Shop TV", perm: "boards" },
  { href: `${BASE}/admin/report`, label: "Season report" },  // Leads
  { href: `${BASE}/admin/deleted`, label: "Deleted boards" },  // Leads
];
/** The Admin pages this person can open. */
const useAdmin = () => { const { can, boot } = useTasks(); return ADMIN.filter((t) => (t.perm ? can(t.perm) || (!!t.runs && boot.boards.some((b) => b.manages && !b.archived)) : boot.lead)); };

function useActive(): Tab | null {
  const rest = usePathname().replace(/^\/portal\/tasks\/?/, "");
  if (!rest) return "mine";
  if (rest.startsWith("admin/")) return "admin";
  if (rest.startsWith("b/") || rest === "boards") return "boards";
  return rest === "blocked" || rest === "search" ? rest : null;
}

const Badge = ({ n, className = "" }: { n: number; className?: string }) => (
  <span className={`rounded-full bg-[#b91c1c] px-1.5 text-[0.62rem] font-bold leading-4 text-white ${className}`}>{n > 99 ? "99+" : n}</span>
);

/** The band of tabs under the portal header (md and up). */
function DesktopNav() {
  const { boot: { counts, boards } } = useTasks();
  const active = useActive();
  const admin = useAdmin()[0];
  const tabs: { key: Tab; href: string; label: string; badge?: number }[] = [
    { key: "mine", href: BASE, label: "My tasks", badge: counts.open },
    { key: "boards", href: `${BASE}/boards`, label: "Boards" },
    { key: "blocked", href: `${BASE}/blocked`, label: "Blocked", badge: boards.reduce((n, b) => n + (b.archived ? 0 : b.blocked + b.help), 0) },
    ...(admin ? [{ key: "admin" as Tab, href: admin.href, label: "Admin" }] : []),
  ];
  return (
    <nav className={bandCls} aria-label="Tasks">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined}
          className={tabCls(t.key === active)}>
          {t.label}{!!t.badge && <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-[7px] py-px text-[11px] text-[color:var(--p-cta-text)]">{t.badge}</span>}
        </Link>
      ))}
      <Link href={`${BASE}/search`} aria-current={active === "search" ? "page" : undefined}
        className={`ml-auto ${tabCls(active === "search")}`}>Search</Link>
    </nav>
  );
}

function BottomNav() {
  const { add, boot: { counts } } = useTasks();
  const active = useActive();
  const admin = useAdmin();
  const item = (key: Tab, href: string, icon: string, label: string, badge = 0) => (
    <Link href={href} aria-current={key === active ? "page" : undefined} className={slot}>
      <span aria-hidden className="text-lg leading-none">{icon}</span>
      <span className={slotLabel(key === active)}>{label}</span>
      {badge > 0 && <Badge n={badge} className="absolute left-1/2 top-1 ml-1.5" />}
    </Link>
  );
  return (
    <nav aria-label="Tasks" className={`${barCls} ${admin.length ? "grid-cols-6" : "grid-cols-5"}`}>
      {item("mine", BASE, "⌂", "Mine", counts.overdue + counts.review)}
      {item("boards", `${BASE}/boards`, "▦", "Boards")}
      <button type="button" onClick={() => add()} className={slot}>
        <span aria-hidden className="text-lg leading-none">＋</span><span className={slotLabel(false)}>Add</span>
      </button>
      {item("blocked", `${BASE}/blocked`, "⛓\uFE0E", "Blocked", counts.help + counts.blocked)}
      {item("search", `${BASE}/search`, "⌕", "Search")}
      {admin.length > 0 && <AdminSlot items={admin} on={active === "admin"} />}
    </nav>
  );
}

/** Phone "+" button. Tucks into the right edge while scrolling down, like Inventory's. */
export function AddFab({ defaults }: { defaults?: AddDefaults }) {
  const { add } = useTasks();
  const [tucked, setTucked] = useTucked();
  return (
    <>
      <div aria-hidden className="h-20 md:hidden" />
      <button type="button" aria-label="New task" onClick={() => add(defaults)} onFocus={() => setTucked(false)}
        className={`fixed bottom-24 right-4 z-30 grid size-14 place-items-center rounded-full bg-[color:var(--p-cta-bg)] text-3xl font-bold text-[color:var(--p-cta-text)] shadow-lg transition-transform duration-200 motion-reduce:transition-none md:hidden ${
          tucked ? "translate-x-[calc(100%-0.25rem)] opacity-80" : ""}`}>+</button>
    </>
  );
}

export { Seg, h1Cls };

/** Tabs, then the page. `title` is optional for pages that draw their own heading. */
export function TaskPage({ title, sub, actions, aside, children }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <>
      <DesktopNav />
      <div className={aside ? "xl:grid xl:grid-cols-[minmax(0,1fr)_520px]" : ""}>
        <main className={`min-w-0 px-4 py-5 text-[color:var(--p-text)] md:px-7 md:py-[22px] ${aside ? "transition-opacity xl:opacity-55 xl:hover:opacity-100 xl:focus-within:opacity-100" : ""}`}>
          {title && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <div className="min-w-0"><h1 className={h1Cls}>{title}</h1>{sub && <div className="text-[13.5px] text-[color:var(--t-muted)]">{sub}</div>}</div>
              {actions}
            </div>
          )}
          {children}
        </main>
        {aside}
      </div>
    </>
  );
}

/** The row of Admin pages. */
export function AdminNav() {
  const items = useAdmin();
  const path = usePathname();
  return <Seg label="Admin" items={items.map((t) => ({ key: t.href, label: t.label, href: t.href }))} active={path} />;
}
