"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import PasswordInput from "@/components/PasswordInput";
import { Seg } from "@/components/portal/look";
import { errMsg, rpc } from "@/lib/inventory-client";
import { KINDS, newPassword, payLine, readTotp, totpText, type CredDetail, type CredItem, type CredKind, type CredSecret, type CredSub } from "@/lib/credentials";
import { Confirm, Field, Sheet, btnCta, btnGhost, btnSmall, errorBox, hintBox, inputCls, muted, toast } from "@/app/portal/inventory/_components/ui";
import { DetailRows } from "./DetailRows";
import { NEW_PAY, PayFields, type PayDraft } from "./PayFields";
import { reveal } from "./secret";

const BLANK = { kind: "login" as CredKind, title: "", category: "", username: "", url: "", about: "", audience: "leads", password: "", key: "", notes: "", totp: "", details: [] as CredDetail[], pay: { is: "none" } as PayDraft };
type Draft = typeof BLANK;

/** Adds an account, or changes one. Opening one to change it fetches its password, which goes in the history. */
export function ItemForm({ item, admin, canPay, subs, categories, onClose, onSaved }: { item?: CredItem; admin: boolean; /** Can add payments to Finances. */ canPay: boolean; subs: CredSub[]; categories: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [first, setFirst] = useState<Draft | null>(item ? null : BLANK);
  const [d, setD] = useState<Draft>(BLANK);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const asked = useRef(false);

  useEffect(() => {
    if (!item || asked.current) return;
    asked.current = true; // once, so the history gets one line
    reveal<CredSecret>(item.id, "edit").then((s) => {
      const { kind, title, category, username, url, about, audience } = item;
      const all = { kind, title, category, username, url, about, audience, password: s.password, key: s.key, notes: s.notes, totp: totpText(s.totp, title),
        details: item.details.map((x) => (x.hidden ? { ...x, value: s.fields?.find((f) => f.label === x.label)?.value ?? "" } : x)), pay: (item.pay ? { is: "id", id: item.pay.id } : { is: "none" }) as PayDraft };
      setFirst(all); setD(all);
    }).catch((e) => setErr(errMsg(e)));
  }, [item]);

  const dirty = first !== null && JSON.stringify(first) !== JSON.stringify(d);
  const isDirty = useRef(dirty);
  useEffect(() => { isDirty.current = dirty; }, [dirty]);
  const close = useCallback(() => (isDirty.current ? setLeaving(true) : onClose()), [onClose]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    // Left out when it's the same, so someone who can't see Finances doesn't take it off.
    const pay = JSON.stringify(d.pay) === JSON.stringify(first!.pay) ? undefined : d.pay.is === "none" ? null : d.pay.is === "id" ? { id: d.pay.id } : { ...NEW_PAY, ...d.pay };
    try {
      const id = await rpc<string>("cred_save", { p_id: item?.id ?? null, p_seen: item?.updated_at ?? null, d: { ...d, totp: readTotp(d.totp), pay } });
      toast({ text: "Saved." });
      onSaved(id);
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };
  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 60_000) return setErr("That file is too big for a key (60 KB at most).");
    const text = await f.text();
    if (text.includes("\u0000") || text.includes("\ufffd")) return setErr("That file isn't text, so it can't be kept here.");
    setErr(null); set("key", text);
  };

  return (
    <Sheet title={item ? `Change ${item.title}` : "Add an account"} onClose={close}>
      {first === null ? (err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>Opening…</p>) : (
        <form onSubmit={submit} className="grid gap-3" autoComplete="off">
          <div className="flex"><Seg label="Kind" active={d.kind} items={KINDS} onPick={(k) => set("kind", k as CredKind)} /></div>
          <Field label="Name"><input required maxLength={120} value={d.title} onChange={(e) => set("title", e.target.value)} placeholder={d.kind === "key" ? "Google Drive service key" : "Cloudflare"} className={inputCls} /></Field>
          <Field label="Category">
            <input maxLength={60} list="cred-cats" value={d.category} onChange={(e) => set("category", e.target.value)} placeholder="Website, Social media, Shop…" className={inputCls} />
            <datalist id="cred-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          {(d.kind === "login" || d.username) && <Field label="Username or email"><input maxLength={200} value={d.username} onChange={(e) => set("username", e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} className={inputCls} /></Field>}
          {(d.kind === "login" || d.password) && (
            <div className="grid gap-1.5">
              <Field label="Password"><PasswordInput maxLength={2000} value={d.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" className={inputCls} /></Field>
              <div><button type="button" className={btnSmall} onClick={() => set("password", newPassword())}>Make a strong one</button></div>
            </div>
          )}
          {(d.kind !== "note" || d.url) && <Field label="Link"><input maxLength={1000} inputMode="url" value={d.url} onChange={(e) => set("url", e.target.value)} placeholder="dash.cloudflare.com" autoCapitalize="none" className={inputCls} /></Field>}
          {(d.kind === "key" || d.key) && (
            <div className="grid gap-1.5">
              <Field label="Private key"><textarea rows={5} value={d.key} onChange={(e) => set("key", e.target.value)} spellCheck={false} autoCapitalize="none" className={`${inputCls} font-mono text-xs`} /></Field>
              <label className="text-xs">Or pick the file: <input type="file" className="max-w-full text-xs" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
            </div>
          )}
          <DetailRows rows={d.details} onChange={(v) => set("details", v)} />
          {(d.kind === "login" || d.totp) && (
            <Field label="6-digit codes" hint="Paste the setup key the website shows beside its QR code. Everyone who can open this account can then get the code here.">
              <PasswordInput maxLength={1000} value={d.totp} onChange={(e) => set("totp", e.target.value)} autoComplete="off" placeholder="Setup key (optional)" className={inputCls} />
            </Field>
          )}
          {canPay || subs.length > 0
            ? <PayFields value={d.pay} onChange={(v) => set("pay", v)} canAdd={canPay} subs={item?.pay && !subs.some((s) => s.id === item.pay!.id) ? [item.pay, ...subs] : subs} />
            : item?.pay && <p className={`text-sm ${muted}`}>{payLine(item.pay)}. It&apos;s changed in Finances.</p>}
          <Field label="Private notes" hint="Kept encrypted, like the password."><textarea rows={3} value={d.notes} onChange={(e) => set("notes", e.target.value)} spellCheck={false} className={inputCls} /></Field>
          <Field label="What it's for" hint="Everyone who can open this account sees this without pressing Show. Don't put passwords here."><textarea rows={2} maxLength={2000} value={d.about} onChange={(e) => set("about", e.target.value)} className={inputCls} /></Field>
          {admin && (
            <Field label="Which Leads see it">
              <select value={d.audience} onChange={(e) => set("audience", e.target.value)} className={inputCls}>
                <option value="leads">All Leads</option>
                <option value="admins">Team Admins only</option>
              </select>
            </Field>
          )}
          {!item && <p className={hintBox}>After saving, you can share it with other people by name.</p>}
          {err && <p role="alert" className={errorBox}>{err}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={close}>Cancel</button>
            <button className={btnCta} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </form>
      )}
      {leaving && <Confirm title="Leave without saving?" confirmLabel="Leave" onConfirm={onClose} onCancel={() => setLeaving(false)}>What you typed will be lost.</Confirm>}
    </Sheet>
  );
}
