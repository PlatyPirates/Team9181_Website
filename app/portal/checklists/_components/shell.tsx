"use client";
// What every Checklists page shares: the boot data, what's waiting to be sent, the tabs and the phone bar.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { BASE, type Boot, type ChkPerm, type Person } from "@/lib/checklists";
import { change, errMsg, rpc, useChkPing, useData } from "@/lib/checklists-client";
import { useOps, type Ops } from "@/lib/checklists-store";
import { AdminSlot, Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import { Loading, Toaster, toast } from "@/app/portal/inventory/_components/ui";

interface Chk {
  uid: string; boot: Boot; can: (p: ChkPerm) => boolean; person: (id: string | null | undefined) => Person | undefined;
  /** Goes up when a list changes, here or on someone else's screen. */
  version: number; refresh: () => void;
  /** Run a change; shows the reason if it's refused. Returns undefined when it failed. */
  run: <T = unknown>(fn: string, args: Record<string, unknown>, ok?: string) => Promise<T | undefined>;
  ops: Ops; online: boolean;
  /** A line at the bottom with an Undo. */
  undoable: (text: string, undo: () => void) => void;
}
const Ctx = createContext<Chk | null>(null);
export const useChk = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useChk outside ChecklistsProvider");
  return v;
};

const loadBoot = () => rpc<Boot | null>("chk_boot");
const onNet = (f: () => void) => { window.addEventListener("online", f); window.addEventListener("offline", f); return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); }; };

/** `bare` leaves out the phone bar: the Settings app shows these settings under its own. */
export function ChecklistsProvider({ uid, bare, children }: { uid: string; bare?: boolean; children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useChkPing(refresh);
  const ops = useOps(uid, refresh);
  const online = useSyncExternalStore(onNet, () => navigator.onLine, () => true);
  const { data: boot, error, fresh } = useData<Boot | null>(uid, "boot", loadBoot, version);
  const [undo, setUndo] = useState<{ id: number; text: string; f: () => void } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  const run = useCallback(async <T,>(fn: string, args: Record<string, unknown>, ok?: string) => {
    try {
      const r = await change<T>(fn, args);
      if (ok) toast({ text: ok });
      return (r ?? true) as T;
    } catch (e) {
      toast({ text: errMsg(e), bad: true });
      return undefined;
    } finally { refresh(); }
  }, [refresh]);
  const undoable = useCallback((text: string, f: () => void) => setUndo({ id: Date.now(), text, f }), []);

  const value = useMemo<Chk | null>(() => {
    if (!boot) return null;
    const people = new Map(boot.people.map((p) => [p.id, p])), perms = new Set(boot.perms);
    return { uid, boot, can: (p) => perms.has(p), person: (id) => (id ? people.get(id) : undefined), version, refresh, run, ops, online, undoable };
  }, [uid, boot, version, refresh, run, ops, online, undoable]);

  if (!value) {
    const body = error ? <ErrorBox>{error}</ErrorBox> : fresh ? <ErrorBox>Checklists isn&apos;t turned on for your account. Ask a Lead.</ErrorBox> : online ? <Loading /> : <ErrorBox>No signal, and this phone has no copy of your checklists yet.</ErrorBox>;
    return bare ? body : <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 md:py-10"><h1 className={h1Cls}>Checklists</h1><div className="mt-5">{body}</div></main>;
  }
  if (bare) return <Ctx.Provider value={value}>{children}<Toaster /></Ctx.Provider>;
  return (
    <Ctx.Provider value={value}>
      <div className="pb-24 md:pb-0">{children}</div>
      <BottomNav />
      {undo && (
        <div key={undo.id} role="status" className="fixed inset-x-3 bottom-24 z-[45] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-[#3f0f1a] px-4 py-2 text-sm text-[#fffdf8] shadow-xl md:bottom-6">
          <span className="min-w-0 break-words">{undo.text}</span>
          <button type="button" onClick={() => { undo.f(); setUndo(null); }} className="min-h-10 px-2 font-bold text-[#e0c377]">Undo</button>
        </div>
      )}
      <Toaster />
    </Ctx.Provider>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return <p role="alert" className="!mb-4 rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-3 text-sm text-[color:var(--p-error-text)]">{children}</p>;
}

type Tab = "lists" | "mine" | "templates" | "finished" | "admin";
const ADMIN: { href: string; label: string; perm: ChkPerm }[] = [
  { href: `${BASE}/admin/tv`, label: "Buildspace screen", perm: "screens" },
  { href: `${BASE}/admin/access`, label: "Permissions", perm: "manage_permissions" },
  { href: `${BASE}/admin/settings`, label: "Settings", perm: "settings" },
];
const useAdmin = () => { const { can } = useChk(); return ADMIN.filter((t) => can(t.perm)); };
function useActive(): Tab {
  const rest = usePathname().slice(BASE.length + 1);
  if (rest.startsWith("admin/")) return "admin";
  if (rest.startsWith("templates")) return "templates";
  return rest === "mine" || rest === "finished" ? rest : "lists";
}

function DesktopNav() {
  const { boot: { counts } } = useChk();
  const active = useActive(), admin = useAdmin()[0];
  const tabs: { key: Tab; href: string; label: string; badge?: number }[] = [
    { key: "lists", href: BASE, label: "Lists" }, { key: "mine", href: `${BASE}/mine`, label: "My items", badge: counts.mine },
    { key: "templates", href: `${BASE}/templates`, label: "Templates" }, { key: "finished", href: `${BASE}/finished`, label: "Finished" },
    ...(admin ? [{ key: "admin" as Tab, href: admin.href, label: "Admin" }] : []),
  ];
  return (
    <nav className={bandCls} aria-label="Checklists">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={tabCls(t.key === active)}>
          {t.label}{!!t.badge && <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-[7px] py-px text-[11px] text-[color:var(--p-cta-text)]">{t.badge}</span>}
        </Link>
      ))}
    </nav>
  );
}

function BottomNav() {
  const { boot: { counts } } = useChk();
  const active = useActive(), admin = useAdmin();
  const item = (key: Tab, href: string, icon: string, label: string, badge = 0) => (
    <Link href={href} aria-current={key === active ? "page" : undefined} className={slot}>
      <span aria-hidden className="text-lg leading-none">{icon}</span><span className={slotLabel(key === active)}>{label}</span>
      {badge > 0 && <span className="absolute left-1/2 top-1 ml-1.5 rounded-full bg-[#b91c1c] px-1.5 text-[0.62rem] font-bold leading-4 text-white">{badge > 99 ? "99+" : badge}</span>}
    </Link>
  );
  return (
    <nav aria-label="Checklists" className={`${barCls} ${admin.length ? "grid-cols-5" : "grid-cols-4"}`}>
      {item("lists", BASE, "☑\uFE0E", "Lists", counts.stuck)}
      {item("mine", `${BASE}/mine`, "☺\uFE0E", "Mine", counts.mine)}
      {item("templates", `${BASE}/templates`, "❏", "Templates")}
      {item("finished", `${BASE}/finished`, "⚑\uFE0E", "Finished")}
      {admin.length > 0 && <AdminSlot items={admin} on={active === "admin"} />}
    </nav>
  );
}

/** What's still on this device, and what was refused. */
function Waiting() {
  const { ops: { ops, forget, signin, failing }, online } = useChk();
  const wait = ops.filter((o) => !o.sent && !o.bad).length, bad = ops.filter((o) => o.bad);
  const n = `${wait} change${wait === 1 ? "" : "s"} saved on this device.`;
  const line = signin ? `You've been signed out. ${wait ? `${n} ` : ""}Sign in again and they'll be sent.` : !online || (failing && wait) ? `No signal. ${wait ? `${n} They'll be sent when it's back.` : "You can keep checking things off."}` : null;
  if (!line && !bad.length) return null;
  return (
    <div className="mb-4 grid gap-2 text-sm">
      {line && <p role="status" className="!m-0 rounded-lg border border-[#d97706] bg-[#fef3c7] px-3 py-2 font-semibold text-[#78350f]">{line}</p>}
      {bad.length > 0 && (
        <div role="alert" className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-3 py-2 text-[color:var(--p-error-text)]">
          <div className="min-w-0 flex-1"><b>{bad.length === 1 ? "One change wasn't saved" : `${bad.length} changes weren't saved`}</b>{bad.slice(0, 5).map((o) => <span key={o.id} className="block break-words">{o.title}: {o.bad}</span>)}{bad.length > 5 && <span>+{bad.length - 5} more</span>}</div>
          <button type="button" onClick={forget} className="min-h-10 shrink-0 font-bold underline">OK</button>
        </div>
      )}
    </div>
  );
}

/** Tabs, then the page. */
export function ChkPage({ title, sub, back, actions, children }: { title?: ReactNode; sub?: ReactNode; back?: { href: string; label: string }; actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <DesktopNav />
      <main className="min-w-0 px-4 py-5 text-[color:var(--p-text)] md:px-7 md:py-[22px]">
        <Waiting />
        {back && <Link href={back.href} className="mb-1 inline-block text-[13px] text-[color:var(--t-muted)]! no-underline hover:underline">← {back.label}</Link>}
        {title && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="min-w-0"><h1 className={`${h1Cls} break-words`}>{title}</h1>{sub && <div className="text-[13.5px] text-[color:var(--t-muted)]">{sub}</div>}</div>
            {actions}
          </div>
        )}
        {children}
      </main>
    </>
  );
}

export function AdminNav() {
  const path = usePathname();
  return <Seg label="Admin" items={useAdmin().map((t) => ({ key: t.href, label: t.label, href: t.href }))} active={path} />;
}
