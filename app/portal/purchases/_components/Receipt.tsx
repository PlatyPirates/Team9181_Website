"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { appFileUrl } from "@/lib/app-files-client";
import { fileType } from "@/lib/receipt-photo";
import { readReceipt } from "@/lib/receipt-reader";
import { money, shortDate } from "@/lib/purchases";
import { addsUp, countedTotal, eachText, leftOut, receiptText, sameStore, type Receipt, type ReceiptFields, type ReceiptsSum } from "@/lib/receipts";
import { btnSmall, faint, muted, card } from "@/app/portal/sponsors/_components/ui";
import { applyAllReceipts, applyReceiptTotal } from "../receipt-actions";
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
  const at = await appFileUrl(bucket, path), url = at?.startsWith("/") ? `${at}?picture` : at; // a photo this browser may not know comes as one it does
  const res = url ? await fetch(url) : null;
  if (!res?.ok) throw new Error("no file");
  return res.blob();
}

/** Saves a file to this device under its own name. */
export function DownloadButton({ bucket, path, name, url }: { bucket: string; path: string; name: string; url?: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (url?.startsWith("/")) return <a href={`${url}?download`} download className={btnSmall} aria-label={`Download ${name}`}>Download</a>;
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

/** How an amount from the receipts compares with the purchase. An estimate or approved amount only matters when it's gone over. */
function compare(amount: number, check: ReceiptCheck): "same" | "under" | "off" | null {
  if (check.total == null) return null;
  const diff = Math.round((amount - check.total) * 100);
  return diff === 0 ? "same" : diff < 0 && !check.exact ? "under" : "off";
}

/** Under the files, when a purchase has several receipts: what they add up to. */
export function ReceiptsTotal({ sum, single, check }: { sum: ReceiptsSum; single: boolean; check: ReceiptCheck }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (sum.unread === sum.count) return null;
  const result = sum.unread ? null : compare(sum.total, check);
  const amounts = `${money(sum.total)}${sum.leftOut > 0 ? ` after leaving out ${money(sum.leftOut)}` : ""}`;
  const canUse = check.canUse && !!check.requestId && !sum.unread && sum.total > 0
    && (check.totalLabel !== "total entered" || result !== "same" || (!!sum.boughtOn && sum.boughtOn !== check.boughtOn));
  return (
    <div className="rounded-lg border border-[color:var(--p-border-strong)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold text-[color:var(--p-text)]">All {sum.count} receipts together</span>
        <span className="font-mono font-semibold tabular-nums text-[color:var(--p-text)]">{money(sum.total)}</span>
      </div>
      {sum.unread > 0 ? (
        <p className={`text-xs ${muted}`}>{sum.unread === 1 ? "One receipt has no total yet, so it isn't counted. Read it into text or type it in." : `${sum.unread} receipts have no total yet, so they aren't counted. Read them into text or type them in.`}</p>
      ) : result === "same" ? (
        <p className={`text-xs ${muted}`} role="status">✓ They add up to {amounts}, which matches the {check.totalLabel}.</p>
      ) : result === "under" ? (
        <p className={`text-xs ${muted}`}>They add up to {amounts}. The {check.totalLabel} is {money(check.total)}.</p>
      ) : result === "off" && (single
        ? <p className={`text-xs ${muted}`}>They add up to {amounts}, but one of them matches the {check.totalLabel} of {money(check.total)} by itself.</p>
        : <p className={errText}>They add up to {amounts}, but the {check.totalLabel} is {money(check.total)}.</p>)}
      {sum.twins && <p className={`mt-0.5 ${errText}`}>Two receipts have the same date and total. If they&apos;re for the same purchase, remove one.</p>}
      {(canUse || msg) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {canUse && (
            <button type="button" className={btnSmall} disabled={pending} onClick={() => start(async () => {
              const res = await applyAllReceipts(check.requestId!);
              setMsg(res.error ?? null);
              if (!res.error) router.refresh();
            })}>{sum.boughtOn ? "Use the combined total and latest date" : "Use the combined total"}</button>
          )}
          {msg && <span className={errText} role="alert">{msg}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * Under a receipt or invoice: what was read from it, and anything that doesn't match the purchase. `fresh`: just added from this device, so read it now.
 * `sum`: it's one of several receipts, so the total is checked on all of them together (see ReceiptsTotal).
 */
export function ReceiptDetails({ file, fresh, check, canRead, sum }: { sum?: ReceiptsSum | null; file: { id: string; name: string; bucket: string; path: string; receipt: Receipt | null }; fresh: File | null; check: ReceiptCheck; canRead: boolean }) {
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
  const out = leftOut(r), counts = countedTotal(r);
  const result = counts == null ? null : compare(counts, check);
  const flags = [
    !sum && result === "off" && (out.total > 0
      ? `After leaving out ${money(out.total)}, the receipt comes to ${money(counts)}, but the ${check.totalLabel} is ${money(check.total)}.`
      : `The receipt says ${money(counts)}, but the ${check.totalLabel} is ${money(check.total)}.`),
    // Someone may have typed in just the item to leave out.
    !(r.edited && out.items > 0) && addsUp(r) === false && "The items that were read don't add up to the total. Check them against the photo.",
    r.store && check.vendor && !sameStore(r.store, check.vendor) && `The receipt is from ${r.store}, not ${check.vendor}.`,
    check.taxExempt && (r.tax ?? 0) > 0 && `${money(r.tax)} tax was charged, but ${check.vendor} is tax exempt on file.`,
  ].filter(Boolean) as string[];
  const canUse = check.canUse && !!check.requestId && counts != null && counts > 0
    && !(sum && !sum.unread && compare(sum.total, check) === "same")
    && (check.totalLabel !== "total entered" || result !== "same" || (!!r.bought_on && r.bought_on !== check.boughtOn));

  return (
    <div className="mt-1.5 rounded-lg border border-[color:var(--p-border)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold text-[color:var(--p-text)]">{r.store ?? "Store not shown"}</span>
        <span className="font-mono font-semibold tabular-nums text-[color:var(--p-text)]">{r.total == null ? "Total not found" : money(r.total)}</span>
      </div>
      <p className={`text-xs ${muted}`}>
        {[r.bought_on && shortDate(r.bought_on, true), r.order_no && `#${r.order_no}`, r.invoice_no && `invoice ${r.invoice_no}`, r.subtotal != null && `subtotal ${money(r.subtotal)}`,
          r.shipping != null && `shipping ${money(r.shipping)}`, r.discount ? `discount ${money(r.discount)}` : null, r.tax != null && `tax ${money(r.tax)}`].filter(Boolean).join(" · ")}
      </p>
      {out.total > 0 && counts != null && (
        <p className={`mt-0.5 text-xs ${muted}`}>
          {money(out.total)} left out{out.tax > 0 ? `, including ${money(out.tax)} of the tax` : ""}. <b className="text-[color:var(--p-text)]">{money(counts)} counts toward this purchase{!sum && result === "same" ? `, which matches the ${check.totalLabel}` : ""}.</b>
        </p>
      )}
      {flags.length > 0 && <ul className="mt-1.5 grid gap-0.5">{flags.map((f) => <li key={f} className={errText}>{f}</li>)}</ul>}
      {r.items.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-xs text-[color:var(--p-accent)] underline">{r.items.length} {r.items.length === 1 ? "item" : "items"}</summary>
          <ul className="mt-1 grid gap-1 text-xs text-[color:var(--p-text)]">
            {r.items.map((i, k) => (
              <li key={k} className={`flex justify-between gap-3 ${i.excluded ? faint : ""}`}>
                <span className="min-w-0 break-words">{i.excluded && <b>Left out: </b>}{i.qty !== 1 && `${i.qty} × `}{i.name}{i.part_no && <span className={`ml-1.5 font-mono ${faint}`}>{i.part_no}</span>}{eachText(i) && <span className={`ml-1.5 ${faint}`}>{eachText(i)}</span>}</span>
                <span className={`font-mono tabular-nums ${i.excluded ? "line-through" : ""}`}>{i.amount == null ? "–" : money(i.amount)}</span>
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
          })}>{sum ? "Use only this receipt" : r.bought_on ? "Use this total and date" : "Use this total"}</button>
        )}
        {r.text && (
          <button type="button" className={btnSmall} onClick={() => navigator.clipboard.writeText(r.text!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => setMsg("Couldn't copy it."))}>
            {copied ? "Copied" : "Copy text"}
          </button>
        )}
        {editButton("Correct it or leave items out")}
        {readButton("Read again")}
        {problem}
      </div>
      <p className={`mt-1.5 text-xs ${faint}`}>{r.edited ? "Corrected by hand." : "Read automatically, so check it against the photo."}</p>
    </div>
  );
}

const hasFiles = (d: DataTransfer | null) => !!d?.types.includes("Files");

/** True while files are dragged over the page. A near miss does nothing, instead of the browser opening the file and losing the form. */
function useFileDrag(): boolean {
  const [drag, setDrag] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => { clearTimeout(timer); setDrag(false); };
    const over = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      setDrag(true);
      clearTimeout(timer);
      timer = setTimeout(end, 700); // dragover keeps repeating, so silence means the drag left or was cancelled
      if (e.defaultPrevented) return; // a drop spot took it
      e.preventDefault();
      e.dataTransfer!.dropEffect = "none";
    };
    const drop = (e: DragEvent) => { if (hasFiles(e.dataTransfer)) e.preventDefault(); end(); };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) end(); };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("dragleave", leave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragleave", leave);
    };
  }, []);
  return drag;
}

/** New request: start from a receipt you already have, picked or dropped on the panel. The photo is uploaded once the request is saved. */
export function ReceiptStart({ file, vendors, onFile, onRead }: { file: File | null; vendors: string[]; onFile: (f: File | null) => void; onRead: (r: ReceiptFields) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const drag = useFileDrag() && !busy;

  const take = async (picked: File, more = "") => {
    setBusy(true); setNote(null);
    try {
      onFile(picked);
      const r = await readReceipt(picked, vendors);
      if (r.fields) { onRead(r.fields); setNote(`Filled in from the receipt.${more}`); }
      else setNote(`${r.error} Fill the form in yourself.${more}`);
    } catch { setNote(`Couldn't read it. Fill the form in yourself.${more}`); }
    setBusy(false);
  };

  return (
    <section
      className={`${card} flex flex-wrap items-center gap-3 p-5 text-sm ${drag ? "outline-2 outline-offset-2 outline-dashed outline-[color:var(--p-accent)]" : ""}`}
      onDragOver={(e) => { if (busy || !hasFiles(e.dataTransfer)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
      onDrop={(e) => {
        if (busy || !hasFiles(e.dataTransfer)) return;
        e.preventDefault();
        const files = [...e.dataTransfer.files];
        const picked = files.find((f) => /^image\/|^application\/pdf$/.test(fileType(f)));
        if (picked) void take(picked, files.length > 1 ? ` Only ${picked.name} was used. Add the others on the next page.` : "");
        else setNote("That isn't a photo or PDF, so it wasn't added.");
      }}>
      <div className="min-w-0 flex-1 basis-64">
        <b className="text-[color:var(--p-text)]">Already bought it?</b>
        <span className={`block ${muted}`}>{drag ? "Drop the receipt here." : "Add the receipt, or drag it here, and the form fills in what it can. Check it before you submit."}</span>
        {file && <span className={`block break-words text-xs ${muted}`}>{file.name} will be attached when you save.</span>}
        {note && <span className={`block text-xs ${muted}`} role="status">{note}</span>}
      </div>
      <label className={`${btnSmall} cursor-pointer`}>
        {busy ? "Reading…" : file ? "Use a different receipt" : "Add a receipt"}
        <input type="file" className="sr-only" accept="image/*,application/pdf" disabled={busy} onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (picked) void take(picked);
        }} />
      </label>
      {file && !busy && <button type="button" className={btnSmall} onClick={() => { onFile(null); setNote(null); }}>Remove</button>}
    </section>
  );
}

