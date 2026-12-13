"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { codeFromScan, partHref, type PartRow } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { useInv } from "./shell";
import { Loading, PartLine, btnCta, card, inputCls } from "./ui";

const CHIPS = [
  { label: "Low stock", add: "low" },
  { label: "Location", add: "loc:" },
  { label: "Category", add: "cat:" },
  { label: "Vendor", add: "vendor:" },
];

/** Search as you type: 2+ characters, 250 ms pause, previous request cancelled, 20 results. */
export function SearchBox({ autoFocus }: { autoFocus?: boolean }) {
  const { can } = useInv();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setRows] = useState<PartRow[] | null>(null);
  const [loading, setBusy] = useState(false);
  const [error, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2 && t !== "low") { ctl.current?.abort(); return; }
    const timer = setTimeout(async () => {
      ctl.current?.abort();
      const c = new AbortController();
      ctl.current = c;
      setBusy(true); setErr(null);
      try {
        setRows(await rpc<PartRow[]>("inv_search", { q: t, lim: 20 }, c.signal));
      } catch (e) {
        if (!c.signal.aborted) setErr(errMsg(e));
      } finally {
        if (!c.signal.aborted) setBusy(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  const enter = async () => {
    const t = q.trim();
    if (rows?.length === 1) return router.push(partHref(rows[0]!.code));
    // A typed or pasted code (P-7K3D, C-41, B3, or a label link) jumps straight there.
    const c = codeFromScan(t);
    if (c && !t.includes(" ")) {
      const hit = await rpc<{ kind: string; code: string } | null>("inv_lookup", { p_code: c.code }).catch(() => null);
      if (hit) router.push(hit.kind === "location" ? `/portal/inventory/l/${encodeURIComponent(hit.code)}` : partHref(hit.code));
    }
  };

  const active = q.trim().length >= 2 || q.trim() === "low";
  const rows = active ? found : null;
  const busy = active && loading;
  const err = active ? error : null;
  const none = rows && rows.length === 0 && !busy;
  return (
    <div>
      <form role="search" onSubmit={(e) => { e.preventDefault(); enter(); }} className="flex gap-2">
        <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus}
          placeholder="Search name, size, bin, vendor, tag" aria-label="Search parts" enterKeyHint="search"
          className={`${inputCls} min-h-12 flex-1 text-base`} />
        <Link href="/portal/inventory/scan" className={`${btnCta} grid min-h-12 min-w-12 place-items-center`} aria-label="Scan a barcode or QR code">Scan</Link>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {CHIPS.map((c) => (
          <button key={c.add} type="button" onClick={() => { setQ((v) => `${c.add}${c.add.endsWith(":") ? "" : " "}${v.replace(/^\s+/, "")}`.trimStart()); input.current?.focus(); }}
            className="rounded-full border border-[color:var(--p-border-strong)] px-3 py-1 text-xs text-[color:var(--p-accent)]">{c.label}</button>
        ))}
      </div>
      {(rows || busy || err) && (
        <div className={`${card} mt-3 px-3`} aria-live="polite">
          {err && <p className="py-3 text-sm text-[color:var(--p-error-text)]">{err}</p>}
          {busy && !rows && <div className="py-3"><Loading rows={3} /></div>}
          {rows && rows.length > 0 && (
            <div className="divide-y divide-[color:var(--p-border)]">{rows.map((p) => <PartLine key={p.id} p={p} />)}</div>
          )}
          {none && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm text-[color:var(--p-text-muted)]">
              <span>Nothing matches “{q.trim()}”.</span>
              {can("add_parts") ? (
                <Link href={`/portal/inventory/new?name=${encodeURIComponent(q.trim())}`} className="font-semibold text-[color:var(--p-accent)] underline">Create part “{q.trim()}”</Link>
              ) : can("request_edits") ? (
                <Link href={`/portal/inventory/new?name=${encodeURIComponent(q.trim())}`} className="font-semibold text-[color:var(--p-accent)] underline">Suggest a part</Link>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
