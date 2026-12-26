"use client";
import { useEffect, useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { drawIcon, ICON_BACKGROUNDS, ICON_CHOICES, iconUrl, loadPicture, type ScoutIcon } from "@/lib/scouting-icon";
import { btnCta, btnGhost, card, muted, sectionTitle } from "@/app/portal/inventory/_components/ui";
import { iconChanged } from "../tablets/actions";
import { useLoad, useSave } from "./shell";

const picked = (on: boolean) => `rounded-xl border-2 p-2 text-center text-sm font-semibold ${on ? "border-[color:var(--p-accent)] ring-2 ring-[color:var(--p-accent)]" : "border-[color:var(--p-border)]"}`;
const base64 = (c: HTMLCanvasElement) => c.toDataURL("image/png").split(",")[1]!;

/** Which picture a phone or tablet shows for the app. Drawn here in the browser, so any picture works. */
export function IconPicker() {
  const { data: now, err, reload } = useLoad<ScoutIcon | null>("icon", () => rpc<ScoutIcon | null>("sct_icon_now"));
  const { save, busy, mark, clear } = useSave();
  const [key, setKey] = useState<string | null>(null);
  const [bg, setBg] = useState<string | null>(null);
  const [own, setOwn] = useState<HTMLImageElement | null>(null);
  const [fill, setFill] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const [shots, setShots] = useState<Record<string, string>>({});
  const background = bg ?? now?.background ?? ICON_BACKGROUNDS[0]![0];
  const choice = ICON_CHOICES.find((c) => c.key === key);
  const ready = key === "own" ? !!own : !!choice;

  // Draws every choice on the current background, plus how the picked one is cut on Android.
  useEffect(() => {
    let live = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const c of ICON_CHOICES) {
        const img = await loadPicture(c.src);
        out[c.key] = drawIcon(img, 192, background, { area: c.area }).toDataURL();
        out[`${c.key}-safe`] = drawIcon(img, 192, background, { area: c.area, safe: true }).toDataURL();
      }
      if (own) { out.own = drawIcon(own, 192, background, { fill }).toDataURL(); out["own-safe"] = drawIcon(own, 192, background, { fill, safe: true }).toDataURL(); }
      if (live) setShots(out);
    })().catch(() => {});
    return () => { live = false; };
  }, [background, own, fill]);

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBad(null); clear();
    if (f.size > 15 * 1024 * 1024) return setBad("That file is over 15 MB. Try a smaller one.");
    const url = URL.createObjectURL(f);
    try { setOwn(await loadPicture(url)); setKey("own"); } catch (e) { setBad((e as Error).message); URL.revokeObjectURL(url); }
  };
  const store = () => save(async () => {
    const img = key === "own" ? own! : await loadPicture(choice!.src);
    const opt = key === "own" ? { fill } : { area: choice!.area };
    const at = (size: number, safe = false) => base64(drawIcon(img, size, background, { ...opt, safe }));
    await rpc("sct_icon_save", { p_choice: key, p_background: background, p_files: { "icon-180": at(180), "icon-192": at(192), "icon-512": at(512), "maskable-512": at(512, true) } });
    await iconChanged();
    await reload();
    setKey(null);
    return true;
  }, "✓ Saved. New installs use this icon");

  const saved = (f: "icon-192" | "maskable-512") => (now ? iconUrl(now, f) : `/scout-${f === "icon-192" ? "192" : "maskable"}.png?v=2`);
  const show = key && ready ? { ipad: shots[key], android: shots[`${key}-safe`] } : { ipad: saved("icon-192"), android: saved("maskable-512") };
  /* eslint-disable @next/next/no-img-element -- drawn here or served as is */
  return (
    <section className={`${card} mt-6 p-4`}>
      <h2 className={sectionTitle}>App icon</h2>
      <p className={`mb-3 text-sm ${muted}`}>The picture on the Home Screen when a phone or tablet installs the scouting app.</p>
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">The icon setting needs migration 0076. Until it&apos;s run, everyone gets the standard icon.</p>}
      <div className="mb-4 flex flex-wrap gap-6 text-center text-sm">
        {([["iPad and iPhone", show.ipad, "rounded-[22%]"], ["Android", show.android, "rounded-full"]] as const).map(([l, src, cut]) => (
          <figure key={l} className="m-0">{src ? <img src={src} alt={`Icon on ${l}`} className={`mx-auto size-24 border border-[color:var(--p-border)] object-cover ${cut}`} /> : <span className="block size-24" />}<figcaption className={`mt-1 ${muted}`}>{l}</figcaption></figure>
        ))}
        <p className={`mb-0 self-center text-left text-sm ${muted}`}>{key ? "Not saved yet" : "In use now"}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="group" aria-label="Picture">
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
        {ICON_BACKGROUNDS.map(([hex, label]) => <button key={hex} type="button" title={label} aria-label={label} aria-pressed={background === hex} style={{ background: hex }} className={`size-9 rounded-full border-2 ${background === hex ? "border-[color:var(--p-accent)] ring-2 ring-[color:var(--p-accent)] ring-offset-2" : "border-[color:var(--p-border-strong)]"}`}
          onClick={() => { setBg(hex); clear(); if (!key) setKey(ICON_CHOICES.some((c) => c.key === now?.choice) ? now!.choice : ICON_CHOICES[0]!.key); }} />)}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnCta} disabled={busy || !ready || !!err} onClick={store}>{busy ? "Saving…" : "Save icon"}</button>
        {key && <button type="button" className={btnGhost} disabled={busy} onClick={() => { setKey(null); setBg(null); clear(); }}>Cancel</button>}{mark}
      </div>
      <p className={`mb-0 mt-3 text-sm ${muted}`}>A device that already has the app: Android can take a day or more to change the icon, and an iPad or iPhone keeps the old one until the app is removed and added again. <b>Send every entry before removing it</b>, because that can erase what&apos;s still on the device. A team tablet then needs a new code.</p>
    </section>
  );
}
