import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { activeMembers, loadFunder, loadList, requireFunding, peopleNames } from "@/lib/funding-server";
import { DECISIONS, FUNDER_KIND_LABEL, KIND_LABEL, money, seasonLabel, todayCT } from "@/lib/funding";
import { addContact, archiveFunder, deleteContact } from "../actions";
import { getShowAdmiral } from "@/lib/sponsor-levels-public";
import FunderForm, { LogoUploader } from "./FunderForm";
import { Empty, FunderLogo, StatusPill, btnCta, btnSmall, faint, inputBase, linkCls, muted, panel, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Funder · Grants & Sponsors" };

export default async function FunderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireFunding(`/portal/sponsors/funders/${id}`);
  const loaded = await loadFunder(id);
  if (!loaded) notFound();
  const { funder, contacts, privateNotes, logoUrl } = loaded;
  const sb = await createClient();
  const all = await loadList(ctx, { season: "all", includeArchived: true });
  const items = all.filter((i) => i.funder.id === id).sort((a, b) => b.season.localeCompare(a.season) || a.title.localeCompare(b.title));
  const [{ data: retros }, members, names] = await Promise.all([
    items.length ? sb.from("funding_retros").select("item_id, tips_next_year, worth_it").in("item_id", items.map((i) => i.id)) : Promise.resolve({ data: [] }),
    activeMembers(sb),
    peopleNames(sb, [funder.owner_id]),
  ]);
  const retroBy = new Map((retros ?? []).map((r) => [r.item_id as string, r]));
  const canManage = ctx.can("manage_funders");
  const canEdit = canManage || (funder.owner_id === ctx.me.id && ctx.can("view"));
  const amounts = ctx.can("view_amounts");
  const asked = items.reduce((s, i) => s + (i.asked ?? 0), 0);
  const got = items.reduce((s, i) => s + (i.awarded ?? 0), 0);
  const decided = items.filter((i) => i.decision || i.grp === "won");
  const won = decided.filter((i) => i.decision === "awarded" || i.decision === "partial" || i.grp === "won");
  const today = todayCT();

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <Link href="/portal/sponsors/funders" className="mb-5 inline-block font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)]">← Funders</Link>
      <div className="flex flex-wrap items-start gap-4">
        <FunderLogo name={funder.name} url={logoUrl} size={64} />
        <div className="min-w-0 flex-1">
          <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
            {FUNDER_KIND_LABEL[funder.kind]}{funder.relationship ? ` · relationship: ${funder.relationship}` : ""}{funder.archived_at ? " · archived" : ""}
          </span>
          <h1 className="mt-1 font-display text-[color:var(--p-text)] text-4xl font-extrabold">{funder.name}</h1>
          <p className={`mt-1 text-sm ${muted}`}>
            {funder.website && <a href={funder.website} target="_blank" rel="noopener" className={linkCls}>{funder.website.replace(/^https?:\/\//, "")}</a>}
            {funder.owner_id && <> · Relationship owner: {names[funder.owner_id]}</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && <LogoUploader funderId={funder.id} hasLogo={!!funder.logo_path} />}
          {(ctx.can("create") || ctx.can("suggest")) && <Link href={`/portal/sponsors/items/new?funder=${funder.id}`} className={btnCta}>+ New ask</Link>}
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {amounts && <Stat k="Asked (all time)" v={money(asked)} />}
        {amounts && <Stat k="Received (all time)" v={money(got)} />}
        <Stat k="Win rate" v={decided.length ? `${won.length} of ${decided.length}` : "–"} />
        {!amounts && <Stat k="Seasons" v={String(new Set(items.map((i) => i.season)).size)} />}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className={panel}>
          <h2 className={sectionTitle}>Every ask</h2>
          {items.length === 0 ? <div className="mt-3"><Empty>No records yet.</Empty></div> : (
            <ol className="mt-3 flex flex-col gap-4 border-l-2 border-[color:var(--p-border-strong)] pl-4">
              {items.map((i) => {
                const r = retroBy.get(i.id);
                return (
                  <li key={i.id} className="relative text-sm">
                    <span className="absolute -left-[23px] top-1 size-3 rounded-full border-2" style={{ borderColor: i.statusColor, background: i.grp === "won" ? i.statusColor : "var(--p-surface)" }} />
                    <Link href={`/portal/sponsors/items/${i.id}`} className="font-semibold hover:underline">{seasonLabel(i.season)} · {i.title}</Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <StatusPill label={i.decision ? DECISIONS.find((d) => d.key === i.decision)?.label ?? i.statusLabel : i.statusLabel} color={i.statusColor} />
                      <span className={`text-xs ${muted}`}>{KIND_LABEL[i.kind]}</span>
                      {amounts && i.asked != null && <span className="font-mono text-xs">asked {money(i.asked)}</span>}
                      {amounts && i.awarded != null && <span className="font-mono text-xs">got {money(i.awarded)}</span>}
                      {r?.worth_it && <span className={`font-mono text-xs ${faint}`}>worth it {r.worth_it}/5</span>}
                      {i.next && i.grp !== "closed" && <span className={`font-mono text-xs ${faint}`}>next {i.next.date >= today ? "due" : "was due"} {i.next.date}</span>}
                    </div>
                    {r?.tips_next_year && <p className={`mt-1 italic ${muted}`}>&ldquo;{r.tips_next_year as string}&rdquo;</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className={panel}>
          <h2 className={sectionTitle}>Contacts</h2>
          {!ctx.can("view_contacts") ? (
            <p className={`mt-2 text-sm ${muted}`}>Contact details need the Contacts permission.</p>
          ) : (
            <>
              {contacts.length === 0 && <p className={`mt-2 text-sm ${muted}`}>No contacts yet.</p>}
              <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
                {contacts.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-start gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <b>{c.name}</b>{c.is_primary && <span className={`ml-1 text-xs ${faint}`}>· primary</span>}
                      {c.title && <span className={`block text-xs ${muted}`}>{c.title}</span>}
                      <span className="block select-all font-mono text-xs">{[c.email, c.phone].filter(Boolean).join(" · ")}</span>
                      {c.preferred && <span className={`block text-xs ${faint}`}>Prefers {c.preferred.replace("_", " ")}</span>}
                      {c.notes && <span className={`block text-xs ${muted}`}>{c.notes}</span>}
                    </span>
                    {canEdit && <form action={deleteContact.bind(null, funder.id, c.id)}><button className={`text-xs ${faint} hover:text-[color:var(--p-accent)]`} aria-label={`Remove ${c.name}`}>×</button></form>}
                  </li>
                ))}
              </ul>
              {canEdit && (
                <details className="mt-2 text-sm">
                  <summary className={`cursor-pointer ${linkCls}`}>+ Add contact</summary>
                  <form action={addContact.bind(null, funder.id)} className="mt-2 grid gap-2 sm:grid-cols-2">
                    <input name="name" className={inputBase} placeholder="Name" aria-label="Name" required />
                    <input name="title" className={inputBase} placeholder="Title" aria-label="Title" />
                    <input name="email" type="email" className={inputBase} placeholder="Email" aria-label="Email" />
                    <input name="phone" className={inputBase} placeholder="Phone" aria-label="Phone" />
                    <select name="preferred" className={inputBase} aria-label="Prefers" defaultValue="">
                      <option value="">Prefers…</option><option value="email">Email</option><option value="phone">Phone</option><option value="text">Text</option><option value="in_person">In person</option>
                    </select>
                    <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="is_primary" /> Primary contact</label>
                    <input name="notes" className={`${inputBase} sm:col-span-2`} placeholder="Notes" aria-label="Notes" />
                    <button className={`${btnSmall} justify-self-start`}>Add contact</button>
                  </form>
                </details>
              )}
            </>
          )}
        </section>
      </div>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Profile</h2>
        {!canEdit && <p className={`mt-1 text-sm ${muted}`}>Editing needs the Funders permission or being the relationship owner.</p>}
        <div className="mt-3">
          <FunderForm showAdmiral={await getShowAdmiral()} funder={funder} canEdit={canEdit} canManage={canManage} canPrivate={ctx.can("view_confidential") && canManage}
            privateNotes={privateNotes} members={members} />
        </div>
        {canManage && (
          <form action={archiveFunder.bind(null, funder.id, !funder.archived_at)} className="mt-4 border-t border-[color:var(--p-border)] pt-3">
            <button className={btnSmall}>{funder.archived_at ? "Restore funder" : "Archive funder"}</button>
          </form>
        )}
      </section>
    </main>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className={`${panel} p-3`}>
      <span className="font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-text-muted)]">{k}</span>
      <span className="block font-display text-2xl font-extrabold tabular-nums">{v}</span>
    </div>
  );
}
