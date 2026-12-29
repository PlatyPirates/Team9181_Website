"use client";
import { useCallback, useEffect, useState } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import { parts, payDue, protonCsv, type CredExport, type CredItem, type CredList } from "@/lib/credentials";
import { todayCT } from "@/lib/funding";
import { box, solidBtn } from "@/components/portal/look-classes";
import { Confirm, Toaster, btnGhost, btnSmall, errorBox, inputCls, muted, toast } from "@/app/portal/inventory/_components/ui";
import { ItemForm } from "./ItemForm";
import { ItemSheet } from "./ItemSheet";
import { copySecret, saveFile } from "./secret";
import { CredsShell } from "./shell";

export default function Creds({ lead, history, start }: { lead: boolean; history: boolean; /** Opens this account right away (a link from Finances or the Calendar). */ start: string | null }) {
  const [data, setData] = useState<CredList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(start);
  const [form, setForm] = useState<{ item?: CredItem } | null>(null);
  const [saving, setSaving] = useState<"ask" | "busy" | null>(null);

  const load = useCallback(() => rpc<CredList | null>("cred_list")
    .then((d) => { setData(d ?? { lead: false, admin: false, history: false, can_pay: false, subs: [], items: [], members: null }); setErr(null); }).catch((e) => setErr(errMsg(e))), []);
  useEffect(() => { load(); }, [load]);
  const close = useCallback(() => setOpen(null), []);
  const closeForm = useCallback(() => setForm(null), []);

  const saveAll = async () => {
    setSaving("busy");
    try {
      saveFile("team-credentials.csv", protonCsv(await rpc<CredExport[]>("cred_export")), "text/csv");
      load();
    } catch (e) { toast({ text: errMsg(e), bad: true }); } finally { setSaving(null); }
  };

  const today = todayCT();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (data?.items ?? []).filter((i) => { const t = `${i.title} ${i.category} ${i.username} ${i.url} ${i.about} ${i.details.map((d) => `${d.label} ${d.value ?? ""}`).join(" ")}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  const groups = [...new Set(shown.map((i) => i.category))].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  const item = data?.items.find((i) => i.id === open);

  return (
    <CredsShell active="accounts" history={history} title="Team Credentials"
      sub={lead ? "The team's shared accounts, passwords and keys. Opening or copying one goes in the history." : "Accounts that were shared with you. Opening or copying one goes in the history."}
      actions={data && lead && <>
        {data.admin && data.items.length > 0 && <button type="button" className={btnGhost} onClick={() => setSaving("ask")}>Save a copy</button>}
        <button type="button" className={solidBtn} onClick={() => setForm({})}>+ Add an account</button>
      </>}>
      {err && <p role="alert" className={`${errorBox} mb-3`}>{err} <button type="button" className="underline" onClick={load}>Try again</button></p>}
      {!data ? !err && <p className={muted}>Loading…</p> : data.items.length === 0 ? (
        <div className={`${box} p-6 text-center text-sm`}>{lead ? "Nothing here yet. Add the first account, like the website host or the team's Google account." : "Nothing is shared with you right now."}</div>
      ) : <>
        <input type="search" aria-label="Search" placeholder="Search names, emails, devices…" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} mb-4 max-w-md`} />
        {shown.length === 0 && <p className={muted}>Nothing matches.</p>}
        <div className="grid grid-cols-1 gap-5">
          {groups.map((g) => (
            <section key={g || "-"} className="min-w-0" aria-label={g || "Other"}>
              {(groups.length > 1 || g) && <h2 className="mb-1.5 text-sm font-bold text-[color:var(--p-text)]">{g || "Other"}</h2>}
              <ul className={`${box} divide-y divide-[color:var(--p-border)] overflow-hidden`}>
                {shown.filter((i) => i.category === g).map((i) => {
                  const first = parts(i)[0];
                  return (
                    <li key={i.id} className="flex items-center gap-2 pr-3 hover:bg-[color:var(--p-hint-bg)]">
                      <button type="button" onClick={() => setOpen(i.id)} className="min-w-0 flex-1 px-4 py-3 text-left text-[color:var(--p-text)]">
                        <span className="block truncate font-semibold">{i.title}</span>
                        <span className={`block truncate text-xs ${muted}`}>{[i.username || i.url.replace(/^https?:\/\//, ""), i.audience === "admins" && lead && "Team Admins only", !!i.people?.length && `Shared with ${i.people.length}`].filter(Boolean).join(" · ") || (i.kind === "key" ? "Private key" : "Private note")}</span>
                        {payDue(i.pay, today) && <span className="block text-xs font-semibold text-[#b45309] [[data-portal-theme=dark]_&]:text-[#fbbf24]">{payDue(i.pay, today)}</span>}
                        {!!i.lost?.length && <span className="block text-xs font-semibold text-[#b45309] [[data-portal-theme=dark]_&]:text-[#fbbf24]">Time to change it</span>}
                      </button>
                      {i.url && <a href={i.url} target="_blank" rel="noopener noreferrer" className={`${btnSmall} shrink-0`} aria-label={`Open ${i.title}'s website`}>Open ↗</a>}
                      {first && <button type="button" className={`${btnSmall} shrink-0`} onClick={() => copySecret(i.id, first)} aria-label={`Copy ${i.title}'s ${first === "password" ? "password" : first === "key" ? "private key" : "private notes"}`}>Copy</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </>}

      {item && !form && <ItemSheet key={item.id} item={item} members={data?.members ?? []} history={!!data?.history} finances={!!data && (data.can_pay || data.subs.length > 0)} onClose={close} onEdit={() => setForm({ item })} onChanged={load} />}
      {form && data && <ItemForm item={form.item} admin={data.admin} canPay={data.can_pay} subs={data.subs} categories={[...new Set(data.items.map((i) => i.category).filter(Boolean))]} onClose={closeForm}
        onSaved={async (id) => { await load(); setForm(null); setOpen(id); }} />}
      {saving && (
        <Confirm title="Save a copy of everything?" confirmLabel="Save the file" busy={saving === "busy"} onConfirm={saveAll} onCancel={() => setSaving(null)}>
          The file has every password in plain text, in the layout Proton Pass can import. Keep it on a USB stick in a locked drawer, and delete it from this computer.
        </Confirm>
      )}
      <Toaster />
    </CredsShell>
  );
}
