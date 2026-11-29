"use client";
import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ListItem } from "@/lib/funding-server";
import { GROUPS, KINDS, PRIORITIES, money, seasonLabel, type StatusGroup } from "@/lib/funding";
import { saveView, deleteView } from "../actions";
import { Due, FunderLogo, KindChip, People, ProgressBar, StatusPill, btnCta, btnGhost, btnSmall, faint, inputBase, muted } from "../_components/ui";

type SortKey = "name" | "kind" | "status" | "due" | "asked" | "awarded" | "progress" | "who" | "recurs" | "season" | "priority" | "updated";
type Col = { key: SortKey; label: string; num?: boolean; optional?: boolean; amounts?: boolean };

const COLS: Col[] = [
  { key: "name", label: "Opportunity" },
  { key: "kind", label: "Kind" },
  { key: "status", label: "Status" },
  { key: "due", label: "Next due" },
  { key: "asked", label: "Asked", num: true, amounts: true },
  { key: "awarded", label: "Awarded", num: true, amounts: true },
  { key: "progress", label: "Progress", num: true },
  { key: "who", label: "Assigned" },
  { key: "recurs", label: "Recurs" },
  { key: "season", label: "Season" },
  { key: "priority", label: "Priority", optional: true },
  { key: "updated", label: "Last activity", optional: true },
];

const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };
const LS_COLLAPSED = "grn-collapsed";
const LS_COLS = "grn-cols";

// Per-browser preferences (collapsed groups, extra columns) kept in localStorage.
const LS_EVENT = "grn-ls";
function subscribeLS(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(LS_EVENT, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(LS_EVENT, cb); };
}
function useLS(k: string, fallback: string): string {
  return useSyncExternalStore(
    subscribeLS,
    () => { try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; } },
    () => fallback,
  );
}
function writeLS(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)); window.dispatchEvent(new Event(LS_EVENT)); } catch { /* private window */ }
}
function parseList(raw: string): string[] {
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

export interface SavedView { id: string; name: string; query: string; shared: boolean; mine: boolean }

export default function ItemsView({
  items, today, meId, amounts, statuses, people, savedViews, canShare, canExport, season,
}: {
  items: ListItem[];
  today: string;
  meId: string;
  amounts: boolean;
  statuses: { key: string; label: string; grp: StatusGroup }[];
  people: { id: string; name: string }[];
  savedViews: SavedView[];
  canShare: boolean;
  canExport: boolean;
  season: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [, startTransition] = useTransition();

  const get = (k: string) => params.get(k) ?? "";
  const list = (k: string) => (get(k) ? get(k).split(",") : []);
  const view = get("view") === "table" ? "table" : "blocks";
  const q = get("q");
  const kinds = list("kind");
  const sts = list("status");
  const who = get("who");
  const recurs = get("recurs");
  const due = get("due");
  const min = get("min");
  const max = get("max");
  const sort = (get("sort") || "due") as SortKey;
  const dir = get("dir") === "desc" ? -1 : 1;

  const [search, setSearch] = useState(q);
  const [lastQ, setLastQ] = useState(q);
  if (q !== lastQ) { setLastQ(q); setSearch(q); }

  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === "") p.delete(k);
      else p.set(k, v);
    }
    startTransition(() => router.replace(`${path}?${p.toString()}`, { scroll: false }));
  };

  // Debounced search into the address.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSearch = (v: string) => {
    setSearch(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => set({ q: v || null }), 250);
  };

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return items.filter((i) => {
      if (t && !`${i.title} ${i.funder.name} ${i.categories.join(" ")} ${i.statusLabel}`.toLowerCase().includes(t)) return false;
      if (kinds.length && !kinds.includes(i.kind)) return false;
      if (sts.length && !sts.includes(i.status)) return false;
      if (who === "me" && !i.assignees.some((a) => a.id === meId)) return false;
      if (who && who !== "me" && !i.assignees.some((a) => a.id === who)) return false;
      if (recurs === "yes" && !i.recurring) return false;
      if (recurs === "no" && i.recurring) return false;
      if (due) {
        const d = i.next?.date;
        if (!d) return false;
        if (due === "overdue" && d >= today) return false;
        if (due === "7" && (d < today || d > plus(today, 7))) return false;
        if (due === "30" && (d < today || d > plus(today, 30))) return false;
      }
      if (amounts && min && (i.asked ?? 0) < Number(min)) return false;
      if (amounts && max && (i.asked ?? 0) > Number(max)) return false;
      return true;
    });
  }, [items, q, kinds, sts, who, recurs, due, min, max, today, meId, amounts]);

  const statusOrder = useMemo(() => new Map(statuses.map((s, k) => [s.key, k])), [statuses]);
  const sorted = useMemo(() => {
    const val = (i: ListItem): string | number => {
      switch (sort) {
        case "name": return `${i.funder.name} ${i.title}`.toLowerCase();
        case "kind": return i.kind;
        case "status": return statusOrder.get(i.status) ?? 99;
        case "due": return i.next?.date ?? "9999";
        case "asked": return i.asked ?? -1;
        case "awarded": return i.awarded ?? -1;
        case "progress": return i.progress.pct;
        case "who": return i.assignees[0]?.name.toLowerCase() ?? "~";
        case "recurs": return i.recurring ? 0 : 1;
        case "season": return i.season;
        case "priority": return PRIORITY_ORDER[i.priority] ?? 9;
        case "updated": return i.updatedAt;
      }
    };
    return [...filtered].sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [filtered, sort, dir, statusOrder]);

  const collapsedRaw = useLS(LS_COLLAPSED, '["closed"]');
  const extraRaw = useLS(LS_COLS, "[]");
  const collapsed = useMemo(() => parseList(collapsedRaw), [collapsedRaw]);
  const extraCols = useMemo(() => parseList(extraRaw), [extraRaw]);
  const toggleGroup = (g: string, open: boolean) => {
    const next = open ? collapsed.filter((c) => c !== g) : [...new Set([...collapsed, g])];
    writeLS(LS_COLLAPSED, next);
  };
  const cols = COLS.filter((c) => (!c.amounts || amounts) && (!c.optional || extraCols.includes(c.key)));

  const activeFilters = [q, kinds.length, sts.length, who, recurs, due, min, max].filter(Boolean).length;
  const [openFilter, setOpenFilter] = useState<SortKey | null>(null);
  const [showCols, setShowCols] = useState(false);
  const [viewName, setViewName] = useState("");
  const [saveMsg, setSaveMsg] = useState("");

  const currentQuery = (() => {
    const p = new URLSearchParams(params.toString());
    p.delete("season");
    return p.toString();
  })();

  return (
    <div className="mt-6 flex flex-col gap-4">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded border border-[color:var(--p-border-strong)]" role="group" aria-label="View">
          {(["blocks", "table"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => set({ view: v === "blocks" ? null : "table" })}
              className={`px-3 py-1.5 font-mono text-[0.7rem] uppercase tracking-[0.1em] ${view === v ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]"}`}>
              {v === "blocks" ? "Blocks" : "Explorer"}
            </button>
          ))}
        </div>
        <input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search funders, titles, tags"
          aria-label="Search" className={`${inputBase} min-w-[180px] flex-1`} />
        <select aria-label="Kind" className={inputBase} value={kinds.length === 1 ? kinds[0] : ""} onChange={(e) => set({ kind: e.target.value || null })}>
          <option value="">All kinds</option>
          {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[color:var(--p-cta-bg)]" checked={who === "me"} onChange={(e) => set({ who: e.target.checked ? "me" : null })} />
          Only mine
        </label>
        {activeFilters > 0 && (
          <button type="button" className={btnSmall} onClick={() => set({ q: null, kind: null, status: null, who: null, recurs: null, due: null, min: null, max: null })}>
            Clear {activeFilters} filter{activeFilters === 1 ? "" : "s"}
          </button>
        )}
      </div>

      {/* saved views */}
      {(savedViews.length > 0 || view === "table") && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`font-mono text-[0.62rem] uppercase tracking-[0.12em] ${faint}`}>Views</span>
          <Link href={`${path}?season=${season}`} className={`rounded-full border px-2.5 py-0.5 text-xs ${!currentQuery ? "border-transparent bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[color:var(--p-border-strong)]"}`}>All</Link>
          <button type="button" onClick={() => set({ who: "me" })} className="rounded-full border border-[color:var(--p-border-strong)] px-2.5 py-0.5 text-xs">Mine</button>
          <button type="button" onClick={() => set({ due: "30", view: "table", sort: "due", dir: null })} className="rounded-full border border-[color:var(--p-border-strong)] px-2.5 py-0.5 text-xs">Due in 30 days</button>
          <button type="button" onClick={() => set({ recurs: "yes", status: "prospect", view: "table" })} className="rounded-full border border-[color:var(--p-border-strong)] px-2.5 py-0.5 text-xs">Recurring, not started</button>
          {savedViews.map((v) => (
            <span key={v.id} className={`inline-flex items-center rounded-full border text-xs ${currentQuery === v.query ? "border-transparent bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[color:var(--p-border-strong)]"}`}>
              <Link href={`${path}?season=${season}&${v.query}`} className="px-2.5 py-0.5">{v.name}{v.shared ? " ·team" : ""}</Link>
              {v.mine && <button type="button" aria-label={`Delete view ${v.name}`} className="pr-2 opacity-70 hover:opacity-100" onClick={() => startTransition(() => deleteView(v.id))}>×</button>}
            </span>
          ))}
          {currentQuery && (
            <form className="inline-flex items-center gap-1" onSubmit={(e) => {
              e.preventDefault();
              const shared = (e.currentTarget.elements.namedItem("shared") as HTMLInputElement | null)?.checked ?? false;
              startTransition(async () => {
                const r = await saveView(viewName, currentQuery, shared);
                setSaveMsg(r.error ?? "Saved");
                if (!r.error) setViewName("");
              });
            }}>
              <input value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="Name this view" aria-label="View name" className={`${inputBase} w-36 py-0.5 text-xs`} />
              {canShare && <label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" name="shared" /> team</label>}
              <button type="submit" className={btnSmall} disabled={!viewName.trim()}>Save view</button>
              {saveMsg && <span className={`text-xs ${muted}`}>{saveMsg}</span>}
            </form>
          )}
        </div>
      )}

      <p className={`text-xs ${muted}`}>{sorted.length} of {items.length} {season === "all" ? "records" : `records in ${seasonLabel(season)}`}</p>

      {view === "blocks" ? (
        <div className="flex flex-col gap-3">
          {GROUPS.map((g) => {
            const rows = sorted.filter((i) => i.grp === g.key);
            const sum = rows.reduce((s, i) => s + (g.key === "won" ? i.awarded ?? 0 : i.asked ?? 0), 0);
            const open = !collapsed.includes(g.key);
            return (
              <details key={g.key} open={open} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== open) toggleGroup(g.key, o); }}
                className="portal-surface overflow-hidden rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
                  <span className={`font-mono text-sm transition-transform ${open ? "rotate-90" : ""} ${faint}`} aria-hidden>›</span>
                  <span className="h-5 w-1 rounded" style={{ background: g.color }} aria-hidden />
                  <h2 className="font-display text-[color:var(--p-text)] text-base font-bold">{g.label}</h2>
                  <span className={`font-mono text-xs ${muted}`}>{rows.length}</span>
                  {amounts && sum > 0 && <span className={`ml-auto font-mono text-xs ${muted}`}>{money(sum)} {g.key === "won" ? "awarded" : "asked"}</span>}
                </summary>
                {rows.length === 0 ? (
                  <p className={`border-t border-[color:var(--p-border)] px-4 py-3 text-sm ${muted}`}>Nothing here.</p>
                ) : (
                  <div className="overflow-x-auto border-t border-[color:var(--p-border)]">
                    {rows.map((i) => (
                      <Link key={i.id} href={`/portal/sponsors/items/${i.id}`}
                        className="grid min-w-[760px] grid-cols-[38px_minmax(180px,2.4fr)_90px_130px_120px_minmax(150px,1.3fr)_80px] items-center gap-3 border-b border-[color:var(--p-border)] px-4 py-2.5 last:border-0 hover:bg-[color:var(--p-hint-bg)]">
                        <FunderLogo name={i.funder.name} url={i.funder.logo} />
                        <span className="flex min-w-0 flex-col">
                          <b className="truncate text-sm">{i.funder.name}: {i.title}</b>
                          <span className={`truncate text-xs ${muted}`}>
                            {seasonLabel(i.season)}{i.recurring ? " · ↻ recurring" : ""}{i.confidential ? " · confidential" : ""}{i.priority === "high" ? " · high priority" : ""}
                          </span>
                        </span>
                        <KindChip kind={i.kind} />
                        <StatusPill label={i.statusLabel} color={i.statusColor} />
                        {i.next ? <Due date={i.next.date} today={today} approx={i.next.approx} /> : <span className={`text-xs ${faint}`}>–</span>}
                        <span className="flex items-center gap-2"><span className="flex-1"><ProgressBar {...i.progress} /></span><People people={i.assignees} max={3} /></span>
                        <span className="text-right font-mono text-xs tabular-nums">{amounts ? money(g.key === "won" ? i.awarded : i.asked) : ""}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </details>
            );
          })}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <button type="button" className={btnSmall} aria-expanded={showCols} onClick={() => setShowCols(!showCols)}>Columns</button>
              {showCols && (
                <div className="portal-surface absolute left-0 top-full z-20 mt-1 flex w-48 flex-col gap-1 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-2 text-sm shadow-lg">
                  {COLS.filter((c) => c.optional).map((c) => (
                    <label key={c.key} className="flex items-center gap-2">
                      <input type="checkbox" checked={extraCols.includes(c.key)} onChange={(e) => {
                        const next = e.target.checked ? [...extraCols, c.key] : extraCols.filter((x) => x !== c.key);
                        writeLS(LS_COLS, next);
                      }} />
                      {c.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
            {canExport && <a className={btnSmall} href={`/portal/sponsors/export?season=${season}`}>Export CSV</a>}
          </div>
          <div className="portal-surface overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
            <table className="w-full min-w-[980px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-[color:var(--p-border-strong)] bg-[color:var(--p-hint-bg)]">
                  {cols.map((c) => {
                    const active = sort === c.key;
                    const filterable = ["kind", "status", "due", "who", "recurs", "asked"].includes(c.key);
                    const on =
                      (c.key === "kind" && kinds.length > 0) || (c.key === "status" && sts.length > 0) || (c.key === "due" && !!due) ||
                      (c.key === "who" && !!who) || (c.key === "recurs" && !!recurs) || (c.key === "asked" && !!(min || max));
                    return (
                      <th key={c.key} aria-sort={active ? (dir === 1 ? "ascending" : "descending") : "none"}
                        className={`relative whitespace-nowrap px-3 py-2 text-left font-mono text-[0.64rem] font-normal uppercase tracking-[0.08em] ${muted}`}>
                        <span className="inline-flex items-center gap-1">
                          <button type="button" className="inline-flex items-center gap-1 hover:text-[color:var(--p-accent)]"
                            onClick={() => set({ sort: c.key, dir: active && dir === 1 ? "desc" : null })}>
                            {c.label}<span className={active ? "text-[color:var(--p-accent)]" : faint}>{active ? (dir === 1 ? "↑" : "↓") : "↕"}</span>
                          </button>
                          {filterable && (
                            <button type="button" aria-label={`Filter ${c.label}`} onClick={() => setOpenFilter(openFilter === c.key ? null : c.key)}
                              className={`px-0.5 ${on ? "text-[color:var(--p-accent)]" : faint}`}>▾</button>
                          )}
                        </span>
                        {openFilter === c.key && (
                          <div className="portal-surface absolute left-0 top-full z-20 mt-1 flex w-60 flex-col gap-1.5 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-3 text-left font-body text-sm normal-case tracking-normal text-[color:var(--p-text)] shadow-lg">
                            {c.key === "kind" && KINDS.map((k) => (
                              <Check key={k.key} label={k.label} on={kinds.includes(k.key)} onChange={(v) => set({ kind: toggle(kinds, k.key, v) })} />
                            ))}
                            {c.key === "status" && statuses.map((s) => (
                              <Check key={s.key} label={s.label} on={sts.includes(s.key)} onChange={(v) => set({ status: toggle(sts, s.key, v) })} />
                            ))}
                            {c.key === "due" && [["", "Any"], ["overdue", "Overdue"], ["7", "Next 7 days"], ["30", "Next 30 days"]].map(([v, l]) => (
                              <label key={v} className="flex items-center gap-2"><input type="radio" name="due" checked={due === v} onChange={() => set({ due: v || null })} />{l}</label>
                            ))}
                            {c.key === "recurs" && [["", "Any"], ["yes", "Recurring"], ["no", "One-time"]].map(([v, l]) => (
                              <label key={v} className="flex items-center gap-2"><input type="radio" name="recurs" checked={recurs === v} onChange={() => set({ recurs: v || null })} />{l}</label>
                            ))}
                            {c.key === "who" && (
                              <select className={inputBase} value={who} onChange={(e) => set({ who: e.target.value || null })} aria-label="Assigned to">
                                <option value="">Anyone</option>
                                <option value="me">Me</option>
                                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                              </select>
                            )}
                            {c.key === "asked" && (
                              <div className="flex items-center gap-2">
                                <input className={`${inputBase} w-20`} inputMode="numeric" placeholder="min" defaultValue={min} onBlur={(e) => set({ min: e.target.value.replace(/\D/g, "") || null })} aria-label="Minimum" />
                                <span>to</span>
                                <input className={`${inputBase} w-20`} inputMode="numeric" placeholder="max" defaultValue={max} onBlur={(e) => set({ max: e.target.value.replace(/\D/g, "") || null })} aria-label="Maximum" />
                              </div>
                            )}
                            <button type="button" className={`${btnGhost} mt-1 py-1 text-xs`} onClick={() => setOpenFilter(null)}>Done</button>
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 && (
                  <tr><td colSpan={cols.length} className={`px-3 py-6 text-center ${muted}`}>No records match these filters.</td></tr>
                )}
                {sorted.map((i) => (
                  <tr key={i.id} className="border-b border-[color:var(--p-border)] last:border-0 hover:bg-[color:var(--p-hint-bg)]">
                    {cols.map((c) => (
                      <td key={c.key} className={`whitespace-nowrap px-3 py-2 ${c.num ? "text-right font-mono tabular-nums" : ""}`}>
                        {cell(c.key, i, today)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {items.length === 0 && (
        <div className="text-center">
          <p className={muted}>No records for this season yet.</p>
          <Link href="/portal/sponsors/items/new" className={`${btnCta} mt-3 inline-block`}>Add the first one</Link>
        </div>
      )}
    </div>
  );
}

function cell(key: SortKey, i: ListItem, today: string) {
  switch (key) {
    case "name":
      return (
        <Link href={`/portal/sponsors/items/${i.id}`} className="hover:underline">
          <b>{i.funder.name}</b> · {i.title}
        </Link>
      );
    case "kind": return <KindChip kind={i.kind} />;
    case "status": return <StatusPill label={i.statusLabel} color={i.statusColor} />;
    case "due": return i.next ? <Due date={i.next.date} today={today} approx={i.next.approx} /> : <span className={faint}>–</span>;
    case "asked": return money(i.asked);
    case "awarded": return money(i.awarded);
    case "progress": return <div className="w-[110px]"><ProgressBar {...i.progress} /></div>;
    case "who": return <People people={i.assignees} max={3} />;
    case "recurs": return i.recurring ? <span className="font-mono text-xs text-[color:var(--p-accent)]">↻ {i.cadence === "twice_yearly" ? "Twice a year" : i.cadence === "rolling" ? "Rolling" : "Yearly"}</span> : <span className={`text-xs ${muted}`}>One-time</span>;
    case "season": return <span className="font-mono text-xs">{seasonLabel(i.season)}</span>;
    case "priority": return PRIORITIES.find((p) => p.key === i.priority)?.label ?? i.priority;
    case "updated": return <span className="font-mono text-xs">{new Date(i.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>;
  }
}

function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function toggle(list: string[], v: string, on: boolean): string | null {
  const next = on ? [...new Set([...list, v])] : list.filter((x) => x !== v);
  return next.length ? next.join(",") : null;
}

function plus(ymd: string, n: number): string {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
