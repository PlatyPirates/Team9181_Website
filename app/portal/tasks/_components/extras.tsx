"use client";
// The Notes and Links columns, the ones a board adds for itself, and the menu that shows, hides and adds them.
import { useContext, useState } from "react";
import { createPortal } from "react-dom";
import { COL_KINDS, COLORS, linkText, NOTES, type Board, type Card, type ColKind, type ColumnDef, type LinkItem } from "@/lib/tasks";
import { bigBtn, btnCta, btnGhost, btnSmall, inputCls, lbl, Sheet, solidBtn, tint, toast } from "./bits";
import { Choice, PatchContext, Pop, root, stop } from "./fields";
import { HoldConfirm } from "./hold";
import { useTasks } from "./shell";
import { useCols } from "./TaskRow";

const mutedText = "text-[color:var(--t-muted)]";
const input = `${inputCls} md:!py-1.5 md:text-[13px]`;
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "example.com/x" is fine to type. Null: not a web address. */
function webUrl(s: string): string | null {
  const t = s.trim(), full = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  if (!t || /\s/.test(t) || (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^(https?:|[^/:]+:\d)/i.test(t))) return null;
  try { const u = new URL(full); return u.hostname.includes(".") || u.hostname === "localhost" ? u.href : null; } catch { return null; }
}

/** One extra column of a task: shows what's in it, and changes it when clicked. `full`: on the task itself, nothing cut off. `label`: say which column it is where there's no header. */
export function ExtraField({ c, col, full, label }: { c: Card; col: ColumnDef; full?: boolean; label?: boolean }) {
  const { uid, board, run } = useTasks();
  const patch = useContext(PatchContext);
  const [draft, setDraft] = useState("");
  const [links, setLinks] = useState<LinkItem[]>([]);
  const b = board(c.board);
  const edits = !!b && !b.archived && (b.manages || c.runs || c.who.includes(uid) || c.created_by === uid);
  const v = c.extra[col.id];
  const save = (x: unknown) => {
    const now = x === "" || x === false || (Array.isArray(x) && !x.length) ? null : x ?? null;
    if (JSON.stringify(now) === JSON.stringify(v ?? null)) return;
    const extra = { ...c.extra };
    if (now === null) delete extra[col.id]; else extra[col.id] = now;
    patch(c.id, { extra });
    run("tsk_set_extra", { p_task: c.id, p_col: col.id, p_value: now });
  };
  const tag = label && <span className={`mr-1 text-[length:var(--td,11px)] @2xl:hidden ${mutedText}`}>{col.name}:</span>;
  const blank = <span className={`text-[length:var(--td,11px)] ${mutedText}`}>{full ? "+ add" : "–"}</span>;
  const cut = full ? "whitespace-pre-wrap break-words" : "block truncate";

  if (col.kind === "check") {
    return (
      <span className="flex items-center">{tag}
        <button type="button" role="checkbox" aria-checked={!!v} aria-label={`${col.name}: ${c.title}`} disabled={!edits} onClick={() => save(!v)} className="relative z-10 -m-1.5 grid size-7 place-items-center">
          <span aria-hidden className={`grid size-4 place-items-center rounded border-2 text-[11px] font-bold leading-none ${v ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[#b8a378]"}`}>{v ? "✓" : ""}</span>
        </button></span>
    );
  }

  if (col.kind === "links") {
    const list = (v as LinkItem[] | undefined) ?? [];
    const anchors = list.map((l, i) => (
      <a key={i} href={l.url} target="_blank" rel="noopener noreferrer" draggable={false} title={l.url} className={`relative z-10 min-w-0 ${full ? "break-all" : "truncate"} text-[length:var(--td,12.5px)]`}>{linkText(l)}</a>
    ));
    const shown = full ? anchors : anchors.slice(0, 2);
    const done = () => {
      const out: LinkItem[] = [];
      for (const l of links) {
        if (!l.url.trim() && !l.text.trim()) continue;
        const url = webUrl(l.url);
        if (!url) { toast({ text: l.url.trim() ? `“${l.url.trim()}” isn't a web address, so it wasn't saved.` : `“${l.text.trim()}” has no address, so it wasn't saved.`, bad: true }); continue; }
        out.push({ url, text: l.text.trim() });
      }
      save(out);
    };
    const set = (i: number, p: Partial<LinkItem>) => setLinks((x) => x.map((l, j) => (j === i ? { ...l, ...p } : l)));
    return (
      <span className="flex min-w-0 max-w-full items-center gap-1.5">{tag}
        <span className={`flex min-w-0 ${full ? "flex-wrap gap-x-3 gap-y-1" : "flex-col"}`}>{shown}{list.length > shown.length && <span className={`text-[11px] ${mutedText}`}>+{list.length - shown.length} more</span>}</span>
        {edits ? (
          <Pop label={`${col.name}: ${list.length ? "change" : "add a link"}`} title={col.name} width={320} onOpen={() => setLinks(list.length ? list : [{ url: "", text: "" }])} onClose={done}
            trigger={list.length ? <span aria-hidden className={`px-1 text-xs ${mutedText}`}>✎</span> : blank}>
            {(close) => (
              <form onSubmit={(e) => { e.preventDefault(); close(); }} className="grid gap-2 md:p-1.5">
                {links.map((l, i) => (
                  <div key={i} className="grid gap-1 border-b border-[color:var(--t-row-line)] pb-2">
                    <div className="flex gap-1"><input value={l.url} onChange={(e) => set(i, { url: e.target.value })} inputMode="url" autoCapitalize="none" autoComplete="off" maxLength={2000} placeholder="Web address" aria-label={`Link ${i + 1} address`} className={input} />
                      <button type="button" onClick={() => setLinks((x) => x.filter((_, j) => j !== i))} aria-label={`Remove link ${i + 1}`} className="px-2 text-lg leading-none">×</button></div>
                    <input value={l.text} onChange={(e) => set(i, { text: e.target.value })} maxLength={120} placeholder="Text to show (optional)" aria-label={`Link ${i + 1} text`} className={input} />
                  </div>
                ))}
                <div className="flex gap-2">{links.length < 10 && <button type="button" onClick={() => setLinks((x) => [...x, { url: "", text: "" }])} className={btnSmall}>+ Another link</button>}<span className="flex-1" /><button className={solidBtn}>Save</button></div>
              </form>
            )}
          </Pop>
        ) : !list.length && !full && blank}
      </span>
    );
  }

  if (col.kind === "choice") {
    const i = col.options.indexOf(String(v));
    const chip = (x: string, n: number) => <span className="tsk-tint inline-block max-w-full truncate rounded-[10px] px-2 py-0.5 text-[length:var(--td,11px)] font-bold" style={tint(COLORS[(n * 3 + 5) % COLORS.length]!)}>{x}</span>;
    const now = v == null ? blank : chip(String(v), i < 0 ? 9 : i);
    if (!edits) return <span className="min-w-0">{tag}{now}</span>;
    return (
      <span className="flex min-w-0 items-center">{tag}
        <Pop label={`${col.name}: ${v ?? "not set"}. Change`} title={col.name} trigger={now} className="max-w-full">
          {(close) => <>{col.options.map((x, n) => <Choice key={x} on={x === v} onClick={() => { close(); save(x); }}>{chip(x, n)}</Choice>)}{v != null && <Choice onClick={() => { close(); save(null); }}>Clear</Choice>}</>}
        </Pop></span>
    );
  }

  const text = v == null ? blank : <span className={cut}>{col.kind === "date" ? shortDate(String(v)) : col.kind === "number" ? Number(v).toLocaleString("en-US") : String(v)}</span>;
  if (!edits) return <span className={`min-w-0 ${full ? "" : "max-w-full"}`} title={full || v == null ? undefined : String(v)}>{tag}{text}</span>;
  const long = col.kind === "text";
  const finish = () => {
    if (col.kind === "number") { if (draft.trim() === "") save(null); else if (Number.isFinite(Number(draft))) save(Number(draft)); } else save(draft.trim());
  };
  return (
    <span className="flex min-w-0 max-w-full items-center">{tag}
      <Pop label={v == null ? `${col.name}: add` : `${col.name}: ${v}`} title={col.name} trigger={text} className="min-w-0 max-w-full text-left" width={long ? 320 : 200} onOpen={() => setDraft(v == null ? "" : String(v))} onClose={finish}>
        {(close) => (
          <form onSubmit={(e) => { e.preventDefault(); close(); }} className="grid gap-2 md:p-1.5">
            {long
              ? <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={col.id === NOTES.id ? 5 : 3} maxLength={2000} aria-label={col.name} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); close(); } }} className={input} />
              : <input type={col.kind === "date" ? "date" : "number"} step="any" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={col.name} className={input} />}
            <button className={`${solidBtn} justify-self-end`}>Save</button>
          </form>
        )}
      </Pop></span>
  );
}

/** Show, hide and add columns. `plus`: the small one at the end of the column names. */
export function ColumnsMenu({ b, plus }: { b: Board; plus?: boolean }) {
  const { run } = useTasks();
  const { all, hidden, setHidden } = useCols();
  const [edit, setEdit] = useState<Partial<ColumnDef> | null>(null);
  const [gone, setGone] = useState<ColumnDef | null>(null);
  const own = b.manages && !b.archived;
  return (
    <>
      <Pop label={own ? "Columns: show, hide or add" : "Columns: show or hide"} title="Columns" width={250}
        trigger={plus ? <span aria-hidden className="grid size-6 place-items-center text-lg leading-none text-[color:var(--p-accent)]">+</span> : <span className={btnGhost}>Columns</span>}>
        {(close) => (
          <>
            {all.map((c) => (
              <div key={c.key} className="flex items-center rounded-lg hover:bg-[color:var(--p-hint-bg)]">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 px-2.5 normal-case md:min-h-8"><input type="checkbox" checked={!hidden.includes(c.key)} onChange={(e) => setHidden(e.target.checked ? hidden.filter((x) => x !== c.key) : [...hidden, c.key])} className="size-4 shrink-0 accent-[#15803d]" /><span className="truncate">{c.label}</span></label>
                {own && c.def && b.columns.includes(c.def) && <button type="button" onClick={() => { close(); setEdit(c.def!); }} aria-label={`Edit the ${c.label} column`} className="px-2.5 py-1">✎</button>}
              </div>
            ))}
            {own && <div className="mt-1 border-t border-[color:var(--t-row-line)] pt-1"><Choice onClick={() => { close(); setEdit({ name: "", kind: "text", options: [] }); }}><b className="text-[color:var(--p-accent)]">+ Add a column</b></Choice></div>}
            <p className={`px-2.5 pb-1 pt-1.5 text-[11.5px] ${mutedText}`}>Hiding and reordering only change it for you, on this device.</p>
          </>
        )}
      </Pop>
      {edit && createPortal(<div onClick={stop}><ColumnSheet b={b} col={edit} onClose={() => setEdit(null)} onDelete={() => { setGone(edit as ColumnDef); setEdit(null); }} /></div>, root())}
      {gone && createPortal(<HoldConfirm title={`Delete the ${gone.name} column?`} onCancel={() => setGone(null)} onConfirm={() => { run("tsk_delete_column", { p_column: gone.id }, `${gone.name} deleted.`); setGone(null); }}>Everything typed in it on this board goes too. You can restore it for 30 days, under Deleted on the board.</HoldConfirm>, root())}
    </>
  );
}

function ColumnSheet({ b, col, onClose, onDelete }: { b: Board; col: Partial<ColumnDef>; onClose: () => void; onDelete: () => void }) {
  const { run } = useTasks();
  const [name, setName] = useState(col.name ?? "");
  const [kind, setKind] = useState<ColKind>(col.kind ?? "text");
  const [options, setOptions] = useState((col.options ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run("tsk_save_column", { p: { id: col.id ?? "", board: b.id, name, kind, options: kind === "choice" ? options.split("\n") : [] } }, col.id ? "Column saved." : `${name.trim()} added to ${b.name}.`);
    setBusy(false);
    if (r !== undefined) onClose();
  };
  return (
    <Sheet title={col.id ? `Edit ${col.name}` : "Add a column"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder="e.g. Machine" className={inputCls} /></label>
        {!col.id && (
          <fieldset className="grid gap-1.5"><legend className={`${lbl} mb-1.5`}>What goes in it</legend>
            <div className="grid grid-cols-2 gap-2">{COL_KINDS.map((k) => (
              <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)} className={`rounded-xl border-2 px-3 py-2 text-left ${kind === k.key ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)]"}`}><b className="block">{k.label}</b><span className={`text-xs ${mutedText}`}>{k.hint}</span></button>
            ))}</div>
          </fieldset>
        )}
        {kind === "choice" && <label className="grid gap-1.5"><span className={lbl}>Choices, one per line</span><textarea value={options} onChange={(e) => setOptions(e.target.value)} rows={5} required placeholder={"CNC router\nMill\nLathe"} className={inputCls} /></label>}
        <p className={`text-xs ${mutedText}`}>Everyone sees it on the {b.name} board. Other boards don&apos;t get it.</p>
        <div className="flex gap-2">
          {col.id && <button type="button" onClick={onDelete} className={`${btnGhost} !text-[color:var(--t-late)]`}>Delete</button>}
          <button disabled={busy || !name.trim()} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Sheet>
  );
}
