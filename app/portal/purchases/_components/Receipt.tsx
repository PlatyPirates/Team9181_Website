"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { viewUrls } from "@/lib/files-client";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { readReceipt } from "@/lib/receipt-reader";
import { money, shortDate } from "@/lib/purchases";
import { addsUp, receiptText, sameStore, type Receipt, type ReceiptFields } from "@/lib/receipts";
import { btnSmall, faint, muted } from "@/app/portal/sponsors/_components/ui";
import { applyReceiptTotal } from "../receipt-actions";
import { ReceiptEdit } from "./ReceiptEdit";

const errText = "text-xs text-[color:var(--p-error-text)]";

/** What the receipt is compared with (`exact`: any difference matters, not only going over), and whether this person may copy its total into the request. */
export interface ReceiptCheck { requestId?: string; total: number | null; totalLabel: string; exact: boolean; vendor: string | null; taxExempt: boolean; boughtOn: string | null; canUse: boolean }

/** Keeps what this device read, or what someone typed (`edited`), with the file. Straight to Supabase; it checks that the member may add to the purchase. */
export async function saveReading(fileId: string, fields: ReceiptFields, edited = false): Promise<string | null> {
  const { error } = await createClient().rpc("pur_save_reading", { p_file: fileId, p_data: { ...fields, text: receiptText(fields), edited } });
  if (error) console.error("pur_save_reading:", error.message);
  return error ? "Couldn't save the text. Try again." : null;
}

async function stored(bucket: string, path: string): Promise<Blob> {
  const url = (await viewUrls(bucket, [path]))[path];
  const res = url ? await fetch(url) : null;
  if (!res?.ok) throw new Error("no file");
  return res.blob();
}

/** Saves a file to this device under its own name. */
export function DownloadButton({ bucket, path, name }: { bucket: string; path: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button type="button" className={btnSmall} disabled={busy} aria-label={`Download ${name}`} onClick={async () => {
        setBusy(true); setFailed(false);
        try {
          const href = URL.createObjectURL(await stored(bucket, path));
          const a = document.createElement("a");
          a.href = href;
          // Older files can be called just "Receipt": borrow the stored file's ending.
          a.download = /\.\w{2,5}$/.test(name) ? name : `${name}${/\.\w{2,5}$/.exec(path)?.[0] ?? ""}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(href), 1000);
        } catch { setFailed(true); }
        setBusy(false);
      }}>{busy ? "…" : "Download"}</button>
      {failed && <span className={errText} role="alert">Couldn&apos;t download it. Try again.</span>}
    </>
  );
}

/** Under a receipt or invoice: what was read from it, and anything that doesn't match the purchase. `fresh`: just added from this device, so read it now. */
export function ReceiptDetails({ file, fresh, check, canRead }: { file: { id: string; name: string; bucket: string; path: string; receipt: Receipt | null }; fresh: File | null; check: ReceiptCheck; canRead: boolean }) {
  const router = useRouter();
  const receipt = file.receipt;
  const [msg, setMsg] = useState<string | null>(null);
  const [reading, setReading] = useState(!!fresh);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false); // reading again would replace corrections
  const [pending, start] = useTransition();

  const { id, name, bucket, path } = file, { vendor } = check;
  const read = useCallback(async (picked: File | null) => {
    try {
      const blob = picked ?? await stored(bucket, path);
      const r = await readReceipt(blob instanceof File ? blob : new File([blob], name, { type: blob.type }), vendor ? [vendor] : []);
      const error = r.fields ? await saveReading(id, r.fields) : r.error;
      setMsg(error ?? null);
      if (!error) router.refresh();
    } catch { setMsg("Couldn't open the file. Try again."); }
    setReading(false);
  }, [id, name, bucket, path, vendor, router]);

  const started = useRef(false);
  useEffect(() => {
    if (!fresh || started.current) return;
    started.current = true;
    void read(fresh);
  }, [fresh, read]);

  const readButton = (label: string) => canRead && (
    <button type="button" className={btnSmall} disabled={reading || pending} onClick={() => {
      if (receipt?.edited && !sure) { setSure(true); return; }
      setSure(false); setMsg(null); setReading(true); void read(null);
    }}>{reading ? "Reading…" : sure ? "Replace the corrections?" : label}</button>
  );
  const problem = msg && <span className={errText} role="alert">{msg}</span>;

  const editButton = (label: string) => canRead && <button type="button" className={btnSmall} disabled={reading} onClick={() => { setMsg(null); setSure(false); setEditing(true); }}>{label}</button>;

  if (editing) {
    return (
      <ReceiptEdit start={receipt} onClose={() => setEditing(false)} onSave={async (f) => {
        const error = await saveReading(id, f, true);
        if (!error) router.refresh();
        return error;
      }} />
    );
  }
  if (!receipt) {
    if (reading) return <p className={`mt-1 text-xs ${muted}`} role="status">Reading the receipt on this device. It takes a few seconds, longer the first time.</p>;
    return canRead ? <div className="mt-1 flex flex-wrap items-center gap-2">{readButton(msg ? "Try again" : "Read into text")}{editButton("Type it in")}{problem}</div> : null;
  }

  const r = receipt;
  const flags = [
    r.total != null && check.total != null && (check.exact ? Math.abs(r.total - check.total) : r.total - check.total) >= 0.01 && `The receipt says ${money(r.total)}, but the ${check.totalLabel} is ${money(check.total)}.`,
    addsUp(r) === false && "The items that were read don't add up to the total. Check them against the photo.",
    r.store && check.vendor && !sameStore(r.store, check.vendor) && `The receipt is from ${r.store}, not ${check.vendor}.`,
    check.taxExempt && (r.tax ?? 0) > 0 && `${money(r.tax)} tax was charged, but ${check.vendor} is tax exempt on file.`,
  ].filter(Boolean) as string[];
  const canUse = check.canUse && !!check.requestId && r.total != null && r.total > 0
    && (check.totalLabel !== "total entered" || r.total !== check.total || (!!r.bought_on && r.bought_on !== check.boughtOn));

  return (
    <div className="mt-1.5 rounded-lg border border-[color:var(--p-border)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold text-[color:var(--p-text)]">{r.store ?? "Store not shown"}</span>
        <span className="font-mono font-semibold tabular-nums text-[color:var(--p-text)]">{r.total == null ? "Total not found" : money(r.total)}</span>
      </div>
      <p className={`text-xs ${muted}`}>
        {[r.bought_on && shortDate(r.bought_on, true), r.order_no && `#${r.order_no}`, r.subtotal != null && `subtotal ${money(r.subtotal)}`,
          r.shipping != null && `shipping ${money(r.shipping)}`, r.discount ? `discount ${money(r.discount)}` : null, r.tax != null && `tax ${money(r.tax)}`].filter(Boolean).join(" · ")}
      </p>
      {flags.length > 0 && <ul className="mt-1.5 grid gap-0.5">{flags.map((f) => <li key={f} className={errText}>{f}</li>)}</ul>}
      {r.items.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-xs text-[color:var(--p-accent)] underline">{r.items.length} {r.items.length === 1 ? "item" : "items"}</summary>
          <ul className="mt-1 grid gap-1 text-xs text-[color:var(--p-text)]">
            {r.items.map((i, k) => (
              <li key={k} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">{i.qty !== 1 && `${i.qty} × `}{i.name}{i.part_no && <span className={`ml-1.5 font-mono ${faint}`}>{i.part_no}</span>}</span>
                <span className="font-mono tabular-nums">{i.amount == null ? "–" : money(i.amount)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {canUse && (
          <button type="button" className={btnSmall} disabled={pending} onClick={() => start(async () => {
            const res = await applyReceiptTotal(check.requestId!, id);
            setMsg(res.error ?? null);
            if (!res.error) router.refresh();
          })}>{r.bought_on ? "Use this total and date" : "Use this total"}</button>
        )}
        {r.text && (
          <button type="button" className={btnSmall} onClick={() => navigator.clipboard.writeText(r.text!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => setMsg("Couldn't copy it."))}>
            {copied ? "Copied" : "Copy text"}
          </button>
        )}
        {editButton("Correct it")}
        {readButton("Read again")}
        {problem}
      </div>
      <p className={`mt-1.5 text-xs ${faint}`}>{r.edited ? "Corrected by hand." : "Read automatically, so check it against the photo."}</p>
    </div>
  );
}

/** New request: start from a receipt you already have. The photo is uploaded once the request is saved. */
export function ReceiptStart({ file, vendors, onFile, onRead }: { file: File | null; vendors: string[]; onFile: (f: File | null) => void; onRead: (r: ReceiptFields) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <section className="portal-surface flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-5 text-sm">
      <div className="min-w-0 flex-1 basis-64">
        <b className="text-[color:var(--p-text)]">Already bought it?</b>
        <span className={`block ${muted}`}>Add the receipt and the form fills in what it can. Check it before you submit.</span>
        {file && <span className={`block break-words text-xs ${muted}`}>{file.name} will be attached when you save.</span>}
        {note && <span className={`block text-xs ${muted}`} role="status">{note}</span>}
      </div>
      <label className={`${btnSmall} cursor-pointer`}>
        {busy ? "Reading…" : file ? "Use a different receipt" : "Add a receipt"}
        <input type="file" className="sr-only" accept="image/*,application/pdf" disabled={busy} onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (!picked) return;
          if (picked.size > 25 * 1024 * 1024) { setNote("That file is over 25 MB."); return; }
          setBusy(true); setNote(null);
          try {
            onFile(await shrinkPhoto(picked));
            const r = await readReceipt(picked, vendors); // the full-size photo reads better
            if (r.fields) { onRead(r.fields); setNote("Filled in from the receipt."); }
            else setNote(`${r.error} Fill the form in yourself.`);
          } catch { setNote("Couldn't read it. Fill the form in yourself."); }
          setBusy(false);
        }} />
      </label>
      {file && !busy && <button type="button" className={btnSmall} onClick={() => { onFile(null); setNote(null); }}>Remove</button>}
    </section>
  );
}

