"use client";
import { useState } from "react";
import { uploadAppFile } from "@/lib/app-files-client";
import ActionForm from "../../_components/ActionForm";
import { Field, btnGhost, btnSmall, inputCls, muted } from "../../_components/ui";
import { saveFunder, setFunderLogo } from "../actions";
import { FUNDER_KINDS, RELATIONSHIPS, safeFileName, type FunderRow } from "@/lib/funding";
import { shownTier, sponsorTiers } from "@/lib/sponsor-tiers";

export default function FunderForm({ funder, canEdit, canManage, canPrivate, privateNotes, members, showAdmiral }: {
  funder: FunderRow; canEdit: boolean; canManage: boolean; canPrivate: boolean; privateNotes: string | null;
  members: { id: string; name: string }[]; showAdmiral: boolean;
}) {
  return (
    <ActionForm action={(p, fd) => saveFunder(funder.id, p, fd)} disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Organization name"><input name="name" className={inputCls} defaultValue={funder.name} required /></Field>
      <Field label="Funder type">
        <select name="kind" className={inputCls} defaultValue={funder.kind}>
          {FUNDER_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
      </Field>
      <Field label="Website"><input name="website" className={inputCls} defaultValue={funder.website ?? ""} placeholder="https://…" /></Field>
      <Field label="Relationship owner" hint="The person who keeps in touch year to year.">
        <select name="owner_id" className={inputCls} defaultValue={funder.owner_id ?? ""} disabled={!canManage}>
          <option value="">Nobody yet</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
      <Field label="What they care about" hint="Their giving focus, in plain words. Next year's writers read this first." wide>
        <textarea name="focus" rows={3} className={inputCls} defaultValue={funder.focus ?? ""} />
      </Field>
      <Field label="How we're connected" hint="Who introduced us, any family link."><input name="connection" className={inputCls} defaultValue={funder.connection ?? ""} /></Field>
      <Field label="Restrictions" hint="Geography, what they won't fund."><input name="restrictions" className={inputCls} defaultValue={funder.restrictions ?? ""} /></Field>
      <Field label="How's the relationship?">
        <select name="relationship" className={inputCls} defaultValue={funder.relationship ?? ""}>
          <option value="">–</option>
          {RELATIONSHIPS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
      </Field>
      <div className="flex flex-col gap-2">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="matching_program" defaultChecked={funder.matching_program} /> Matches employee donations or volunteer hours</label>
        <input name="matching_notes" className={inputCls} defaultValue={funder.matching_notes ?? ""} placeholder="How the match works" aria-label="Matching notes" />
      </div>
      {canManage && (
        <fieldset className="grid gap-3 rounded-lg border border-[color:var(--p-border)] p-3 sm:col-span-2 sm:grid-cols-3">
          <legend className="px-1 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Website listing</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="show_on_site" defaultChecked={funder.show_on_site} /> Show on the public Sponsors page</label>
          <Field label="Tier">
            <select name="site_tier" className={inputCls} defaultValue={funder.site_tier ?? ""}>
              <option value="">Auto from this season&apos;s award</option>
              {/* A funder picked as Admiral keeps that pick while the level is hidden, so it comes back with it. */}
              {sponsorTiers(showAdmiral || funder.site_tier === "admiral").map((t) => (
                <option key={t.id} value={t.id}>{shownTier(t.id, showAdmiral) === t.id ? t.name : `${t.name} (hidden, listed as Flagship)`}</option>
              ))}
            </select>
          </Field>
          <Field label="Display name"><input name="site_name" className={inputCls} defaultValue={funder.site_name ?? ""} placeholder={funder.name} /></Field>
          <p className={`text-xs ${muted} sm:col-span-3`}>For now this marks who belongs on the website. The public page still reads lib/sponsors.ts until it&apos;s switched over.</p>
        </fieldset>
      )}
      {canPrivate && (
        <Field label="Private notes" lock="confidential" hint="Only people with Confidential access see this." wide>
          <textarea name="private_notes" rows={3} className={inputCls} defaultValue={privateNotes ?? ""} />
        </Field>
      )}
    </ActionForm>
  );
}

export function LogoUploader({ funderId, hasLogo }: { funderId: string; hasLogo: boolean }) {
  const [msg, setMsg] = useState("");
  const upload = async (f: File) => {
    if (f.size > 5 * 1024 * 1024) { setMsg("Logos must be under 5 MB."); return; }
    setMsg("Uploading…");
    const path = `funders/${funderId}/${crypto.randomUUID()}-${safeFileName(f.name)}`;
    const { error } = await uploadAppFile("funding", path, f);
    if (error) { setMsg(error); return; }
    const r = await setFunderLogo(funderId, path);
    setMsg(r.error ?? "Logo saved");
  };
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className={`${btnGhost} cursor-pointer`}>
        {hasLogo ? "Replace logo" : "Upload logo"}
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
      </label>
      {hasLogo && <button type="button" className={btnSmall} onClick={async () => { const r = await setFunderLogo(funderId, null); setMsg(r.error ?? "Logo removed"); }}>Remove</button>}
      {msg && <span className={`text-xs ${muted}`} role="status">{msg}</span>}
    </span>
  );
}
