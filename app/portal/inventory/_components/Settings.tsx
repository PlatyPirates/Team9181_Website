"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LOC_COLORS, SHAPES, defaultIpnCode, sizeClash, sizeKeys, partHref, shortDate, treeOrder, type Category, type Location, type Shape, type SpecField } from "@/lib/inventory";
import { dropCatalog, errMsg, rpc, sb } from "@/lib/inventory-client";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { InvPage, useInv } from "./shell";
import { Confirm, Empty, ErrorLine, Loading, Sheet, btnCta, btnGhost, btnSmall, card, inputCls, monoLabel, muted } from "./ui";

export default function Settings() {
  return <InvPage eyebrow="Admin" title="Settings" actions={<AllSettingsLink app="inventory" />}><SettingsSections /></InvPage>;
}

/** Admin settings, also shown in the Settings app. Each section shows only for people with that permission; RLS enforces the same rules. */
export function SettingsSections() {
  const { can, ready, error } = useInv();
  if (!ready) return <Loading />;
  if (error) return <ErrorLine>{error}</ErrorLine>;
  const any = can("settings") || can("manage_categories") || can("manage_locations") || can("delete_parts");
  if (!any) return <Empty>You don&apos;t have any Inventory settings to change.</Empty>;
  return (
    <div className="grid max-w-4xl grid-cols-1 gap-6">
      {can("settings") && <General />}
      {can("manage_categories") && <Categories />}
      {can("manage_locations") && <Locations />}
      {can("delete_parts") && <Archived />}
    </div>
  );
}

function useSaved() {
  const { reloadCatalog } = useInv();
  return async () => { dropCatalog(); await reloadCatalog(); };
}

// ---------------------------------------------------------------- general
interface S { buffer_pct: number; buffer_min: number; kerf: number; scrap_len: number; scrap_side: number; alerts_frequent: boolean; require_approval: boolean }
function General() {
  const saved = useSaved();
  const [s, setS] = useState<Record<keyof S, string | boolean> | null>(null);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  useEffect(() => {
    sb().from("inv_settings").select("buffer_pct, buffer_min, kerf, scrap_len, scrap_side, alerts_frequent, require_approval").maybeSingle()
      .then(({ data }) => data && setS(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === "boolean" ? v : String(v)])) as Record<keyof S, string | boolean>));
  }, []);
  if (!s) return <Loading rows={2} />;
  const num = (k: keyof S, label: string, hint: string) => (
    <label className="grid gap-1"><span className={monoLabel}>{label}</span>
      <input value={String(s[k])} onChange={(e) => setS({ ...s, [k]: e.target.value })} inputMode="decimal" className={inputCls} />
      <span className={`text-xs ${muted}`}>{hint}</span></label>
  );
  const save = async () => {
    const row = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === "boolean" ? v : Number(v)]));
    if (Object.values(row).some((v) => typeof v === "number" && !Number.isFinite(v))) { setMsg({ t: "Numbers only, please.", bad: true }); return; }
    const { error } = await sb().from("inv_settings").update({ ...row, updated_at: new Date().toISOString() }).eq("id", true);
    if (error) setMsg({ t: error.message, bad: true }); else { setMsg({ t: "Saved. Low-stock flags were re-checked." }); saved(); }
  };
  return (
    <section className={`${card} p-4`}>
      <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">General</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {num("buffer_pct", "Low-stock buffer (%)", "Flag a part as Low when it's within this much above its minimum.")}
        {num("buffer_min", "Buffer at least (units)", "So a minimum of 2 still gets a warning before it hits 2.")}
        {num("kerf", "Saw kerf (in.)", "Taken off every cut on sheets and long stock.")}
        {num("scrap_len", "Scrap under (in.) – long stock", "Leftovers shorter than this are offered as scrap.")}
        {num("scrap_side", "Scrap under (in.) – sheet side", "Sheet leftovers with a side shorter than this are scrap.")}
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.alerts_frequent} onChange={(e) => setS({ ...s, alerts_frequent: e.target.checked })} />
        Send low-stock alerts every cron run (default: one daily digest)</label>
      <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.require_approval} onChange={(e) => setS({ ...s, require_approval: e.target.checked })} />
        Students&apos; part edits need approval</label>
      {msg && <p className={`mt-2 text-sm ${msg.bad ? "text-[color:var(--p-error-text)]" : muted}`}>{msg.t}</p>}
      <button type="button" className={`${btnCta} mt-3`} onClick={save}>Save settings</button>
    </section>
  );
}

// ---------------------------------------------------------------- categories
function Categories() {
  const { catalog } = useInv();
  const saved = useSaved();
  const [edit, setEdit] = useState<Partial<Category> | null>(null);
  const tree = treeOrder(catalog?.categories ?? []);
  return (
    <section className={`${card} p-4`}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">Categories</h2>
        <button type="button" className={btnSmall} onClick={() => setEdit({ name: "", parent_id: null, fields: [], default_shape: "none", sort: 0 })}>+ Category</button>
      </div>
      <p className={`text-sm ${muted}`}>Each category has its own spec columns, used for the table, filters and the part form.
        IPN abbreviation: 3 letters or numbers, unique, by default the first 3 letters of the name (Fasteners → FAS). A part&apos;s IPN is FAS-number.
        Type the abbreviation in the box on each row; it saves when you press Enter or leave the box.</p>
      <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
        {tree.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 py-1.5" style={{ paddingLeft: `${c.depth * 1.25}rem` }}>
            <span className="min-w-0">{c.icon ? `${c.icon} ` : ""}<b>{c.name}</b> <span className={muted}>{c.fields.length ? `· ${c.fields.map((f) => f.label).join(", ")}` : ""}</span></span>
            <span className="flex shrink-0 items-center gap-1.5">
              <IpnCodeCell key={`${c.id}:${c.ipn_code ?? ""}`} c={c} onSaved={saved} />
              <button type="button" className={btnSmall} onClick={() => setEdit(c)}>Edit</button>
            </span>
          </li>
        ))}
      </ul>
      {edit && <CategorySheet c={edit} all={tree} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); saved(); }} />}
    </section>
  );
}

/** Quick IPN abbreviation box on each category row: type it, press Enter or leave the box to save. */
function IpnCodeCell({ c, onSaved }: { c: Category; onSaved: () => void }) {
  const [v, setV] = useState(c.ipn_code ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const len = 3;
  const save = async () => {
    const code = v.trim().toUpperCase() || null;
    if (code === (c.ipn_code ?? null)) { setErr(null); return; }
    if (code && code.length !== len) { setErr(`${len} letters or numbers`); return; }
    setBusy(true); setErr(null);
    const { error } = await sb().from("inv_categories").update({ ipn_code: code }).eq("id", c.id);
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onSaved();
  };
  return (
    <span className="relative">
      <input value={v} onChange={(e) => setV(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, len))} onBlur={save}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
        disabled={busy} maxLength={len} autoCapitalize="characters" placeholder={defaultIpnCode(c.name) || "ABC"}
        aria-label={`IPN abbreviation for ${c.name}`} title={err ?? `IPN abbreviation (${len} letters or numbers)`}
        className={`w-16 rounded border bg-transparent px-1.5 py-1 text-center font-mono text-xs uppercase ${err ? "border-[color:var(--p-error-border)] text-[color:var(--p-error-text)]" : "border-[color:var(--p-border-strong)]"}`} />
      {err && <span role="alert" className="absolute right-0 top-full z-10 mt-0.5 w-48 rounded bg-[color:var(--p-error-bg)] p-1 text-right text-[0.65rem] text-[color:var(--p-error-text)]">{err}</span>}
    </span>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);

function CategorySheet({ c, all, onClose, onSaved }: { c: Partial<Category>; all: (Category & { depth: number })[]; onClose: () => void; onSaved: () => void }) {
  const { catalog } = useInv();
  const [x, setX] = useState<Partial<Category>>({ ...c, fields: [...(c.fields ?? [])] });
  const [err, setErr] = useState<string | null>(null);
  const fields = x.fields ?? [];
  const shape = x.default_shape ?? "none";
  const shapeDef = SHAPES.find((s) => s.key === shape) ?? SHAPES[0]!;
  const labels = x.size_labels ?? {};
  const setLabel = (k: string, v: string) => setX({ ...x, size_labels: { ...labels, [k]: v } });
  // A spec field that is a size (same key, or "Diameter" on a spacer = OD) becomes that size's table
  // column when saved: parts enter it once, in the size. Bool fields are never sizes.
  const keys = sizeKeys(shape);
  const sizeOf = (f: SpecField) => {
    if (f.type === "bool") return null;
    if (keys.has(f.key)) return shapeDef.fields.find((s) => s.key === f.key) ?? null;
    const c = f.label.trim() ? sizeClash(f.label, shape, labels, f.type) : null;
    return c ? shapeDef.fields.find((s) => s.key === c.key) ?? null : null;
  };
  const asSize = fields.map(sizeOf);
  const setField = (i: number, f: Partial<SpecField>) => setX({ ...x, fields: fields.map((y, j) => (j === i ? { ...y, ...f } : y)) });
  // A category can't sit under itself or its own children.
  const below = new Set<string>();
  if (c.id) { below.add(c.id); let grew = true; while (grew) { grew = false; for (const k of all) if (k.parent_id && below.has(k.parent_id) && !below.has(k.id)) { below.add(k.id); grew = true; } } }
  const save = async () => {
    setErr(null);
    const clean = fields.filter((f) => f.label.trim()).map((f) => ({ ...f, key: f.key || slug(f.label), label: f.label.trim(),
      choices: f.type === "choice" ? (f.choices ?? []).map((s) => s.trim()).filter(Boolean) : undefined }));
    if (new Set(clean.map((f) => f.key)).size !== clean.length) { setErr("Two spec fields have the same name."); return; }
    const row = { name: x.name?.trim(), icon: x.icon?.trim() || null, parent_id: x.parent_id || null, sort: Number(x.sort) || 0,
      default_shape: shape, fields: clean,
      // Only names for this shape's fields that differ from the built-in ones.
      size_labels: Object.fromEntries(shapeDef.fields.map((f) => [f.key, labels[f.key]?.trim() ?? ""]).filter(([k, v]) => v && v !== shapeDef.fields.find((f) => f.key === k)!.label)), subteam: x.subteam || null, ipn_code: x.ipn_code?.trim().toUpperCase() || null };
    if (row.ipn_code && !/^[A-Z0-9]{3}$/.test(row.ipn_code)) { setErr("An IPN abbreviation is 3 letters or numbers, like FAS or 3DP."); return; }
    const q = c.id ? sb().from("inv_categories").update(row).eq("id", c.id).select("id").single() : sb().from("inv_categories").insert(row).select("id").single();
    const { data, error } = await q;
    if (error) { setErr(error.message); return; }
    // Turn spec fields that repeat a size into size columns, moving part values into the size.
    const merged = await rpc("inv_merge_size_specs", { p_category: data.id }).then(() => null, (e) => errMsg(e));
    if (merged) setErr(`Saved, but size fields weren't merged: ${merged}`); else onSaved();
  };
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const subs = all.filter((k) => k.parent_id === c.id).length;
  const remove = async () => {
    setBusy(true);
    const { error } = await sb().from("inv_categories").delete().eq("id", c.id!);
    setBusy(false);
    setConfirming(false);
    if (error) setErr(error.code === "23503" ? "It still has parts or sub-categories. Move them first." : error.message); else onSaved();
  };
  return (
    <Sheet title={c.id ? `Edit ${c.name}` : "New category"} onClose={onClose}>
      <div className="grid gap-3">
        <div className="grid grid-cols-[4rem_1fr] gap-2">
          <label className="grid gap-1"><span className={monoLabel}>Icon</span><input value={x.icon ?? ""} onChange={(e) => setX({ ...x, icon: e.target.value })} className={inputCls} maxLength={4} /></label>
          <label className="grid gap-1"><span className={monoLabel}>Name</span><input value={x.name ?? ""} onChange={(e) => setX({ ...x, name: e.target.value })} className={inputCls} required /></label>
        </div>
        <label className="grid gap-1"><span className={monoLabel}>Inside</span>
          <select value={x.parent_id ?? ""} onChange={(e) => setX({ ...x, parent_id: e.target.value || null })} className={inputCls}>
            <option value="">Top level</option>
            {all.filter((k) => !below.has(k.id)).map((k) => <option key={k.id} value={k.id}>{"  ".repeat(k.depth)}{k.name}</option>)}
          </select></label>
        <label className="grid gap-1"><span className={monoLabel}>IPN abbreviation (3 letters or numbers)</span>
          <input value={x.ipn_code ?? ""} onChange={(e) => setX({ ...x, ipn_code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
            maxLength={3} autoCapitalize="characters" className={`${inputCls} font-mono`} placeholder={defaultIpnCode(x.name ?? "") || "FAS"} />
          {!c.id && !x.ipn_code && <span className={`text-xs ${muted}`}>Leave it blank to use {defaultIpnCode(x.name ?? "") ? <b className="font-mono">{defaultIpnCode(x.name ?? "")}</b> : "the first 3 letters of the name"}.</span>}
          {c.id && (c.ipn_code ?? "") !== (x.ipn_code ?? "") && <span className={`text-xs ${muted}`}>Changing it renames the IPN of every part in this category (printed IPN labels keep the old one).</span>}
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-2 grid gap-1"><span className={monoLabel}>Usual shape</span>
            <select value={x.default_shape ?? "none"} onChange={(e) => setX({ ...x, default_shape: e.target.value as Shape })} className={inputCls}>
              {SHAPES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select></label>
          <label className="grid gap-1"><span className={monoLabel}>Order</span><input type="number" value={x.sort ?? 0} onChange={(e) => setX({ ...x, sort: Number(e.target.value) })} className={inputCls} /></label>
        </div>
        <label className="grid gap-1"><span className={monoLabel}>Subteam (approvers)</span>
          <select value={x.subteam ?? ""} onChange={(e) => setX({ ...x, subteam: e.target.value || null })} className={inputCls}>
            <option value="">Any</option>{(catalog?.subteams ?? []).map((s) => <option key={s}>{s}</option>)}
          </select></label>
        {shapeDef.fields.length > 0 && (
          <div className="grid gap-2">
            <span className={monoLabel}>Size field names</span>
            <p className={`text-xs ${muted}`}>Every {shapeDef.label.toLowerCase()} part already has these sizes. Rename them to what this category calls them (Wheels: OD → Diameter).</p>
            <div className="grid grid-cols-2 gap-2">
              {shapeDef.fields.map((f) => (
                <label key={f.key} className="grid gap-1 text-xs"><span className={muted}>{f.label}{f.unit ? ` (${f.unit})` : ""}</span>
                  <input value={labels[f.key] ?? ""} onChange={(e) => setLabel(f.key, e.target.value)} className={inputCls} aria-label={`Name for ${f.label}`}
                    placeholder={fields.find((s, i) => asSize[i]?.key === f.key)?.label.trim() || f.label} />
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-2">
          <span className={monoLabel}>Spec fields</span>
          <p className={`text-xs ${muted}`}>Anything that isn&apos;t a size: type, material, color, durometer.</p>
          {fields.map((f, i) => (
            <div key={i} className="grid gap-1 rounded border border-[color:var(--p-border)] p-2">
              <div className="flex gap-1">
                <input value={f.label} onChange={(e) => setField(i, { label: e.target.value })} placeholder="Label, e.g. Thread" className={inputCls} aria-label="Field label" />
                <select value={f.type} onChange={(e) => setField(i, { type: e.target.value as SpecField["type"] })} className={`${inputCls} w-28`} aria-label="Field type">
                  <option value="choice">Choice</option><option value="text">Text</option><option value="number">Number</option><option value="bool">Yes/No</option>
                </select>
                <button type="button" className={btnSmall} disabled={i === 0} onClick={() => { const n = [...fields]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; setX({ ...x, fields: n }); }} aria-label="Move up">↑</button>
                <button type="button" className={btnSmall} onClick={() => setX({ ...x, fields: fields.filter((_, j) => j !== i) })} aria-label="Remove field">×</button>
              </div>
              {f.type === "choice" && <input value={(f.choices ?? []).join(", ")} onChange={(e) => setField(i, { choices: e.target.value.split(",") })} placeholder="Choices, comma separated" className={inputCls} />}
              {f.type === "number" && <input value={f.unit ?? ""} onChange={(e) => setField(i, { unit: e.target.value || undefined })} placeholder="Unit (in., mm, lb)" className={inputCls} />}
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.in_table !== false} onChange={(e) => setField(i, { in_table: e.target.checked })} /> Show as a table column</label>
              {asSize[i] && (
                <span className="rounded bg-[color:var(--p-hint-bg)] px-2 py-1 text-xs">
                  Size column: parts enter it once, as the <b>{asSize[i]!.label}</b> size{asSize[i]!.text ? "" : " (inches)"}. It shows in the parts table and filters.
                  {!keys.has(f.key) && " Saving links it and moves values already typed into it."}
                </span>
              )}
            </div>
          ))}
          <button type="button" className={`${btnSmall} justify-self-start`} onClick={() => setX({ ...x, fields: [...fields, { key: "", label: "", type: "choice", choices: [], in_table: true }] })}>+ Spec field</button>
          {c.id && <p className={`text-xs ${muted}`}>Renaming a field keeps its data; removing one hides it (the values stay on the parts).</p>}
        </div>
        <ErrorLine>{err}</ErrorLine>
        <div className="flex gap-2">
          <button type="button" className={btnCta} onClick={save}>Save</button>
          {c.id && <button type="button" className={btnGhost} onClick={() => setConfirming(true)}>Delete</button>}
        </div>
        {confirming && (
          <Confirm title={`Delete the ${c.name} category?`} busy={busy} onConfirm={remove} onCancel={() => setConfirming(false)}>
            This can&apos;t be undone.{" "}
            {subs > 0
              ? `It has ${subs} sub-categor${subs === 1 ? "y" : "ies"}, so it can't be deleted until they're moved or deleted.`
              : "A category that still has parts can't be deleted; move them to another category first."}
          </Confirm>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- locations
function Locations() {
  const { catalog } = useInv();
  const saved = useSaved();
  const [edit, setEdit] = useState<Partial<Location> | null>(null);
  const tree = treeOrder(catalog?.locations ?? []);
  return (
    <section id="locations" className={`${card} p-4`}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">Locations</h2>
        <button type="button" className={btnSmall} onClick={() => setEdit({ code: "", name: "", parent_id: null, color: null, sort: 0 })}>+ Location</button>
      </div>
      <p className={`text-sm ${muted}`}>A color set on a cabinet carries down to its shelves and bins unless they have their own.</p>
      <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
        {tree.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-2 py-1.5" style={{ paddingLeft: `${l.depth * 1.25}rem` }}>
            <span className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: l.eff_color ? LOC_COLORS[l.eff_color].hex : "#94a3b8" }} aria-hidden />
              <b className="font-mono">{l.code}</b> {l.name}</span>
            <button type="button" className={btnSmall} onClick={() => setEdit(l)}>Edit</button>
          </li>
        ))}
      </ul>
      {edit && <LocationSheet l={edit} all={tree} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); saved(); }} />}
    </section>
  );
}

function LocationSheet({ l, all, onClose, onSaved }: { l: Partial<Location>; all: (Location & { depth: number })[]; onClose: () => void; onSaved: () => void }) {
  const [x, setX] = useState<Partial<Location>>(l);
  const [err, setErr] = useState<string | null>(null);
  const below = new Set<string>();
  if (l.id) { below.add(l.id); let grew = true; while (grew) { grew = false; for (const k of all) if (k.parent_id && below.has(k.parent_id) && !below.has(k.id)) { below.add(k.id); grew = true; } } }
  const save = async () => {
    const row = { code: x.code?.trim().toUpperCase(), name: x.name?.trim(), parent_id: x.parent_id || null, color: x.color || null, sort: Number(x.sort) || 0, notes: x.notes?.trim() || null };
    const { error } = l.id ? await sb().from("inv_locations").update(row).eq("id", l.id) : await sb().from("inv_locations").insert(row);
    if (error) setErr(error.code === "23505" ? "That code is taken." : error.code === "23514" ? "Codes are letters, numbers and dashes (up to 16)." : error.message); else onSaved();
  };
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const archive = async () => {
    setBusy(true);
    const { error } = await sb().from("inv_locations").update({ archived_at: new Date().toISOString() }).eq("id", l.id!);
    setBusy(false);
    setConfirming(false);
    if (error) setErr(error.message); else onSaved();
  };
  return (
    <Sheet title={l.id ? `Edit ${l.code}` : "New location"} onClose={onClose}>
      <div className="grid gap-3">
        <div className="grid grid-cols-[7rem_1fr] gap-2">
          <label className="grid gap-1"><span className={monoLabel}>Code</span><input value={x.code ?? ""} onChange={(e) => setX({ ...x, code: e.target.value })} className={`${inputCls} font-mono uppercase`} placeholder="B3" required /></label>
          <label className="grid gap-1"><span className={monoLabel}>Name</span><input value={x.name ?? ""} onChange={(e) => setX({ ...x, name: e.target.value })} className={inputCls} placeholder="Blue cabinet, shelf 3" required /></label>
        </div>
        <label className="grid gap-1"><span className={monoLabel}>Inside</span>
          <select value={x.parent_id ?? ""} onChange={(e) => setX({ ...x, parent_id: e.target.value || null })} className={inputCls}>
            <option value="">Top level</option>
            {all.filter((k) => !below.has(k.id)).map((k) => <option key={k.id} value={k.id}>{"  ".repeat(k.depth)}{k.code} · {k.name}</option>)}
          </select></label>
        <fieldset><legend className={monoLabel}>Color</legend>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={!x.color} onClick={() => setX({ ...x, color: null })} className={`rounded border px-2 py-1 text-xs ${!x.color ? "ring-2 ring-[color:var(--p-cta-bg)]" : ""}`}>Inherit</button>
            {(Object.keys(LOC_COLORS) as (keyof typeof LOC_COLORS)[]).map((k) => (
              <button key={k} type="button" aria-pressed={x.color === k} onClick={() => setX({ ...x, color: k })} aria-label={LOC_COLORS[k].label}
                className={`size-7 rounded ${x.color === k ? "ring-2 ring-[color:var(--p-cta-bg)] ring-offset-2" : ""}`} style={{ background: LOC_COLORS[k].hex }} />
            ))}
          </div></fieldset>
        <label className="grid gap-1"><span className={monoLabel}>Notes</span><input value={x.notes ?? ""} onChange={(e) => setX({ ...x, notes: e.target.value })} className={inputCls} /></label>
        <ErrorLine>{err}</ErrorLine>
        <div className="flex gap-2">
          <button type="button" className={btnCta} onClick={save}>Save</button>
          {l.id && <button type="button" className={btnGhost} onClick={() => setConfirming(true)}>Archive</button>}
        </div>
        {confirming && (
          <Confirm title={`Archive ${l.code} · ${l.name}?`} confirmLabel="Archive" busy={busy} onConfirm={archive} onCancel={() => setConfirming(false)}>
            It disappears from the location list and from location pickers. There&apos;s no button to bring it back yet.
          </Confirm>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- archived parts
function Archived() {
  const [rows, setRows] = useState<{ id: string; code: string; name: string; archived_at: string; archive_reason: string | null }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => sb().from("inv_parts").select("id, code, name, archived_at, archive_reason").not("archived_at", "is", null).order("archived_at", { ascending: false }).limit(100)
    .then(({ data, error }) => (error ? setErr(error.message) : setRows(data ?? [])));
  useEffect(() => { load(); }, []);
  return (
    <section className={`${card} p-4`}>
      <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">Archived parts</h2>
      <ErrorLine>{err}</ErrorLine>
      {!rows ? <Loading rows={2} /> : rows.length === 0 ? <p className={`text-sm ${muted}`}>None.</p> : (
        <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
              <span><Link href={partHref(r.code)} className="font-semibold">{r.name}</Link> <span className={muted}>· {shortDate(r.archived_at)}{r.archive_reason ? ` · ${r.archive_reason}` : ""}</span></span>
              <button type="button" className={btnSmall} onClick={async () => {
                try { await rpc("inv_archive_part", { p_part: r.id, p_reason: null, p_restore: true }); load(); } catch (e) { setErr(errMsg(e)); }
              }}>Restore</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
