"use client";
import { useEffect, useState, type ReactNode } from "react";
import { errMsg } from "@/lib/inventory-client";
import { drawIcon, ICON_BACKGROUNDS, ICON_CHOICES, loadPicture, NO_BACKGROUND } from "@/lib/scouting-icon";
import { btnCta, btnGhost, card, muted, sectionTitle } from "@/app/portal/scouting/_components/ui";

const picked = (on: boolean) => `rounded-xl border-2 p-2 text-center text-sm font-semibold ${on ? "border-[color:var(--p-accent)] ring-2 ring-[color:var(--p-accent)]" : "border-[color:var(--p-border)]"}`;
const base64 = (c: HTMLCanvasElement) => c.toDataURL("image/png").split(",")[1]!;

/** One picture to draw when saving. `safe` keeps it inside the circle Android may cut. */
export interface IconSize { name: string; size: number; safe?: boolean }
interface Props {
  /** What's saved now, or null for the standard icon. */
  now: { choice: string; background: string } | null;
  /** What the standard icon is made of. */
  standard?: { choice: string; background: string };
  /** A browser tab icon: no background unless one is picked, and shown on a tab instead of a phone. */
  tab?: boolean;
  /** The saved icon as it looks on iPhone and on Android. For a tab, both are the tab icon. */
  shown: { apple: string; android: string };
  sizes: IconSize[];
  /** Keep the drawn PNGs (base64, by name). Throws if it can't. */
  onSave: (icon: { choice: string; background: string; files: Record<string, string> }) => Promise<void>;
  title?: string;
  intro: string;
  savedText: string;
  /** Shown instead of saving, such as when the database isn't ready. */
  blocked?: string | null;
  children?: ReactNode;
}

/** Pick an app icon: one of ours or an uploaded picture. Drawn here in the browser, so any picture works. */
export default function IconPicker({ now, standard = { choice: ICON_CHOICES[0]!.key, background: ICON_BACKGROUNDS[0]![0] }, tab = false, shown, sizes, onSave, title, intro, savedText, blocked, children }: Props) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const clear = () => setMsg(null);
  const [key, setKey] = useState<string | null>(null);
  const [bg, setBg] = useState<string | null>(null);
  const [own, setOwn] = useState<HTMLImageElement | null>(null);
  const [fill, setFill] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const [shots, setShots] = useState<Record<string, string>>({});
  const background = bg ?? now?.background ?? standard.background;
  const choice = ICON_CHOICES.find((c) => c.key === key);
  const ready = key === "own" ? !!own : !!choice;

  // Draws every choice on the current background, plus how the picked one is cut on Android.
  useEffect(() => {
    let live = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const c of ICON_CHOICES) {
        const img = await loadPicture(c.src);
        out[c.key] = drawIcon(img, 192, background, { area: c.area, edge: tab }).toDataURL();
        out[`${c.key}-safe`] = drawIcon(img, 192, background, { area: c.area, safe: true }).toDataURL();
      }
      if (own) { out.own = drawIcon(own, 192, background, { fill, edge: tab }).toDataURL(); out["own-safe"] = drawIcon(own, 192, background, { fill, safe: true }).toDataURL(); }
      if (live) setShots(out);
    })().catch(() => {});
    return () => { live = false; };
  }, [background, own, fill, tab]);

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBad(null); clear();
    if (f.size > 15 * 1024 * 1024) return setBad("That file is over 15 MB. Try a smaller one.");
    const url = URL.createObjectURL(f);
    try { setOwn(await loadPicture(url)); setKey("own"); } catch (e) { setBad((e as Error).message); URL.revokeObjectURL(url); }
  };
  const store = async () => {
    setBusy(true); clear();
    try {
      const img = key === "own" ? own! : await loadPicture(choice!.src);
      const opt = key === "own" ? { fill } : { area: choice!.area };
      const files = Object.fromEntries(sizes.map((s) => [s.name, base64(drawIcon(img, s.size, background, { ...opt, safe: s.safe, edge: tab }))]));
      await onSave({ choice: key!, background, files });
      setKey(null); setBg(null);
      setMsg({ text: savedText });
    } catch (e) { setMsg({ text: errMsg(e), bad: true }); } finally { setBusy(false); }
  };

  const show = key && ready ? { apple: shots[key], android: shots[`${key}-safe`] } : shown;
  /* eslint-disable @next/next/no-img-element -- drawn here or served as is */
  return (
    <section className={`${card} p-4`}>
      {title && <h2 className={sectionTitle}>{title}</h2>}
      <p className={`mb-3 text-sm ${muted}`}>{intro}</p>
      {blocked && <p role="alert" className="text-[color:var(--p-error-text)]">{blocked}</p>}
      <div className="mb-4 flex flex-wrap gap-6 text-center text-sm">
        {tab ? [["Light", "#ffffff", "#202124"], ["Dark", "#35363a", "#e8eaed"]].map(([l, b, c]) => (
          <figure key={l} className="m-0">
            <span style={{ background: b, color: c }} className="flex h-9 w-48 items-center gap-2 rounded-t-lg border border-[color:var(--p-border)] px-3 text-xs">{show.apple && <img src={show.apple} alt={`Icon on a ${l} tab`} className="size-4" />}PlatyPirates<span aria-hidden className="ml-auto">×</span></span>
            <figcaption className={`mt-1 ${muted}`}>{l} browser</figcaption>
          </figure>
        )) : ([["iPad and iPhone", show.apple, "rounded-[22%]"], ["Android", show.android, "rounded-full"]] as const).map(([l, src, cut]) => (
          <figure key={l} className="m-0">{src ? <img src={src} alt={`Icon on ${l}`} className={`mx-auto size-24 border border-[color:var(--p-border)] object-cover ${cut}`} /> : <span className="block size-24" />}<figcaption className={`mt-1 ${muted}`}>{l}</figcaption></figure>
        ))}
        <p className={`mb-0 self-center text-left text-sm ${muted}`}>{key ? "Not saved yet" : "In use now"}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5" role="group" aria-label="Picture">
        {ICON_CHOICES.map((c) => (
          <button key={c.key} type="button" aria-pressed={key === c.key} className={picked(key === c.key)} onClick={() => { setKey(c.key); setBad(null); clear(); }}>
            {shots[c.key] ? <img src={shots[c.key]} alt="" className="mx-auto mb-1 size-16 rounded-[22%]" /> : <span className="mx-auto mb-1 block size-16" />}{c.label}
          </button>
        ))}
        <label className={`${picked(key === "own")} cursor-pointer focus-within:ring-2`}>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          {shots.own ? <img src={shots.own} alt="" className="mx-auto mb-1 size-16 rounded-[22%]" /> : <span aria-hidden className="mx-auto mb-1 grid size-16 place-items-center rounded-[22%] border-2 border-dashed border-[color:var(--p-border-strong)] text-2xl">+</span>}{own ? "Change my picture" : "Upload a picture"}
        </label>
      </div>
      {bad && <p role="alert" className="mb-0 mt-2 text-sm text-[color:var(--p-error-text)]">{bad}</p>}
      {key === "own" && own && <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} /> Fill the whole icon, cutting off the edges</label>}
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Background">
        <span className="text-sm font-semibold">Background</span>
        {[...(tab ? [[NO_BACKGROUND, "See-through"]] : []), ...ICON_BACKGROUNDS].map(([hex, label]) => <button key={hex} type="button" title={label} aria-label={label} aria-pressed={background === hex} style={{ background: hex === NO_BACKGROUND ? "repeating-conic-gradient(#bbb 0 25%, #fff 0 50%) 0 0 / 12px 12px" : hex }} className={`size-9 rounded-full border-2 ${background === hex ? "border-[color:var(--p-accent)] ring-2 ring-[color:var(--p-accent)] ring-offset-2" : "border-[color:var(--p-border-strong)]"}`}
          onClick={() => { setBg(hex); clear(); if (!key) setKey(ICON_CHOICES.some((c) => c.key === now?.choice) ? now!.choice : standard.choice); }} />)}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnCta} disabled={busy || !ready || !!blocked} onClick={store}>{busy ? "Saving…" : "Save icon"}</button>
        {key && <button type="button" className={btnGhost} disabled={busy} onClick={() => { setKey(null); setBg(null); clear(); }}>Cancel</button>}
        {msg && <span role="status" className={`text-sm font-semibold ${msg.bad ? "text-[color:var(--p-error-text)]" : "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]"}`}>{msg.text}</span>}
      </div>
      {children && <p className={`mb-0 mt-3 text-sm ${muted}`}>{children}</p>}
    </section>
  );
}
