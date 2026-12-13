"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { partHref, shortDate, when } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, Loading, btnCta, btnGhost, btnSmall, card, inputCls, monoLabel, muted } from "./ui";

interface Req {
  id: string; part_id: string | null; code: string | null; name: string; changes: Record<string, unknown>; base: Record<string, unknown>;
  current: Record<string, unknown> | null; note: string | null; status: string; requested_at: string; who: string | null;
  decided_at: string | null; decision_note: string | null; decider: string | null; can_decide: boolean; mine: boolean;
}

const LABELS: Record<string, string> = {
  name: "Name", description: "Description", category_id: "Category", shape: "Shape", size: "Size", specs: "Specs", part_no: "Part number",
  vendor_id: "Vendor", vendor2_id: "Second vendor", url: "Supplier link", unit: "Unit", pack_qty: "Pack size", price: "Price", links: "Links",
  default_location_id: "Default location", min_qty: "Minimum", track_pieces: "Tracked as pieces", keep_uncut: "Keep 1 uncut",
  is_component: "Component", is_assembly: "Assembly", is_virtual: "Virtual", purchasable: "Purchasable", made_in_house: "Made by team",
  consumable: "Consumable", locked: "Locked", subteam: "Subteam", tags: "Tags", notes: "Notes", photos: "Photos", ipn_suffix: "IPN number",
};

export default function Requests() {
  const { ready, refreshCounts } = useInv();
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const [data, setData] = useState<{ tab: string; rows: Req[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rows = data?.tab === tab ? data.rows : null;
  const load = useCallback(() => { rpc<Req[]>("inv_requests", { p_status: tab }).then((r) => setData({ tab, rows: r })).catch((e) => setErr(errMsg(e))); }, [tab]);
  useEffect(() => { if (ready) load(); }, [ready, load]);
  return (
    <InvPage eyebrow="Requests" title="Edit requests" sub="Suggested new parts and edits waiting for an approver.">
      <div className="mb-4 flex gap-1" role="tablist">
        {(["pending", "done"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`rounded-full px-3 py-1.5 text-sm ${tab === t ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border border-[color:var(--p-border-strong)]"}`}>
            {t === "pending" ? "Waiting" : "Decided"}</button>
        ))}
      </div>
      <ErrorLine>{err}</ErrorLine>
      {!rows ? <Loading /> : rows.length === 0 ? <Empty>{tab === "pending" ? "Nothing waiting." : "No decided requests yet."}</Empty> : (
        <div className="grid gap-3">{rows.map((r) => <RequestCard key={r.id} r={r} onDone={() => { load(); refreshCounts(); }} />)}</div>
      )}
    </InvPage>
  );
}

function RequestCard({ r, onDone }: { r: Req; onDone: () => void }) {
  const { catalog } = useInv();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isNew = !r.part_id || r.status !== "pending" && !Object.keys(r.base ?? {}).length;
  const show = (k: string, v: unknown): string => {
    if (v == null || v === "") return "–";
    if (k === "category_id") return catalog?.categories.find((c) => c.id === v)?.name ?? "?";
    if (k === "default_location_id") return catalog?.locations.find((c) => c.id === v)?.code ?? "?";
    if (k === "vendor_id" || k === "vendor2_id") return catalog?.vendors.find((c) => c.id === v)?.name ?? "?";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (k === "photos" && Array.isArray(v)) return `${v.length} photo${v.length === 1 ? "" : "s"}`;
    if (Array.isArray(v)) return v.map((x) => (typeof x === "object" ? (x as { url?: string }).url ?? JSON.stringify(x) : String(x))).join(", ");
    if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([a, b]) => `${a}: ${b}`).join(", ") || "–";
    return String(v);
  };
  // Changed since they asked? Then the "before" no longer matches the part.
  const stale = r.current && Object.keys(r.changes).some((k) => JSON.stringify(r.current![k]) !== JSON.stringify(r.base[k]));
  const decide = async (d: "approve" | "decline" | "withdraw") => {
    setBusy(true); setErr(null);
    try { await rpc("inv_decide_edit", { p_req: r.id, p_decision: d, p_note: note }); onDone(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const keys = Object.keys(r.changes).filter((k) => !isNew || (r.changes[k] != null && r.changes[k] !== "" && !(Array.isArray(r.changes[k]) && !(r.changes[k] as unknown[]).length)));
  return (
    <section className={`${card} p-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold">
          {r.code ? <Link href={partHref(r.code)} className="text-[color:var(--p-text)]">{r.name}</Link> : r.name}
          <span className={`ml-2 font-mono text-[0.62rem] uppercase tracking-[0.12em] ${muted}`}>{r.part_id && !isNew ? "Edit" : "New part"}</span>
        </h2>
        <span className="font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">{r.status}</span>
      </div>
      <p className={`text-sm ${muted}`}>{r.who ?? "Someone"} · {when(r.requested_at)}{r.mine ? " · yours" : ""}</p>
      {r.note && <p className="mt-1 text-sm">“{r.note}”</p>}
      <table className="mt-2 w-full text-sm">
        <tbody>
          {keys.map((k) => (
            <tr key={k} className="border-t border-[color:var(--p-border)] align-top">
              <th className={`${monoLabel} w-32 py-1.5 pr-2 text-left font-normal`}>{LABELS[k] ?? k}</th>
              {!isNew && <td className="py-1.5 pr-2 text-[color:var(--p-text-muted)] line-through">{show(k, r.base[k])}</td>}
              <td className="py-1.5 font-semibold">{show(k, r.changes[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {stale && r.status === "pending" && <p className="mt-2 text-sm text-[#a15c07]">The part changed after this was sent; approving overwrites those fields.</p>}
      {r.decided_at && <p className={`mt-2 text-sm ${muted}`}>{r.status} by {r.decider ?? "–"} · {shortDate(r.decided_at)}{r.decision_note ? ` · “${r.decision_note}”` : ""}</p>}
      {r.status === "pending" && (r.can_decide || r.mine) && (
        <div className="mt-3 grid gap-2">
          {r.can_decide && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className={inputCls} />}
          <ErrorLine>{err}</ErrorLine>
          <div className="flex flex-wrap gap-2">
            {r.can_decide && <button type="button" className={btnCta} disabled={busy} onClick={() => decide("approve")}>Approve</button>}
            {r.can_decide && <button type="button" className={btnGhost} disabled={busy} onClick={() => decide("decline")}>Decline</button>}
            {r.mine && <button type="button" className={btnSmall} disabled={busy} onClick={() => decide("withdraw")}>Withdraw</button>}
          </div>
        </div>
      )}
    </section>
  );
}
