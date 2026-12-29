"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  IPN_SUFFIX_RE, PIECE_SHAPES, SHAPES, cleanIpnSuffix, cleanSize, ipnPrefix, partHref, sizeFieldsFor, sizeKeys, sizeLine, suggestFromSiblings, treeOrder,
  type Part, type PartView, type Shape, type SiblingPart,
} from "@/lib/inventory";
import { errMsg, rpc, sb, signedUrls, uploadPhoto } from "@/lib/inventory-client";
import { InvPage, useInv } from "./shell";
import { AddCodeSheet, CodeRow, PartQr } from "./PartCodes";
import { PhotoViewer } from "./PhotoViewer";
import { ErrorLine, Loading, btnCta, btnGhost, btnSmall, card, inputCls, monoLabel, muted } from "./ui";

type Draft = Omit<Part, "id" | "code" | "ipn" | "on_hand" | "allocated" | "available" | "low_level" | "uncut_left" | "archived_at" | "archive_reason" | "updated_at"
  | "size" | "specs" | "min_qty" | "pack_qty" | "price"> & {
  size: Record<string, string>; specs: Record<string, string>; min_qty: string; pack_qty: string; price: string; tagText: string;
};

const BLANK: Draft = {
  name: "", description: null, category_id: "", shape: "none", size: {}, specs: {}, part_no: null, vendor_id: null, vendor2_id: null, url: null,
  unit: "each", pack_qty: "", price: "", price_on: null, links: [], default_location_id: null, min_qty: "", track_pieces: false, keep_uncut: false,
  is_component: true, is_assembly: false, is_virtual: false, purchasable: true, made_in_house: false, consumable: false, locked: false,
  subteam: null, tags: [], tagText: "", notes: null, photos: [], ipn_suffix: null,
};

const toDraft = (p: Part): Draft => {
  // A spec value saved under a size key (older parts) moves into the size, which is the one input now.
  const keys = sizeKeys(p.shape);
  const size: Record<string, string> = Object.fromEntries(Object.entries(p.size ?? {}).map(([k, v]) => [k, String(v)]));
  const specs: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.specs ?? {})) {
    if (keys.has(k)) { if (!size[k] && v != null && String(v).trim()) size[k] = String(v); } else specs[k] = v as string;
  }
  return draftOf(p, size, specs);
};
const draftOf = (p: Part, size: Record<string, string>, specs: Record<string, string>): Draft => ({
  ...BLANK, ...p, size, specs,
  min_qty: p.min_qty == null ? "" : String(p.min_qty), pack_qty: p.pack_qty == null ? "" : String(p.pack_qty),
  price: p.price == null ? "" : String(p.price), tagText: (p.tags ?? []).join(", "),
});

const n = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));
const t = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

/** The draft as the database stores it, so it compares cleanly with inv_part_snapshot(). */
function toRecord(d: Draft) {
  return {
    name: d.name.trim(), description: t(d.description), category_id: d.category_id, shape: d.shape, size: cleanSize(d.shape, d.size),
    // Size keys live in size only, so a stale spec copy can't override the size in the table.
    specs: Object.fromEntries(Object.entries(d.specs).filter(([k, v]) => v !== "" && v != null && !sizeKeys(d.shape).has(k))),
    part_no: t(d.part_no), vendor_id: d.vendor_id || null, vendor2_id: d.vendor2_id || null, url: t(d.url), unit: t(d.unit) ?? "each",
    pack_qty: n(d.pack_qty), price: n(d.price), links: d.links.filter((l) => l.url.trim()), default_location_id: d.default_location_id || null,
    min_qty: n(d.min_qty), track_pieces: d.track_pieces, keep_uncut: d.keep_uncut, is_component: d.is_component, is_assembly: d.is_assembly,
    is_virtual: d.is_virtual, purchasable: d.purchasable, made_in_house: d.made_in_house, consumable: d.consumable, locked: d.locked,
    ipn_suffix: d.ipn_suffix ? cleanIpnSuffix(d.ipn_suffix) || null : null,
    subteam: t(d.subteam), tags: d.tagText.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean), notes: t(d.notes), photos: d.photos,
  };
}

/**
 * With cacheComponents, Next keeps a page you leave mounted (hidden in <Activity>), and
 * /new?dup=… → /new reuses the same instance, so a canceled or unfinished part would come back.
 * The key gives each URL its own form, and a plain new part starts blank on every visit.
 * Duplicate and edit keep their state as before.
 */
export default function PartFormPage() {
  const sp = useSearchParams();
  const fresh = !sp.get("edit") && !sp.get("dup");
  const [visit, setVisit] = useState(0);
  // Cleanup runs when the page is hidden or left: the next visit gets a new form.
  useEffect(() => {
    if (!fresh) return;
    return () => setVisit((v) => v + 1);
  }, [fresh]);
  return <PartForm key={`${sp.toString()}#${fresh ? visit : 0}`} />;
}

function PartForm() {
  const sp = useSearchParams();
  const router = useRouter();
  const { catalog, can, ready } = useInv();
  const editCode = sp.get("edit");
  const dupCode = sp.get("dup");
  // From the Scan page: a code nobody has linked yet, to attach to the new part.
  const scanned = !editCode && !dupCode ? sp.get("code") : null;
  const scannedFmt = sp.get("fmt");
  // From a purchased item: fills in what the purchase knows, and links the item when the part is saved.
  const lineId = !editCode && !dupCode ? sp.get("line") : null;
  const [line, setLine] = useState<{ id: string; qty_received: number; condition: string | null } | null>(null);
  const [base, setBase] = useState<PartView | null>(null);
  const [d, setD] = useState<Draft | null>(editCode || dupCode ? null : { ...BLANK, name: sp.get("name") ?? "", category_id: sp.get("cat") ?? "" });
  const [startQty, setStartQty] = useState("");
  const [startLoc, setStartLoc] = useState("");
  const [note, setNote] = useState(scanned ? `Scanned code: ${scanned}` : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // Codes linked when the part is saved: new ones (a code from the Scan page starts the list) and removals.
  const [adds, setAdds] = useState<{ code: string; format: string; label: string | null }[]>(() =>
    scanned ? [{ code: scanned, format: scannedFmt || "typed", label: null }] : []);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [addingCode, setAddingCode] = useState(false);
  const [savedCode, setSavedCode] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<number | null>(null);
  // New parts: name, description, IPN number and tags fill in from the category, size and specs,
  // patterned on the other parts in the category. A field stops following once it's typed in.
  const auto = !editCode && !dupCode;
  const [manual, setManual] = useState<Record<AutoField, boolean>>({ name: !!sp.get("name"), description: false, ipn: false, tags: false });
  const [sibs, setSibs] = useState<{ cat: string; parts: SiblingPart[] } | null>(null);
  const catId = d?.category_id ?? "";
  useEffect(() => {
    if (!auto || !ready || !catId) return;
    let live = true;
    sb().from("inv_parts").select("name, description, ipn_suffix, tags, shape, size, specs").eq("category_id", catId).is("archived_at", null)
      .order("updated_at", { ascending: false }).limit(25)
      .then(({ data }) => { if (live) setSibs({ cat: catId, parts: (data ?? []) as SiblingPart[] }); });
    return () => { live = false; };
  }, [auto, ready, catId]);
  const sug = auto && d && catalog
    ? suggestFromSiblings(catalog.categories, d.category_id, d.shape, d.size, d.specs, sibs?.cat === d.category_id ? sibs.parts : [])
    : null;
  // What the form shows and saves: suggestions in the fields nobody has typed in.
  const ef: Draft | null = d && sug ? {
    ...d,
    name: manual.name ? d.name : sug.name,
    description: manual.description ? d.description : sug.description || null,
    ipn_suffix: manual.ipn ? d.ipn_suffix : sug.ipnSuffix || null,
    tagText: manual.tags ? d.tagText : sug.tags.join(", "),
  } : d;

  useEffect(() => {
    if (!ready || !(editCode || dupCode)) return;
    rpc<PartView | null>("inv_part_view", { p_code: editCode ?? dupCode }).then((v) => {
      if (!v) { setErr("Part not found."); return; }
      if (editCode) setBase(v);
      const dr = toDraft(v.part);
      setD(dupCode ? { ...dr, name: `${dr.name} (copy)`, photos: [], locked: false, ipn_suffix: null } : dr);
    }).catch((e) => setErr(errMsg(e)));
  }, [ready, editCode, dupCode]);

  useEffect(() => {
    if (!ready || !lineId) return;
    let live = true;
    sb().from("pur_lines").select("id, part_no, url, unit_price, qty_received, condition, inventory_item_id, request:pur_requests(vendor_id)").eq("id", lineId).maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        const l = data as unknown as { id: string; part_no: string | null; url: string | null; unit_price: number; qty_received: number; condition: string | null;
          inventory_item_id: string | null; request: { vendor_id: string | null } | null } | null;
        if (error || !l) { setErr("Couldn't open the purchased item, so this part won't be linked to it."); return; }
        if (l.inventory_item_id) { setErr("That purchased item is already linked to a part, so this one won't be linked to it."); return; }
        setLine({ id: l.id, qty_received: Number(l.qty_received), condition: l.condition });
        setD((x) => x && { ...x, part_no: x.part_no ?? l.part_no, url: x.url ?? l.url, vendor_id: x.vendor_id ?? l.request?.vendor_id ?? null,
          price: x.price || (Number(l.unit_price) > 0 ? String(l.unit_price) : "") });
      });
    return () => { live = false; };
  }, [ready, lineId]);
  const lineArrived = line && (line.condition ?? "good") === "good" ? line.qty_received : 0;

  // Picking a category the first time sets its usual shape.
  const cats = useMemo(() => treeOrder(catalog?.categories ?? []), [catalog]);
  const cat = catalog?.categories.find((c) => c.id === d?.category_id);
  useEffect(() => {
    if (d?.photos.length) signedUrls(d.photos).then(setThumbs).catch(() => {});
  }, [d?.photos]);

  // IPN: category prefix + typed number, checked against the other parts as you type.
  const prefix = catalog && d?.category_id ? ipnPrefix(catalog.categories, d.category_id) : null;
  const suffix = cleanIpnSuffix(ef?.ipn_suffix ?? "");
  const ipn = prefix && suffix ? `${prefix}-${suffix}` : null;
  const [taken, setTaken] = useState<{ ipn: string; by: { code: string; name: string; archived: boolean } | null } | null>(null);
  const baseId = base?.part.id ?? null;
  useEffect(() => {
    if (!ipn || !IPN_SUFFIX_RE.test(suffix)) return;
    const t = setTimeout(() => {
      rpc<{ code: string; name: string; archived: boolean } | null>("inv_ipn_check", { p_ipn: ipn, p_except: baseId })
        .then((by) => setTaken({ ipn, by })).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [ipn, suffix, baseId]);
  const ipnUser = ipn && taken?.ipn === ipn ? taken.by : null;

  if (!d || !ef) return <InvPage eyebrow="Part" title="Edit part">{err ? <ErrorLine>{err}</ErrorLine> : <Loading />}</InvPage>;

  const editing = !!base;
  const direct = editing ? can("edit_parts") && (!base.part.locked || can("manage_categories")) : can("add_parts");
  const asking = !direct && (can("request_edits") || can("edit_parts"));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => x && { ...x, [k]: v });
  // Typing in a suggested field keeps what's typed; "Use suggestion" hands it back.
  const setAuto = <K extends keyof Draft>(f: AutoField, k: K, v: Draft[K]) => { if (auto) setManual((m) => ({ ...m, [f]: true })); set(k, v); };
  const hint = (f: AutoField, suggested: string, shown: string) => !sug ? null : !manual[f]
    ? (suggested ? <span className={`text-xs ${muted}`}>Filled in from {sug.learned ? "similar parts in this category" : "the category, size and specs"}. Type to change it.</span> : null)
    : suggested && suggested !== shown ? (
      <button type="button" className={`justify-self-start text-left text-xs underline ${muted}`} onClick={() => setManual((m) => ({ ...m, [f]: false }))}>
        Use suggestion: {suggested.length > 60 ? `${suggested.slice(0, 60)}…` : suggested}
      </button>
    ) : null;
  // The category may call its size fields something else (Wheels: Diameter, Bore, Width).
  const sizeFields = sizeFieldsFor(d.shape, cat);
  const preview = sizeLine(d.shape, cleanSize(d.shape, d.size));
  const locs = treeOrder(catalog?.locations ?? []);

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const rec = toRecord(ef);
      if (!rec.name) throw new Error("Give the part a name.");
      if (!rec.category_id) throw new Error("Pick a category.");
      if (rec.ipn_suffix && !IPN_SUFFIX_RE.test(rec.ipn_suffix)) throw new Error("The IPN number can use letters, numbers, dots and dashes (up to 20), like M3X10.");
      if (rec.ipn_suffix && !prefix) throw new Error("This category has no IPN abbreviation yet. A Lead can add one in Inventory > Settings, or leave the IPN number blank.");
      if (ipnUser) throw new Error(`IPN ${ipn} is already used by ${ipnUser.name} (${ipnUser.code}). Pick a different number.`);
      if (direct) {
        if (!editing && n(startQty) && !d.track_pieces && !d.is_virtual && !startLoc && !rec.default_location_id) {
          throw new Error("Pick where to put the starting count (or a default location), or clear the count.");
        }
        const code = await rpc<string>("inv_save_part", { p_id: base?.part.id ?? null, p: rec });
        // The part exists from here on. Anything that fails below must not leave the form ready to create it
        // again: the second try would be refused because the first one already has the IPN.
        const failed: string[] = [];
        let partId = base?.part.id;
        if (!editing && (n(startQty) || adds.length || line)) {
          try {
            const v = await rpc<PartView>("inv_part_view", { p_code: code });
            partId = v.part.id;
            if (n(startQty)) {
              if (v.part.track_pieces) await rpc("inv_add_pieces", { p_part: partId, p_location: startLoc || null, p_count: n(startQty) });
              else await rpc("inv_move", { p_part: partId, p_location: startLoc || rec.default_location_id, p_qty: n(startQty), p_kind: "add", p_reason: "Starting count" });
            }
          } catch (e) { failed.push(partId ? `Starting count: ${errMsg(e)}` : `Starting count, codes and the purchased item: ${errMsg(e)}`); }
        }
        if (partId) {
          if (line) await rpc("inv_link_line", { p_line: line.id, p_part: partId, p_add: true }).catch((e) => failed.push(`Linking the purchased item: ${errMsg(e)}`));
          for (const id of removed) await rpc("inv_remove_code", { p_id: id }).catch((e) => failed.push(errMsg(e)));
          for (const a of adds) {
            await rpc("inv_add_code", { p_part: partId, p_code: a.code, p_format: a.format, p_label: a.label }).catch((e) => failed.push(`${a.code}: ${errMsg(e)}`));
          }
        }
        if (failed.length) {
          // The part is saved; stay here so the problem is seen, with a link to the part.
          setErr(`The part is saved as ${code}, but some things weren't. ${failed.join(" ")} Open the saved part to finish.`);
          setSavedCode(code);
          setBusy(false);
          return;
        }
        // replace, not push: Back from the part goes to where you were before the form.
        // Stay busy until the page changes, so a second click can't create the part twice.
        router.replace(partHref(code));
      } else {
        await rpc("inv_request_edit", { p_part: base?.part.id ?? null, p_changes: rec, p_note: note });
        setSent(true);
        setBusy(false);
      }
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
      // Check the IPN again, so the line under it doesn't still say "free" from before the save.
      if (ipn && IPN_SUFFIX_RE.test(suffix)) {
        rpc<{ code: string; name: string; archived: boolean } | null>("inv_ipn_check", { p_ipn: ipn, p_except: baseId })
          .then((by) => setTaken({ ipn, by })).catch(() => {});
      }
    }
  };

  if (sent) {
    return (
      <InvPage eyebrow="Part" title="Sent for approval">
        <div className={`${card} p-4`}>
          <p>Thanks! A student leader or mentor will review it. You&apos;ll see it on the Requests page.</p>
          <div className="mt-3 flex gap-2">
            {base && <Link href={partHref(base.part.code)} className={btnGhost}>Back to the part</Link>}
            <Link href="/portal/inventory/requests" className={btnCta}>My requests</Link>
          </div>
        </div>
      </InvPage>
    );
  }

  const title = editing ? (direct ? `Edit ${base.part.name}` : `Suggest an edit · ${base.part.name}`) : direct ? "New part" : "Suggest a part";
  return (
    <InvPage eyebrow="Part" title={title} sub={asking ? "Your changes go to an approver before they show up." : undefined}>
      <form className="grid max-w-3xl gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Section title="Identity">
          <L label="Name">
            <input value={ef.name} onChange={(x) => setAuto("name", "name", x.target.value)} required className={inputCls} placeholder="Socket head cap screw" />
            {hint("name", sug?.name ?? "", ef.name)}
          </L>
          <L label="Category">
            <select value={d.category_id} required className={inputCls} onChange={(e) => {
              const c = catalog?.categories.find((x) => x.id === e.target.value);
              setD((x) => x && { ...x, category_id: e.target.value, shape: x.shape === "none" && c ? c.default_shape : x.shape,
                track_pieces: x.shape === "none" && c && PIECE_SHAPES.includes(c.default_shape) && c.default_shape !== "round" ? true : x.track_pieces,
                subteam: x.subteam ?? c?.subteam ?? null });
            }}>
              <option value="">Pick a category</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{"  ".repeat(c.depth)}{c.icon ? `${c.icon} ` : ""}{c.name}</option>)}
            </select>
          </L>
          <div className="grid content-start gap-1 sm:col-span-2">
            <span className={monoLabel}>IPN (internal part number)</span>
            <div className="flex min-w-0 items-stretch">
              <span className="flex shrink-0 items-center rounded-l border border-r-0 border-[color:var(--p-border-strong)] bg-[color:var(--p-hint-bg)] px-3 font-mono text-sm">
                {prefix ? `${prefix}-` : "—"}
              </span>
              <input value={ef.ipn_suffix ?? ""} onChange={(x) => setAuto("ipn", "ipn_suffix", x.target.value.toUpperCase())} maxLength={20}
                placeholder={prefix ? "M3X10" : "Pick a category with a code"} aria-label="IPN number" autoCapitalize="characters" autoComplete="off"
                className={`${inputCls} min-w-0 flex-1 rounded-l-none font-mono`} />
            </div>
            <span className={`text-xs ${ipnUser || (suffix && !IPN_SUFFIX_RE.test(suffix)) || (suffix && !prefix) ? "text-[color:var(--p-error-text)]" : muted}`}>
              {!d.category_id ? "Pick a category first: its code starts the IPN."
                : suffix && !prefix ? "This category has no IPN abbreviation yet (a Lead adds it in Settings)."
                : suffix && !IPN_SUFFIX_RE.test(suffix) ? "Letters, numbers, dots and dashes only (up to 20)."
                : ipnUser ? `${ipn} is already used by ${ipnUser.name} (${ipnUser.code})${ipnUser.archived ? ", archived" : ""}.`
                : ipn ? <>IPN: <b className="font-mono">{ipn}</b>{taken?.ipn === ipn ? " · free" : ""}. The part&apos;s QR code is made from it.</>
                : "Optional. Type a unique number for this part, like M3X10 or 10K."}
            </span>
            {hint("ipn", sug?.ipnSuffix ?? "", ef.ipn_suffix ?? "")}
          </div>
          {scanned && !direct && (
            <p className="rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-2 text-sm sm:col-span-2">
              Scanned code <b className="break-all font-mono">{scanned}</b> is in the note for the approver.
            </p>
          )}
          <L label="Description" wide>
            <textarea value={ef.description ?? ""} onChange={(x) => setAuto("description", "description", x.target.value)} rows={2} className={inputCls} />
            {hint("description", sug?.description ?? "", ef.description ?? "")}
          </L>
          <L label="Tags (comma separated: also searched)" wide>
            <input value={ef.tagText} onChange={(x) => setAuto("tags", "tagText", x.target.value)} className={inputCls} placeholder="shcs, 10-32, drivetrain" />
            {hint("tags", sug?.tags.join(", ") ?? "", ef.tagText)}
          </L>
        </Section>

        <Section title="Codes">
          <div className="grid gap-3 sm:col-span-2">
            <PartQr part={{ code: base?.part.code ?? null, ipn: ipn && !ipnUser ? ipn : base?.part.ipn ?? null, name: ef.name }} />
            <div className="border-t border-[color:var(--p-border)] pt-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className={monoLabel}>Linked barcodes and QR codes</span>
                {direct && <button type="button" className={btnSmall} onClick={() => setAddingCode(true)}>+ Barcode / QR</button>}
              </div>
              {(base?.codes.length ?? 0) - removed.size + adds.length > 0 ? (
                <ul className="mt-1 divide-y divide-[color:var(--p-border)] text-sm">
                  {(base?.codes ?? []).filter((c) => !removed.has(c.id)).map((c) => (
                    <CodeRow key={c.id} code={c.code} format={c.format} label={c.label} sub={c.who}
                      onRemove={direct ? () => setRemoved((r) => new Set(r).add(c.id)) : undefined} />
                  ))}
                  {adds.map((a) => (
                    <CodeRow key={`new:${a.code}`} code={a.code} format={a.format} label={a.label} sub="links when you save"
                      onRemove={() => setAdds((x) => x.filter((y) => y !== a))} />
                  ))}
                </ul>
              ) : (
                <p className={`mt-1 text-sm ${muted}`}>
                  {direct ? "None yet. Scan or type the barcode on the bag or box, so scanning it later opens this part." : "None yet. A student leader or mentor can link codes."}
                </p>
              )}
              {removed.size > 0 && <p className={`mt-1 text-xs ${muted}`}>{removed.size} code{removed.size === 1 ? "" : "s"} will be removed when you save. <button type="button" className="underline" onClick={() => setRemoved(new Set())}>Undo</button></p>}
            </div>
          </div>
        </Section>
        {addingCode && (
          <AddCodeSheet saveLabel="Add" onClose={() => setAddingCode(false)} onSubmit={(code, format, label) => {
            if (adds.some((a) => a.code === code) || base?.codes.some((c) => c.code === code && !removed.has(c.id))) throw new Error("That code is already on the list.");
            setAdds((x) => [...x, { code, format, label }]);
            setAddingCode(false);
          }} />
        )}

        <Section title="Size and specs">
          <L label="Shape" wide>
            <select value={d.shape} onChange={(e) => set("shape", e.target.value as Shape)} className={inputCls}>
              {SHAPES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </L>
          {sizeFields.map((f) => (
            <L key={f.key} label={`${f.label}${f.unit ? ` (${f.unit})` : ""}`}>
              <input value={d.size[f.key] ?? ""} onChange={(e) => set("size", { ...d.size, [f.key]: e.target.value })} className={inputCls}
                inputMode={f.text ? "text" : "decimal"} placeholder={f.text ? f.choices[0] ?? "" : "1/2 or 0.5"} list={f.choices.length ? `size-${f.key}` : undefined} />
              {f.choices.length > 0 && <datalist id={`size-${f.key}`}>{f.choices.map((c) => <option key={c} value={c} />)}</datalist>}
            </L>
          ))}
          {preview && <p className={`sm:col-span-2 text-sm ${muted}`}>Shows as: <b>{preview}</b></p>}
          {/* Spec fields that are a size's table column are entered once, above. */}
          {(cat?.fields ?? []).filter((f) => !sizeKeys(d.shape).has(f.key)).map((f) => (
            <L key={f.key} label={`${f.label}${f.unit ? ` (${f.unit})` : ""}`}>
              {f.type === "choice" ? (
                <select value={d.specs[f.key] ?? ""} onChange={(e) => set("specs", { ...d.specs, [f.key]: e.target.value })} className={inputCls}>
                  <option value="">–</option>{(f.choices ?? []).map((c) => <option key={c}>{c}</option>)}
                </select>
              ) : f.type === "bool" ? (
                <select value={d.specs[f.key] ?? ""} onChange={(e) => set("specs", { ...d.specs, [f.key]: e.target.value })} className={inputCls}>
                  <option value="">–</option><option value="true">Yes</option><option value="false">No</option>
                </select>
              ) : (
                <input value={d.specs[f.key] ?? ""} onChange={(e) => set("specs", { ...d.specs, [f.key]: e.target.value })} className={inputCls}
                  inputMode={f.type === "number" ? "decimal" : "text"} />
              )}
            </L>
          ))}
        </Section>

        <Section title="Stock">
          <L label="Unit"><input value={d.unit} onChange={(e) => set("unit", e.target.value)} className={inputCls} placeholder="each, ft, box" /></L>
          <L label="Minimum (low-stock alert)"><input value={d.min_qty} onChange={(e) => set("min_qty", e.target.value)} inputMode="decimal" className={inputCls} /></L>
          <L label="Default location" wide>
            <select value={d.default_location_id ?? ""} onChange={(e) => set("default_location_id", e.target.value || null)} className={inputCls}>
              <option value="">None</option>
              {locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code} · {l.name}</option>)}
            </select>
          </L>
          {PIECE_SHAPES.includes(d.shape) && (
            <>
              <Check label="Track as measured pieces (sheets, extrusions)" v={d.track_pieces} on={(v) => set("track_pieces", v)} />
              {d.track_pieces && <Check label="Keep one full piece uncut (warn when the last one is cut)" v={d.keep_uncut} on={(v) => set("keep_uncut", v)} />}
            </>
          )}
          {lineArrived > 0 && direct && (
            <p className={`text-sm sm:col-span-2 ${muted}`}>{lineArrived} already arrived. Saving adds {lineArrived} × pack size to the stock.</p>
          )}
          {!editing && direct && !d.is_virtual && !(lineArrived > 0) && (
            <>
              <L label={d.track_pieces ? "Full pieces on hand now" : "Count on hand now"}><input value={startQty} onChange={(e) => setStartQty(e.target.value)} inputMode="decimal" className={inputCls} /></L>
              <L label="Put them in">
                <select value={startLoc} onChange={(e) => setStartLoc(e.target.value)} className={inputCls}>
                  <option value="">Default location</option>
                  {locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code} · {l.name}</option>)}
                </select>
              </L>
            </>
          )}
        </Section>

        <Section title="Sourcing">
          <L label="Vendor">
            <select value={d.vendor_id ?? ""} onChange={(e) => set("vendor_id", e.target.value || null)} className={inputCls}>
              <option value="">–</option>{(catalog?.vendors ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </L>
          <L label="Second vendor">
            <select value={d.vendor2_id ?? ""} onChange={(e) => set("vendor2_id", e.target.value || null)} className={inputCls}>
              <option value="">–</option>{(catalog?.vendors ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </L>
          <L label="Vendor part number"><input value={d.part_no ?? ""} onChange={(e) => set("part_no", e.target.value)} className={inputCls} /></L>
          <L label="Supplier link"><input type="url" value={d.url ?? ""} onChange={(e) => set("url", e.target.value)} className={inputCls} placeholder="https://" /></L>
          <L label="Price each ($)"><input value={d.price} onChange={(e) => set("price", e.target.value)} inputMode="decimal" className={inputCls} /></L>
          <L label="Pack size (units per order)"><input value={d.pack_qty} onChange={(e) => set("pack_qty", e.target.value)} inputMode="numeric" className={inputCls} /></L>
          <div className="grid gap-2 sm:col-span-2">
            <span className={monoLabel}>Other links (CAD, datasheet)</span>
            {d.links.map((l, i) => (
              <div key={i} className="flex gap-2">
                <input value={l.label} onChange={(e) => set("links", d.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="Label" className={`${inputCls} w-32`} />
                <input value={l.url} onChange={(e) => set("links", d.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} placeholder="https://" className={inputCls} />
                <button type="button" className={btnSmall} onClick={() => set("links", d.links.filter((_, j) => j !== i))} aria-label="Remove link">×</button>
              </div>
            ))}
            <button type="button" className={`${btnSmall} justify-self-start`} onClick={() => set("links", [...d.links, { label: "", url: "" }])}>+ Link</button>
          </div>
        </Section>

        <Section title="Flags">
          <Check label="Component (can be used in builds)" v={d.is_component} on={(v) => set("is_component", v)} />
          <Check label="Assembly (has a parts list)" v={d.is_assembly} on={(v) => set("is_assembly", v)} />
          <Check label="Virtual (no physical stock, e.g. a service)" v={d.is_virtual} on={(v) => set("is_virtual", v)} />
          <Check label="Purchasable" v={d.purchasable} on={(v) => set("purchasable", v)} />
          <Check label="Made by the team" v={d.made_in_house} on={(v) => set("made_in_house", v)} />
          <Check label="Consumable (zip ties, tape)" v={d.consumable} on={(v) => set("consumable", v)} />
          {can("manage_categories") && <Check label="Locked (only Leads can edit)" v={d.locked} on={(v) => set("locked", v)} />}
          <L label="Subteam">
            <select value={d.subteam ?? ""} onChange={(e) => set("subteam", e.target.value || null)} className={inputCls}>
              <option value="">–</option>{(catalog?.subteams ?? []).map((s) => <option key={s}>{s}</option>)}
            </select>
          </L>
          <L label="Notes" wide><textarea value={d.notes ?? ""} onChange={(e) => set("notes", e.target.value)} rows={2} className={inputCls} /></L>
        </Section>

        <Section title="Photos">
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            {d.photos.map((p) => (
              <span key={p} className="relative">
                {thumbs[p] ? (
                  <button type="button" onClick={() => setViewing(d.photos.indexOf(p))} aria-label="Open photo" className="block cursor-zoom-in">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={thumbs[p]} alt="" className="size-20 rounded border border-[color:var(--p-border)] object-cover" />
                  </button>
                ) : <span className="block size-20 rounded bg-[color:var(--p-hint-bg)]" />}
                <button type="button" onClick={() => set("photos", d.photos.filter((x) => x !== p))} aria-label="Remove photo"
                  className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-black/70 text-white">×</button>
              </span>
            ))}
            {d.photos.length < 6 && (
              <label className={`${btnGhost} grid size-20 cursor-pointer place-items-center text-center text-xs`}>
                + Photo
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try { const path = await uploadPhoto(base?.part.id ?? null, f); set("photos", [...d.photos, path]); } catch (x) { setErr(errMsg(x)); }
                }} />
              </label>
            )}
          </div>
        </Section>
        {viewing != null && d.photos.length > 0 && <PhotoViewer paths={d.photos} start={viewing} onClose={() => setViewing(null)} />}

        {asking && <L label="Note for the approver" wide><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputCls} /></L>}
        <ErrorLine>{err}</ErrorLine>
        {savedCode && <Link href={partHref(savedCode)} className={`${btnGhost} justify-self-start`}>Open the saved part</Link>}
        {!direct && !asking ? <p className={muted}>You can&apos;t change parts.</p> : (
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !!savedCode} className={btnCta}>{busy ? "Saving…" : direct ? (editing ? "Save changes" : "Create part") : "Send for approval"}</button>
            <button type="button" className={btnGhost} onClick={() => router.back()}>Cancel</button>
          </div>
        )}
      </form>
    </InvPage>
  );
}

type AutoField = "name" | "description" | "ipn" | "tags";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className={`${card} grid gap-3 p-4 sm:grid-cols-2`}>
      <legend className="sr-only">{title}</legend>
      <h2 className="font-display text-lg font-bold sm:col-span-2">{title}</h2>
      {children}
    </fieldset>
  );
}
const L = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => (
  <label className={`grid content-start gap-1 ${wide ? "sm:col-span-2" : ""}`}><span className={monoLabel}>{label}</span>{children}</label>
);
const Check = ({ label, v, on }: { label: string; v: boolean; on: (v: boolean) => void }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} /> {label}</label>
);
