"use client";
// Documentation's tabs and what every page shares, laid out like Tasks and Competition.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import type { Boot, DocPerm, Topic } from "@/lib/docs";
import { errMsg, rpc } from "@/lib/inventory-client";
import { errorBox, muted, okText } from "./ui";

interface Shared { boot: Boot; can: (p: DocPerm) => boolean; reload: () => Promise<void>; topic: (id: string) => Topic | undefined; tops: Topic[]; under: (id: string) => Topic[]; /** "Programming › Swerve" */ topicPath: (id: string) => string }
const Ctx = createContext<Shared | null>(null);
export const useDocs = () => { const v = useContext(Ctx); if (!v) throw new Error("useDocs outside DocsProvider"); return v; };

/** `bare`: inside the Settings app, which has its own heading. */
export function DocsProvider({ bare, children }: { bare?: boolean; children: ReactNode }) {
  const [boot, setBoot] = useState<Boot | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try { setBoot(await rpc<Boot | null>("doc_boot")); setErr(null); } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { Promise.resolve().then(reload); }, [reload]);
  const value = useMemo<Shared | null>(() => {
    if (!boot) return null;
    const by = new Map(boot.topics.map((t) => [t.id, t]));
    const topicPath = (id: string) => { const t = by.get(id), up = t?.parent ? by.get(t.parent) : null; return t ? (up ? `${up.name} › ${t.name}` : t.name) : ""; };
    return { boot, can: (p) => boot.perms.includes(p), reload, topic: (id) => by.get(id), tops: boot.topics.filter((t) => !t.parent), under: (id) => boot.topics.filter((t) => t.parent === id), topicPath };
  }, [boot, reload]);
  if (!value) {
    const note = err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>{boot === null ? "Documentation isn't turned on for your account. Ask a Lead." : "Loading…"}</p>;
    if (bare) return note;
    return (
      <main className="px-4 py-5 md:px-7 md:py-[22px]">
        <h1 className={h1Cls}>Documentation</h1>
        {note}
      </main>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const BASE = "/portal/documentation";
const ADMIN: { href: string; label: string; perm: DocPerm }[] = [
  { href: `${BASE}/folders`, label: "Folders", perm: "folders" }, { href: `${BASE}/topics`, label: "Topics", perm: "organize" }, { href: `${BASE}/access`, label: "Permissions", perm: "manage_permissions" },
  { href: `${BASE}/settings`, label: "Settings", perm: "folders" },
];
type Tab = "home" | "browse" | "media" | "notebook" | "website" | "inbox" | "admin";
const TAB: Record<string, Tab> = { "": "home", browse: "browse", d: "browse", new: "browse", media: "media", albums: "media", notebook: "notebook", inbox: "inbox", folders: "admin", topics: "admin", website: "website", settings: "admin", access: "admin" };

function useNav() {
  const { can } = useDocs();
  const at = usePathname().slice(BASE.length + 1).split("/")[0] ?? "";
  return { at, active: TAB[at] ?? null, admin: ADMIN.filter((a) => can(a.perm)), website: can("website"), inbox: can("check") || can("organize") || can("organize_subteam") };
}

const Count = ({ n }: { n: number }) => (n > 0 ? <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-1.5 py-px text-[11px] font-bold text-[color:var(--p-cta-text)]">{n > 99 ? "99+" : n}<span className="sr-only"> waiting</span></span> : null);

/** The band of tabs under the portal header (md and up), with a search box on every page but Home. */
function DesktopNav() {
  const { boot } = useDocs();
  const { at, active, admin, website, inbox } = useNav();
  const router = useRouter();
  // The Admin pages slide out beside the Admin tab when it's clicked. They start out showing on an Admin page.
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? active === "admin";
  useEffect(() => () => setPicked(null), []);  // Next keeps a page you leave, so it's put back as it was
  const tabs: { key: Tab; href: string; label: ReactNode }[] = [
    { key: "home", href: BASE, label: "Home" }, { key: "browse", href: `${BASE}/browse`, label: "Browse" }, { key: "media", href: `${BASE}/media`, label: "Media" }, { key: "notebook", href: `${BASE}/notebook`, label: "Notebook" },
    ...(website ? [{ key: "website" as Tab, href: `${BASE}/website`, label: "Website" }] : []),
    ...(inbox ? [{ key: "inbox" as Tab, href: `${BASE}/inbox`, label: <>Inbox<Count n={boot.inbox} /></> }] : []),
  ];
  return (
    <nav className={`${bandCls} flex-wrap`} aria-label="Documentation">
      {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={tabCls(t.key === active)}>{t.label}</Link>)}
      {admin.length > 0 && <button type="button" aria-expanded={open} onClick={() => setPicked(!open)} className={tabCls(active === "admin")}>Admin</button>}
      {admin.length > 0 && (
        <div inert={!open} className={`self-center overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "max-w-[28rem] opacity-100" : "max-w-0 opacity-0"}`}>
          <div className="w-max py-1"><Seg label="Admin" active={`${BASE}/${at}`} items={admin.map((a) => ({ key: a.href, ...a }))} /></div>
        </div>
      )}
      {at !== "" && at !== "browse" && at !== "media" && (
        <form role="search" className="ml-auto self-center py-1" onSubmit={(e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get("q")?.toString().trim(); if (q) router.push(`${BASE}/browse?q=${encodeURIComponent(q)}`); }}>
          <input name="q" type="search" placeholder="Search docs" aria-label="Search docs" className="portal-surface w-56 rounded-[10px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3 py-1.5 text-sm text-[color:var(--p-text)] lg:w-72" />
        </form>
      )}
    </nav>
  );
}

const ICONS = {
  home: <path d="m3 11 9-8 9 8M5.5 9.5V20h5v-6h3v6h5V9.5" />, browse: <path d="M4 6h16M4 12h11M4 18h14" />, media: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="m4 18 6-5 4 3 3-2.5 4 4" /></>,
  add: <path d="M12 5v14M5 12h14" />, search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5" /></>, more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.5} />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>;

/** A phone's bar along the bottom. More holds the Notebook, and the Website, Inbox and Admin for the people who have them. */
function BottomNav({ searching }: { searching?: boolean }) {
  const { boot, can } = useDocs();
  const { at, active, admin, website, inbox } = useNav();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => () => setOpen(false), []);
  const more = [{ href: `${BASE}/notebook`, label: "Notebook", n: 0 }, ...(website ? [{ href: `${BASE}/website`, label: "Website", n: 0 }] : []), ...(inbox ? [{ href: `${BASE}/inbox`, label: "Inbox", n: boot.inbox }] : []), ...admin.map((a) => ({ ...a, n: 0 }))];
  const item = (href: string, icon: keyof typeof ICONS, label: string, on: boolean) => (
    <Link href={href} aria-current={on ? "page" : undefined} className={slot}><Icon name={icon} /><span className={slotLabel(on)}>{label}</span></Link>
  );
  return (
    <nav aria-label="Documentation" className={`${barCls} ${can("write") ? "grid-cols-6" : "grid-cols-5"}`}>
      {item(BASE, "home", "Home", active === "home")}
      {item(`${BASE}/browse`, "browse", "Browse", active === "browse" && at !== "new" && !searching)}
      {item(`${BASE}/media`, "media", "Media", active === "media")}
      {can("write") && item(`${BASE}/new`, "add", "Add", at === "new")}
      {item(`${BASE}/browse?find=1`, "search", "Search", !!searching)}
      <div className="relative min-w-0">
        {open && <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 z-0 cursor-default" />}
        <button type="button" onClick={() => setOpen((o) => !o)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)} aria-expanded={open} aria-haspopup="menu" className={`${slot} z-10 w-full`}>
          <Icon name="more" /><span className={slotLabel(active === "inbox" || active === "admin" || active === "website" || active === "notebook")}>More</span>
          {boot.inbox > 0 && <span className="absolute right-[22%] top-1.5 size-2 rounded-full bg-[#b91c1c]"><span className="sr-only">{boot.inbox} in the Inbox</span></span>}
        </button>
        {open && (
          <div role="menu" className="portal-surface absolute bottom-full right-1 z-10 mb-2 w-48 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
            {more.map((i) => (
              <Link key={i.href} role="menuitem" href={i.href} onClick={() => setOpen(false)} aria-current={i.href === path ? "page" : undefined}
                className={`block px-4 py-3 text-sm text-[color:var(--p-text)]! no-underline hover:bg-[color:var(--p-hint-bg)] ${i.href === path ? "font-bold" : ""}`}>{i.label}<Count n={i.n} /></Link>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}

/** Tabs, then the page. */
export function Page({ title, over, sub, actions, need, searching, children }: { title?: ReactNode; over?: ReactNode; sub?: ReactNode; actions?: ReactNode; need?: DocPerm; /** Lights up Search instead of Browse in the phone's bar. */ searching?: boolean; children: ReactNode }) {
  const { can } = useDocs();
  return (
    <>
      <div className="contents print:hidden"><DesktopNav /></div>
      <main className="min-w-0 px-4 py-5 pb-32 text-[color:var(--p-text)] md:px-7 md:py-[22px] md:pb-12">
        {(title || actions) && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">{over && <div className="text-[13px] text-[color:var(--t-muted)]">{over}</div>}{title && <h1 className={h1Cls}>{title}</h1>}{sub && <div className="max-w-3xl text-[13.5px] text-[color:var(--t-muted)]">{sub}</div>}</div>
            {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
          </div>
        )}
        {need && !can(need) ? <p className={muted}>You don&apos;t have permission to open this page.</p> : children}
      </main>
      <div className="contents print:hidden"><BottomNav searching={searching} /></div>
    </>
  );
}

/** Loads when `key` changes; keeps showing the last copy meanwhile when `keep` is set. */
export function useLoad<T>(key: string, load: () => Promise<T>, keep = false): { data: T | null; err: string | null; busy: boolean; reload: () => Promise<void> } {
  const [s, setS] = useState<{ key: string; data: T | null; err: string | null }>({ key: "", data: null, err: null });
  const fn = useRef(load), seq = useRef(0);
  useEffect(() => { fn.current = load; }, [load]);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    try { const data = await fn.current(); if (n === seq.current) setS({ key, data, err: null }); }
    catch (e) { if (n === seq.current) setS((o) => ({ key, data: o.key === key ? o.data : null, err: errMsg(e) })); }
  }, [key]);
  useEffect(() => { Promise.resolve().then(reload); }, [reload]);
  const now = s.key === key;
  return { data: now || keep ? s.data : null, err: now ? s.err : null, busy: !now, reload };
}

/** Runs a save and shows "✓ Saved" or what went wrong beside the button. */
export function useSave() {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = useCallback(async <T,>(f: () => Promise<T>, ok = "✓ Saved"): Promise<T | undefined> => {
    setBusy(true); setMsg(null);
    try {
      const r = await f();
      // Server actions answer { error } instead of throwing.
      if (r && typeof r === "object" && "error" in r && typeof r.error === "string") throw new Error(r.error);
      setMsg(ok ? { text: ok } : null);
      return r;
    } catch (e) { setMsg({ text: errMsg(e), bad: true }); return undefined; } finally { setBusy(false); }
  }, []);
  const mark = msg && <span role={msg.bad ? "alert" : "status"} className={`text-sm font-semibold ${msg.bad ? "text-[color:var(--p-error-text)]" : okText}`}>{msg.text}</span>;
  return { save, busy, mark, clear: () => setMsg(null) };
}
