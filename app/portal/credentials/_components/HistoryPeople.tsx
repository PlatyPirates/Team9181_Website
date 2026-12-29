"use client";
import { useEffect, useState } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import { box } from "@/components/portal/look-classes";
import { errorBox, muted } from "@/app/portal/inventory/_components/ui";

interface Person { id: string; name: string; on: boolean }

/** Team Admins pick which other Leads see the history. */
export function HistoryPeople() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { rpc<Person[]>("cred_history_people").then(setPeople).catch((e) => setErr(errMsg(e))); }, []);
  const set = async (id: string, on: boolean) => {
    const tick = (v: boolean) => setPeople((l) => l!.map((p) => (p.id === id ? { ...p, on: v } : p)));
    setBusy(id); setErr(null); setSaved(null); tick(on);
    try {
      await rpc("cred_history_allow", { p_member: id, p_on: on });
      setSaved(id);
    } catch (e) { tick(!on); setErr(errMsg(e)); } finally { setBusy(null); }
  };
  return (
    <section className={`${box} mb-5 p-4 text-sm text-[color:var(--p-text)]`}>
      <h2 className="text-base font-bold text-[color:var(--p-text)]">Who can see the history</h2>
      <p className={muted}>Team Admins always can. Tick a Lead to let them see it too, for the accounts they can manage.</p>
      {err && <p role="alert" className={`${errorBox} mt-2`}>{err}</p>}
      {people && (people.length === 0 ? <p className="mt-2">There are no other Leads right now.</p> : (
        <ul className="mt-2 flex flex-wrap gap-x-6">
          {people.map((p) => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-2 py-1.5">
                <input type="checkbox" className="size-4" checked={p.on} disabled={busy !== null} onChange={(e) => set(p.id, e.target.checked)} />{p.name}
                {saved === p.id && <span role="status" className="text-xs font-semibold text-[#15803d] [[data-portal-theme=dark]_&]:text-[#86efac]">✓ Saved</span>}
              </label>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}
