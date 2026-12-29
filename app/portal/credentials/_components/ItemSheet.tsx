"use client";
import Link from "next/link";
import { useState } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import { day, isUrl, partLabel, parts, payLine, type CredItem, type CredMember, type CredOld } from "@/lib/credentials";
import { Confirm, Sheet, btnGhost, btnSmall, hintBox, inputBase, linkCls, muted, toast } from "@/app/portal/inventory/_components/ui";
import { History } from "./History";
import { CodeRow, SecretRow, reveal } from "./secret";

const ROLE: Record<string, string> = { student: "Student", mentor: "Mentor", lead: "Lead", parent: "Parent" };
const copyPlain = (text: string, name: string) => navigator.clipboard.writeText(text).then(() => toast({ text: `${name} copied.` }), () => toast({ text: "This browser wouldn't copy it.", bad: true }));
const head = "mb-1.5 mt-5 border-t border-[color:var(--p-border)] pt-4 text-sm font-bold text-[color:var(--p-text)]";

/** One account: its password and notes, who it's shared with, and its history. */
export function ItemSheet({ item, members, history, finances, onClose, onEdit, onChanged }: { item: CredItem; members: CredMember[]; history: boolean; /** Can open it in Finances. */ finances: boolean; onClose: () => void; onEdit: () => void; onChanged: () => void }) {
  const [old, setOld] = useState<CredOld[] | null>(null);
  const [log, setLog] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try { await rpc(fn, args); toast({ text: ok }); onChanged(); return true; } catch (e) { toast({ text: errMsg(e), bad: true }); return false; } finally { setBusy(false); }
  };
  const share = (id: string, level: string, ok: string) => run("cred_share", { p_item: item.id, p_member: id, p_level: level }, ok);
  const manage = item.level === "manage";
  const people = item.people ?? [];
  // People who can already open it without being named.
  const already = (m: CredMember) => people.some((p) => p.id === m.id) || (m.role === "lead" && (m.admin || item.audience === "leads"));

  return (
    <Sheet title={<span className="break-words">{item.title}</span>} onClose={onClose}>
      <div className="grid gap-4 text-sm text-[color:var(--p-text)]">
        {item.about && <p className="whitespace-pre-wrap break-words">{item.about}</p>}
        {item.url && <p className="break-all"><a href={item.url} target="_blank" rel="noopener noreferrer" className={linkCls}>{item.url.replace(/^https?:\/\//, "")} ↗</a></p>}
        {item.username && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0"><span className="block text-xs font-semibold text-[color:var(--p-text-muted)]">Username</span><span className="break-all font-mono">{item.username}</span></span>
            <button type="button" className={btnSmall} onClick={() => copyPlain(item.username, "Username")}>Copy</button>
          </div>
        )}
        {parts(item).filter((p) => p !== "notes").map((p) => <SecretRow key={`${p}${item.updated_at}`} item={item} part={p} />)}
        {item.has_totp && <CodeRow key={`code${item.updated_at}`} item={item} />}
        {item.details.map((x) => x.hidden ? <SecretRow key={`${x.label}${item.updated_at}`} item={item} part={`field:${x.label}`} /> : (
          <div key={x.label} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 flex-1"><span className="block break-words text-xs font-semibold text-[color:var(--p-text-muted)]">{x.label}</span>
              {isUrl(x.value ?? "") ? <a href={x.value} target="_blank" rel="noopener noreferrer" className={`${linkCls} break-all`}>{x.value!.replace(/^https?:\/\//, "")} ↗</a> : <span className="whitespace-pre-wrap break-words">{x.value}</span>}</span>
            <button type="button" className={btnSmall} onClick={() => copyPlain(x.value ?? "", x.label)}>Copy</button>
          </div>
        ))}
        {item.has_notes && <SecretRow key={`notes${item.updated_at}`} item={item} part="notes" />}
        {item.pay && (
          <div>
            <span className="block text-xs font-semibold text-[color:var(--p-text-muted)]">Payments and dates</span>
            <span className="break-words">{payLine(item.pay)}</span>
            {item.pay.amount !== null && finances && (
              <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <Link href={`/portal/finances/subscriptions/${item.pay.id}`} className={linkCls}>Open in Finances</Link>
                {item.pay.status === "active" && <Link href={`/portal/purchases/new?renews=${item.pay.id}`} className={linkCls}>Ask for the renewal in Purchases</Link>}
              </span>
            )}
          </div>
        )}
        {(item.has_password || item.has_key) && <p className={`text-xs ${muted}`}>Last changed {day(item.changed_at)}{item.changed_by ? ` by ${item.changed_by}` : ""}.</p>}
      </div>

      {!!item.lost?.length && (
        <p className={`${hintBox} mt-4`}><b>Time to change it.</b> {item.lost.map((l) => `${l.name} has seen the ${l.parts.join(", ")}`).join(". ")}. {item.lost.length === 1 ? "This person" : "They"} can&apos;t open it here any more. Change it on the account itself, then save the new one here.</p>
      )}

      {item.level !== "view" && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={onEdit}>Change</button>
          {manage && <button type="button" className={btnGhost} onClick={() => setAsking(true)}>Delete</button>}
          <button type="button" className={btnGhost} aria-expanded={old !== null}
            onClick={() => (old ? setOld(null) : reveal<CredOld[]>(item.id, "old").then(setOld).catch((e) => toast({ text: errMsg(e), bad: true })))}>{old ? "Hide what it was before" : "What it was before"}</button>
        </div>
      )}
      {old && (old.length === 0 ? <p className={`mt-2 text-sm ${muted}`}>It hasn&apos;t been changed yet.</p> : (
        <ul className="mt-2 grid gap-2 text-sm">
          {old.map((o) => <li key={o.until + o.part}><span className={`block text-xs ${muted}`}>{partLabel(o.part)} until {day(o.until)}</span><span className="block max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono">{o.value}</span></li>)}
        </ul>
      ))}

      {manage && (
        <>
          <h3 className={head}>Who can open it</h3>
          <p className="text-sm">{item.audience === "leads" ? "All Leads" : "Team Admins only"}{people.length ? ", and:" : "."}</p>
          <ul className="mt-1">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                <span className="min-w-0 break-words">{p.name}{!p.active && <span className={muted}> (account off)</span>}</span>
                <span className="flex items-center gap-1.5">
                  <select aria-label={`What ${p.name} can do`} disabled={busy} value={p.can_edit ? "edit" : "view"} onChange={(e) => share(p.id, e.target.value, "Saved.")} className={`${inputBase} !py-1 text-xs`}>
                    <option value="view">Can see it</option><option value="edit">Can change it</option>
                  </select>
                  <button type="button" disabled={busy} className={btnSmall} onClick={() => share(p.id, "none", `${p.name} can't open it any more.`)}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
          <select aria-label="Share with someone" disabled={busy} value="" onChange={(e) => { const m = members.find((x) => x.id === e.target.value); if (m) share(m.id, "view", `Shared with ${m.name}.`); }} className={`${inputBase} mt-2 w-full text-sm`}>
            <option value="">+ Share with someone…</option>
            {members.filter((m) => !already(m)).map((m) => <option key={m.id} value={m.id}>{m.name} ({ROLE[m.role] ?? m.role})</option>)}
          </select>

          {history && <h3 className={head}>History</h3>}
          {history && (log ? <History key={item.updated_at + people.length} item={item.id} /> : <button type="button" className={btnSmall} onClick={() => setLog(true)}>Show who opened it</button>)}
        </>
      )}
      {asking && (
        <Confirm title={`Delete ${item.title}?`} busy={busy} onCancel={() => setAsking(false)}
          onConfirm={async () => { if (await run("cred_delete", { p_item: item.id }, "Deleted.")) onClose(); }}>
          Everything saved here about it is gone for good. The account itself isn&apos;t touched{item.pay ? ", and its payments stay in Finances" : ""}.
        </Confirm>
      )}
    </Sheet>
  );
}
