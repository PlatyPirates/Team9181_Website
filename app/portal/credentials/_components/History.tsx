"use client";
import { useEffect, useState } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import { logLine, when, type CredLog } from "@/lib/credentials";
import { box } from "@/components/portal/look-classes";
import { btnGhost, errorBox, muted } from "@/app/portal/inventory/_components/ui";

/** Who did what, newest first: for one item, or for everything this Lead looks after. */
export function History({ item }: { item?: string }) {
  const [rows, setRows] = useState<CredLog[] | null>(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    rpc<CredLog[]>("cred_history", { p_item: item ?? null }).then((r) => { if (live) { setRows(r); setMore(r.length === 100); } }).catch((e) => live && setErr(errMsg(e)));
    return () => { live = false; };
  }, [item]);
  const older = async () => {
    setBusy(true);
    try {
      const r = await rpc<CredLog[]>("cred_history", { p_item: item ?? null, p_before: rows!.at(-1)!.id });
      setRows([...rows!, ...r]); setMore(r.length === 100);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  if (err) return <p role="alert" className={errorBox}>{err}</p>;
  if (!rows) return <p className={muted}>Loading…</p>;
  if (!rows.length) return <p className={muted}>Nothing yet.</p>;
  return (
    <div>
      <ul className={item ? "text-sm" : `${box} px-4 py-1 text-sm`}>
        {rows.map((l) => (
          <li key={l.id} className="border-b border-[color:var(--p-border)] py-2 last:border-b-0">
            {!item && <b className="block break-words">{l.title}</b>}
            <span className="break-words">{l.who} {logLine(l)}</span>
            <span className={`block text-xs ${muted}`}>{when(l.at)}</span>
          </li>
        ))}
      </ul>
      {more && <button type="button" className={`${btnGhost} mt-3`} disabled={busy} onClick={older}>{busy ? "Loading…" : "Show older"}</button>}
    </div>
  );
}
