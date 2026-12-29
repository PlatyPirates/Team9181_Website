"use client";
// Showing and copying one password, key or note. Nothing is fetched until someone asks for it, and nothing is kept on the device.
import { useEffect, useState } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import { keyFileName, partLabel, type CredItem, type CredPart } from "@/lib/credentials";
import { btnSmall, muted, toast } from "@/app/portal/inventory/_components/ui";

const HIDE_MS = 30_000;
export const reveal = <T = string>(id: string, part: string, copy = false) => rpc<T>("cred_reveal", { p_item: id, p_part: part, p_copy: copy });

let clearing: (() => void) | null = null;
/** Empties the clipboard after 30 seconds. A browser only allows that while the page is in front, so otherwise it waits until you're back (5 minutes at most). */
function clearLater() {
  clearing?.();
  const until = Date.now() + 5 * 60_000;
  const go = () => {
    if (!document.hasFocus()) return;
    stop();
    if (Date.now() < until) navigator.clipboard.writeText("").then(() => toast({ text: "Clipboard cleared." })).catch(() => {});
  };
  const t = setTimeout(() => { window.addEventListener("focus", go); go(); }, HIDE_MS);
  const stop = () => { clearTimeout(t); window.removeEventListener("focus", go); clearing = null; };
  clearing = stop;
}

export const copySecret = (id: string, part: CredPart) => copyText(reveal(id, part, true), partLabel(part));

async function copyText(text: Promise<string>, name: string) {
  try {
    // Safari only lets a tap copy something that's still loading if it gets the promise itself.
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })])
        .catch(async (e) => { const t = await text; await navigator.clipboard.writeText(t).catch(() => { throw e; }); });
    } else await navigator.clipboard.writeText(await text);
    toast({ text: `${name} copied.` });
    clearLater();
  } catch (e) {
    toast({ text: e instanceof DOMException || e instanceof TypeError ? "This browser wouldn't copy it. Use Show instead." : errMsg(e), bad: true });
  }
}

export function saveFile(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One hidden value with Show and Copy. It hides itself after 30 seconds, or when you leave the page. */
export function SecretRow({ item, part }: { item: CredItem; part: CredPart }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (text === null) return;
    const hide = () => setText(null);
    const away = () => document.visibilityState === "hidden" && hide();
    const t = setTimeout(hide, HIDE_MS);
    document.addEventListener("visibilitychange", away);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", away); };
  }, [text]);
  const get = async (then: (t: string) => void) => {
    setBusy(true);
    try { then(await reveal(item.id, part)); } catch (e) { toast({ text: errMsg(e), bad: true }); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words text-xs font-semibold text-[color:var(--p-text-muted)]">{partLabel(part)}</span>
        <span className="ml-auto flex gap-1.5">
          <button type="button" className={btnSmall} disabled={busy} aria-expanded={text !== null} onClick={() => (text === null ? get(setText) : setText(null))}>{text === null ? "Show" : "Hide"}</button>
          <button type="button" className={btnSmall} onClick={() => copySecret(item.id, part)}>Copy</button>
          {part === "key" && <button type="button" className={btnSmall} disabled={busy} onClick={() => get((t) => saveFile(keyFileName(item.title, t), t))}>Save file</button>}
        </span>
      </div>
      {text === null
        ? <div aria-label="Hidden" className={`mt-1 font-mono tracking-widest ${muted}`}>••••••••••</div>
        : <pre className={`mt-1 max-h-60 overflow-auto rounded-lg bg-[color:var(--p-hint-bg)] p-2 text-sm text-[color:var(--p-text)] ${part !== "password" && part !== "key" ? "whitespace-pre-wrap break-words font-sans" : "whitespace-pre-wrap break-all font-mono"}`}>{text}</pre>}
    </div>
  );
}

/** The 6-digit code to type in now. It's worked out in the database, so the setup key never comes here. */
export function CodeRow({ item }: { item: CredItem }) {
  const [code, setCode] = useState<{ code: string; until: number } | null>(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const ask = (copy: boolean) => rpc<{ code: string; left: number }>("cred_code", { p_item: item.id, p_copy: copy });
  useEffect(() => {
    if (!code) return;
    const tick = () => { const n = Math.ceil((code.until - Date.now()) / 1000); setLeft(n); if (n <= 0) setCode(null); };
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [code]);
  const show = async () => {
    setBusy(true);
    try { const r = await ask(false); setLeft(r.left); setCode({ code: r.code, until: Date.now() + r.left * 1000 }); } catch (e) { toast({ text: errMsg(e), bad: true }); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[color:var(--p-text-muted)]">6-digit code</span>
        <span className="ml-auto flex gap-1.5">
          <button type="button" className={btnSmall} disabled={busy || code !== null} onClick={show}>Get a code</button>
          <button type="button" className={btnSmall} onClick={() => copyText(ask(true).then((r) => r.code), "6-digit code")}>Copy</button>
        </span>
      </div>
      {code
        ? <div className="mt-1 flex items-baseline gap-3 rounded-lg bg-[color:var(--p-hint-bg)] p-2"><span className="font-mono text-2xl font-bold tracking-widest">{code.code.replace(/^(\d{3})(\d{3})$/, "$1 $2")}</span><span className={`text-xs ${muted}`}>good for {left} s</span></div>
        : <div aria-label="Hidden" className={`mt-1 font-mono tracking-widest ${muted}`}>••• •••</div>}
    </div>
  );
}
