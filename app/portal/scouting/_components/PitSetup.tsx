"use client";
// Pit screen: open it on this device, or pair a TV, tablet or laptop with a link and a PIN so nobody signs in on it.
import { useEffect, useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { btnCta, btnSmall, card, inputBase, muted, sectionTitle } from "./ui";
import { ago } from "./Tablets";
import { Page, useSave, useScouting, type DeviceRow } from "./shell";

export function PitSetup() {
  const { boot, can, reload } = useScouting();
  const { save, busy, mark } = useSave();
  const list = (boot.devices ?? []).filter((d) => d.pit);
  const [name, setName] = useState("");
  const [copied, setCopied] = useState(false);
  const next = name.trim() || (list.length ? `Pit screen ${list.length + 1}` : "Pit screen");
  const waiting = list.some((d) => d.code);
  // The PIN is used on the other device, so look for it while one is on show.
  useEffect(() => { if (!waiting) return; const t = setInterval(reload, 4000); return () => clearInterval(t); }, [waiting, reload]);
  const code = (d: DeviceRow | null) => save(async () => { await rpc("sct_pit_code", { p_id: d?.id ?? null, p_name: next }); await reload(); setName(""); }, "");
  const link = `${window.location.host}/pit`;
  const copy = async (end: string) => { try { await navigator.clipboard.writeText(`${window.location.origin}/pit${end}`); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* the link is on screen to type */ } };
  const crew = can("pit_view");
  return (
    <Page title="Pit screen" sub="Our matches, queue times, batteries and the live stream, in large type for the pit. Where do you want it?">
      <section className={`${card} mb-4 flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3 p-5`}>
        <div className="min-w-0 flex-1 basis-64"><h2 className={sectionTitle}>{crew ? "Pit Crew" : "On a phone or tablet"}</h2>
          <p className={`mb-0 text-sm ${muted}`}>{crew ? "For phones and tablets: robot problems, the before-match checklist, batteries and repair history. It keeps working with no connection." : "A small pit screen with our matches and queue times. You can also report a robot problem you saw on the field, and the pit crew checks it."}{boot.reports ? <b className="text-[color:var(--p-text)]"> {boot.reports === 1 ? "1 report is" : `${boot.reports} reports are`} waiting to be checked.</b> : null}</p></div>
        <a href="/pit-crew" className={btnCta}>{crew ? "Open Pit Crew" : "Open it"}</a>
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className={`${card} min-w-0 p-5`}>
          <h2 className={sectionTitle}>This device</h2>
          <p className={`mb-4 text-sm ${muted}`}>Opens the full pit screen here, using your sign-in. Best for a laptop.</p>
          <a href="/pit" className={btnCta}>Use this device</a>
        </section>
        <section className={`${card} min-w-0 p-5`}>
          <h2 className={sectionTitle}>Another device</h2>
          <p className={`mb-4 text-sm ${muted}`}>For a TV or shared tablet. It opens a link and takes a PIN once. Nobody signs in on it. To open it like an app, add that page to the Home Screen first and type the PIN in the new icon.</p>
          {can("tablets") ? (
            <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); code(null); }}>
              <input aria-label="Screen name" maxLength={40} className={`${inputBase} min-w-0 flex-1 basis-40`} value={name} placeholder={next} onChange={(e) => setName(e.target.value)} />
              <button className={btnCta} disabled={busy}>Get a PIN</button>{mark}
            </form>
          ) : <p className="text-sm">Ask a Lead for a PIN, then open <b className="break-all">{link}</b> on that device.</p>}
        </section>
      </div>
      {list.length > 0 && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Pit screens</h2>
          <ul className="grid list-none gap-2 p-0">
            {list.map((d) => (
              <li key={d.id} className={`${card} p-4`}>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1 basis-48"><b className="break-words">{d.name}</b><div className={`text-sm ${muted}`}>{d.paired ? `✓ Paired${d.seen ? `. Last on ${ago(d.seen)}` : ""}` : "Not paired yet"}</div></div>
                  <button className={btnSmall} disabled={busy} onClick={() => code(d)}>{d.paired ? "Move to a different device" : "New PIN"}</button>
                  <button className={btnSmall} disabled={busy} onClick={() => { if (window.confirm(`Remove ${d.name}? It goes back to asking for a PIN.`)) save(async () => { await rpc("sct_device_remove", { p_id: d.id }); await reload(); }, "✓ Removed"); }}>Remove</button>
                </div>
                {can("pit_setup") && d.crew !== undefined && (
                  <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4" checked={d.crew} disabled={busy} onChange={(e) => { const on = e.target.checked; save(async () => { await rpc("sct_pit_crew", { p_id: d.id, p_on: on }); await reload(); }); }} />
                    <span>Use it for Pit Crew too. <span className={muted}>Anyone holding it can see and add robot problems. Open <b className="break-all">{link}-crew</b> on it and type the PIN there.</span></span></label>
                )}
                {d.code && (
                  <div className="mt-3 grid gap-4 border-t border-[color:var(--t-row-line)] pt-3 sm:grid-cols-2">
                    <div className="min-w-0"><div className={`text-sm ${muted}`}>1. On that device, open</div><b className="block break-all text-lg">{link}{d.crew && "-crew"}</b><button className={`${btnSmall} mt-1.5`} onClick={() => copy(d.crew ? "-crew" : "")}>{copied ? "✓ Copied" : "Copy link"}</button></div>
                    <div><div className={`text-sm ${muted}`}>2. Type this PIN within 30 minutes</div><span className="font-mono text-4xl font-bold tracking-[0.2em]">{d.code}</span></div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
