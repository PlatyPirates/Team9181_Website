"use client";
import { useEffect, useRef, useState } from "react";
import { LoadingFace } from "@/components/PortalLoading";
import { LOADING_BUCKET, LOADING_MAX_MB, LOADING_SIZES, LOADING_TYPES, MASCOT, loadingArt, type LoadingSetting, type LoadingSize } from "@/lib/loading-art";
import { createClient } from "@/utils/supabase/client";
import { btnCta, btnGhost, card, inputBase, muted } from "../../calendar/styles";
import SavedMark from "../SavedMark";
import { saveLoadingArt } from "./actions";

/** Pick the picture on the loading screen, see it move, then save. */
export default function LoadingForm({ saved }: { saved: LoadingSetting }) {
  const [now, setNow] = useState(saved); // what's saved
  const [path, setPath] = useState(saved.path);
  const [size, setSize] = useState<LoadingSize>(saved.size);
  const [sway, setSway] = useState(saved.sway);
  const [file, setFile] = useState<{ file: File; url: string } | null>(null);
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; error?: string }>({});
  const pick = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);

  const own = !!file || !!path;
  const shown = file ? { src: file.url, video: file.file.type.startsWith("video/"), px: LOADING_SIZES.find((s) => s.key === size)!.px, sway } : loadingArt({ path, size, sway });
  const changed = !!file || path !== now.path || (own && (size !== now.size || sway !== now.sway));

  function choose(f: File | undefined) {
    if (!f) return;
    if (!LOADING_TYPES[f.type]) return setState({ error: "Use a GIF, WebP, PNG, JPG, SVG or AVIF picture, or an MP4 or WebM video." });
    if (f.size > LOADING_MAX_MB * 1048576) return setState({ error: `That file is ${(f.size / 1048576).toFixed(1)} MB. The most is ${LOADING_MAX_MB} MB.` });
    setFile({ file: f, url: URL.createObjectURL(f) });
    // Something that already moves doesn't need to sway as well.
    setSway(!/gif|video/.test(f.type));
    setState({});
  }

  async function save() {
    setState({ busy: true });
    const store = createClient().storage.from(LOADING_BUCKET);
    let next = path;
    try {
      if (file) {
        next = `${crypto.randomUUID()}.${LOADING_TYPES[file.file.type]}`;
        const { error } = await store.upload(next, file.file, { contentType: file.file.type, cacheControl: "31536000" });
        if (error) return setState({ error: error.message });
      }
      const r = await saveLoadingArt({ path: next, size, sway });
      if (r.error) {
        if (file && next) await store.remove([next]);
        return setState({ error: r.error });
      }
      setNow({ path: next, size, sway }); setPath(next); setFile(null); setState({ ok: true });
    } catch {
      setState({ error: "Couldn't save. Check your connection and try again." });
    }
  }

  return (
    <div className={`${card} grid grid-cols-1 gap-5 p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]`}>
      <div className="flex min-w-0 flex-col items-start gap-4 text-sm">
        <p className={`!m-0 ${muted}`}>Shows while an app opens. A GIF, animated WebP or PNG, or a short video without sound all move by themselves. Up to {LOADING_MAX_MB} MB, but under 1 MB shows up fastest. Anyone with the link can see it, so don&apos;t use anything private.</p>
        <input ref={pick} type="file" accept={Object.keys(LOADING_TYPES).join(",")} aria-label="Loading screen picture" className="sr-only" tabIndex={-1}
          onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost} disabled={state.busy} onClick={() => pick.current?.click()}>{own ? "Choose another file" : "Choose a picture or GIF"}</button>
          {own && <button type="button" className={btnGhost} disabled={state.busy} onClick={() => { setFile(null); setPath(null); setState({}); }}>Use the mascot</button>}
        </div>
        {own && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-[color:var(--p-text)]">
            <label className="flex items-center gap-2 font-semibold">Size
              <select value={size} onChange={(e) => { setSize(e.target.value as LoadingSize); setState({}); }} className={inputBase}>
                {LOADING_SIZES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={sway} onChange={(e) => { setSway(e.target.checked); setState({}); }} className="size-4" />Sway gently</label>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={btnCta} disabled={state.busy || !changed} onClick={save}>{state.busy ? "Saving…" : "Save"}</button>
          <SavedMark show={!!state.ok} error={state.error} />
        </div>
      </div>
      <div aria-label="Preview" role="img" className="portal-root flex min-h-72 min-w-0 flex-col items-center justify-center gap-5 overflow-hidden rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-bg)] p-5 text-center">
        <LoadingFace art={own ? shown : MASCOT} title="Training" />
      </div>
    </div>
  );
}
