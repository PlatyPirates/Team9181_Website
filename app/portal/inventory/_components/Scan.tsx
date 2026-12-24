"use client";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CODE_FORMATS, codeFromScan, locHref, partHref, type PartRow } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { taskFromScan, taskHref } from "@/lib/tasks";
import { InvPage, useInv } from "./shell";
import { ErrorLine, btnCta, btnGhost, card, inputCls, monoLabel, muted } from "./ui";

// The camera code (and ZXing on iPhone) loads only when this page opens.
const CameraScanner = dynamic(() => import("./Scanner"), { ssr: false });

type Unknown = { value: string; format: string };

/**
 * Scan a label, a manufacturer barcode or a QR code. A known part code, IPN, linked code, piece or bin opens it.
 * Anything else offers "Create a part from this code" and "Link to an existing part".
 */
export default function Scan() {
  const router = useRouter();
  const { can } = useInv();
  const [round, setRound] = useState(0);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [unknown, setUnknown] = useState<Unknown | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const go = async (raw: string, format: string) => {
    setErr(null); setUnknown(null);
    const task = taskFromScan(raw);
    if (task) { router.push(taskHref(task)); return; }
    const c = codeFromScan(raw);
    if (!c) { setErr("That code is empty or too long."); return; }
    if (c.kind === "p") { router.push(partHref(c.code)); return; }
    if (c.kind === "l") { router.push(locHref(c.code)); return; }
    setBusy(true);
    try {
      const hit = await rpc<{ kind: string; code: string } | null>("inv_lookup", { p_code: c.code });
      if (hit) { router.push(hit.kind === "location" ? locHref(hit.code) : partHref(hit.code)); return; }
      setUnknown({ value: c.code, format });
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const again = () => { setUnknown(null); setErr(null); setTyped(""); setRound((r) => r + 1); };
  const canCreate = can("add_parts") || can("request_edits");
  const canLink = can("edit_parts");

  return (
    <InvPage eyebrow="Scan" title="Scan a code" sub="Inventory labels, IPN QR codes, the barcode / QR code already on a part's package, or a printed task card.">
      <div className="grid max-w-md gap-4">
        {!unknown && <CameraScanner key={round} onScan={go} />}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) go(typed, "typed"); }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type a code, or use a USB scanner here"
            aria-label="Code" autoCapitalize="characters" autoComplete="off" className={`${inputCls} min-h-12 min-w-0 flex-1 font-mono`} />
          <button type="submit" disabled={busy} className={btnCta}>{busy ? "…" : "Go"}</button>
        </form>
        <ErrorLine>{err}</ErrorLine>

        {unknown && (
          <section className={`${card} grid gap-3 p-4`} aria-live="polite">
            <div>
              <div className={monoLabel}>Not linked to any part{unknown.format && unknown.format !== "typed" ? ` · ${CODE_FORMATS[unknown.format] ?? unknown.format}` : ""}</div>
              <p className="mt-1 break-all font-mono text-lg font-bold">{unknown.value}</p>
            </div>
            {canCreate || canLink ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {canCreate && (
                  <button type="button" className={btnCta}
                    onClick={() => {
                      // A two-line QR ("ABC-123\nPart name") fills in the name too.
                      const lines = unknown.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
                      const name = lines.length > 1 ? lines.slice(1).join(" ") : "";
                      router.push(`/portal/inventory/new?code=${encodeURIComponent(unknown.value)}&fmt=${encodeURIComponent(unknown.format)}${name ? `&name=${encodeURIComponent(name)}` : ""}`);
                    }}>
                    + Create new part
                  </button>
                )}
                {canLink && <LinkPicker code={unknown} onLinked={(partCode) => router.push(partHref(partCode))} />}
              </div>
            ) : <p className={`text-sm ${muted}`}>Ask a student leader or mentor to link this code to a part.</p>}
            <button type="button" className={`${btnGhost} justify-self-start`} onClick={again}>Scan another</button>
          </section>
        )}
      </div>
    </InvPage>
  );
}

/** "Link to existing part": search, pick, attach the scanned code. */
function LinkPicker({ code, onLinked }: { code: Unknown; onLinked: (partCode: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PartRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => rpc<PartRow[]>("inv_search", { q, lim: 10 }).then(setHits).catch((e) => setErr(errMsg(e))), 250);
    return () => clearTimeout(t);
  }, [q]);

  if (!open) return <button type="button" className={btnGhost} onClick={() => setOpen(true)}>Link to existing part</button>;
  const link = async (p: PartRow) => {
    setBusy(p.id); setErr(null);
    try {
      await rpc("inv_add_code", { p_part: p.id, p_code: code.value, p_format: code.format, p_label: null });
      onLinked(p.code);
    } catch (e) { setErr(errMsg(e)); setBusy(null); }
  };
  return (
    <div className="grid gap-2 sm:col-span-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="Search the part to link" aria-label="Search parts" className={inputCls} />
      <ul className="grid gap-1">
        {(q.trim().length < 2 ? [] : hits).map((h) => (
          <li key={h.id}>
            <button type="button" disabled={!!busy} onClick={() => link(h)}
              className="flex w-full min-w-0 items-baseline gap-2 rounded px-2 py-2 text-left text-sm hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50">
              <span className="min-w-0 flex-1 truncate"><b>{h.name}</b> <span className={muted}>{h.size_line}</span></span>
              <span className="shrink-0 font-mono text-xs">{busy === h.id ? "Linking…" : h.ipn ?? h.code}</span>
            </button>
          </li>
        ))}
        {q.trim().length >= 2 && hits.length === 0 && <li className={`px-2 text-sm ${muted}`}>No matches yet.</li>}
      </ul>
      <ErrorLine>{err}</ErrorLine>
    </div>
  );
}
