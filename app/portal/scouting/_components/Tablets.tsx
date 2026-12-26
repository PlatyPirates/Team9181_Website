"use client";
import { useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { btnCta, btnSmall, card, inputBase, muted } from "@/app/portal/inventory/_components/ui";
import { IconPicker } from "./IconPicker";
import { Page, useSave, useScouting, type DeviceRow } from "./shell";

const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? "just now" : m < 60 ? `${m} minutes ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };

export function TabletsPage() {
  const { boot, reload } = useScouting();
  const { save, busy, mark } = useSave();
  const list = boot.devices ?? [];
  const [name, setName] = useState("");
  const next = name || `Tablet ${list.length + 1}`;
  const code = (d: DeviceRow | null) => save(async () => { await rpc("sct_device_code", { p_id: d?.id ?? null, p_name: next }); await reload(); setName(""); }, "✓ Type the code on the tablet within 30 minutes");
  return (
    <Page title="Tablets" need="tablets" sub="Team tablets aren't signed in as anyone. Pair each one once, on Wi-Fi, and scouts pick their name on it. People's own phones just sign in.">
      <ol className={`${card} mb-5 list-decimal space-y-1 p-4 pl-9`}>
        <li>On the tablet, open <b>team9181.org/scout</b> (or this site&apos;s address with /scout). On an iPad use Safari.</li>
        <li>Add it to the Home Screen, close the browser, and open it from the new icon.</li>
        <li>For a <b>pit screen</b> on a TV, tablet or laptop, open <b>/pit</b> instead and type the code there.</li>
        <li>Type the code from below. When Device says <b>Ready for offline</b>, it&apos;s safe to go.</li>
      </ol>
      <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); code(null); }}>
        <input aria-label="Tablet name" maxLength={40} className={inputBase} value={name} placeholder={next} onChange={(e) => setName(e.target.value)} />
        <button className={btnCta} disabled={busy}>+ Add a tablet</button>{mark}
      </form>
      <ul className="mt-4 grid list-none gap-2 p-0">
        {list.map((d) => (
          <li key={d.id} className={`${card} flex flex-wrap items-center gap-3 p-4`}>
            <div className="min-w-0 flex-1 basis-48"><b>{d.name}</b><div className={`text-sm ${muted}`}>{d.paired ? `Paired${d.seen ? `. Last online ${ago(d.seen)}` : ""}` : "Not paired yet"}</div></div>
            {d.code && <span className="font-mono text-3xl font-bold tracking-[0.2em]">{d.code}</span>}
            <button className={btnSmall} disabled={busy} onClick={() => code(d)}>{d.paired ? "Pair a different tablet" : "New code"}</button>
            <button className={btnSmall} disabled={busy} onClick={() => { if (window.confirm(`Remove ${d.name}? It can't send on its own after that. Anything still on it can be scanned by a collector.`)) save(async () => { await rpc("sct_device_remove", { p_id: d.id }); await reload(); }, "✓ Removed"); }}>Remove</button>
          </li>
        ))}
      </ul>
      <IconPicker />
    </Page>
  );
}
