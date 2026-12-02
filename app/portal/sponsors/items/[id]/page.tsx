import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { activeMembers, loadItem, requireFunding, seasonsInUse } from "@/lib/funding-server";
import {
  ASSIGNEE_ROLES, ASSIGNEE_ROLE_LABEL, DATE_TYPES, DATE_TYPE_LABEL, DECISIONS, DOC_TAG_LABEL, FUNDER_KIND_LABEL, KIND_LABEL,
  METHOD_LABEL, OBLIGATION_LABEL, OBLIGATION_TYPES, ROUND_LABEL, dateTime, money, nextSeason, progressOf, seasonChoices, seasonLabel, shortDate,
  timeLabel, todayCT,
} from "@/lib/funding";
import {
  addAssignee, addComment, addDate, addObligation, addSubmissionNote, addTask, applyTemplate, deleteComment, deleteDate,
  deleteObligation, deleteTask, setProgressOverride, toggleDate, updateTask,
} from "../../actions";
import {
  AboutForm, ApproveButtons, ArchiveButton, DecisionForm, DocTag, LinkForm, NewQuestion, ObligationCheck, RemoveDoc,
  RemovePerson, ResponseEditor, RetroForm, RollOverButton, StepBar, SubmissionForm, TaskCheck, Uploader,
} from "./client";
import {
  Due, Empty, FunderLogo, KindChip, Person, ProgressBar, StatusPill, btnSmall, faint, inputBase, inputCls, linkCls, muted, panel, sectionTitle,
} from "../../_components/ui";

export const metadata: Metadata = { title: "Opportunity · Grants & Sponsors" };

const TABS = [
  { key: "work", label: "Work" },
  { key: "files", label: "Files" },
  { key: "subs", label: "Submissions" },
  { key: "about", label: "About" },
  { key: "after", label: "After award" },
  { key: "retro", label: "Handoff notes" },
  { key: "activity", label: "Activity" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const ctx = await requireFunding(`/portal/sponsors/items/${id}`);
  const loaded = await loadItem(ctx, id);
  if (!loaded) notFound();
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : "work";
  const { item, funder, money: m, names, canEdit } = loaded;
  const today = todayCT();
  const status = ctx.statusMap.get(item.status);
  const step = status?.step ?? 1;
  const progress = progressOf(loaded.tasks, item.progress_override);
  const amounts = ctx.can("view_amounts");
  const canAssign = ctx.can("assign") || loaded.isOwner;
  const sb = await createClient();
  const [members, fundersList, seasons] = await Promise.all([
    canAssign || canEdit ? activeMembers(sb) : Promise.resolve([]),
    tab === "about" ? sb.from("funders").select("id, name").order("name") : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    tab === "about" ? seasonsInUse(ctx) : Promise.resolve([] as string[]),
  ]);
  const nameOf = (uid: string | null | undefined) => (uid ? names[uid] ?? "Member" : "–");
  const appDue = loaded.dates.find((d) => d.type === "app_due" && !d.done_at) ?? loaded.dates.find((d) => !d.done_at && d.type !== "opens");
  const currentDocs = loaded.documents.filter((d) => !d.submission_id && !loaded.documents.some((x) => x.replaces_id === d.id));
  const decided = !!item.decision || step >= 6;

  return (
    <main className="mx-auto max-w-[1300px] px-6 py-10">
      <Link href="/portal/sponsors/items" className="mb-5 inline-block font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)]">← Opportunities</Link>

      {/* header */}
      <div className="flex flex-wrap items-start gap-4">
        <FunderLogo name={funder.name} url={loaded.logoUrl} size={56} />
        <div className="min-w-0 flex-1">
          <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
            {KIND_LABEL[item.kind]} · {seasonLabel(item.season)} ·{" "}
            <Link href={`/portal/sponsors/funders/${funder.id}`} className="hover:underline">{funder.name}</Link>
          </span>
          <h1 className="mt-1 font-display text-[color:var(--p-text)] text-3xl font-extrabold sm:text-4xl">{item.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <StatusPill label={status?.label ?? item.status} color={status?.color ?? "#64748b"} />
            {appDue && <Due date={appDue.on_date} today={today} approx={appDue.approx} prefix={`${appDue.label || DATE_TYPE_LABEL[appDue.type]}:`} />}
            {item.recurring && <span className="font-mono text-xs text-[color:var(--p-accent)]">↻ recurring</span>}
            {item.confidential && <span className="rounded bg-[color:var(--p-hint-bg)] px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.1em]">Confidential</span>}
            {item.archived_at && <span className="rounded bg-[color:var(--p-error-bg)] px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.1em]">Archived</span>}
            {loaded.previous && (
              <Link href={`/portal/sponsors/items/${loaded.previous.id}`} className={`text-xs ${linkCls}`}>
                Last time: {seasonLabel(loaded.previous.season)} ({DECISIONS.find((d) => d.key === loaded.previous!.decision)?.label ?? ctx.statusMap.get(loaded.previous.status)?.label})
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && <Link href="?tab=subs#record" className={btnSmall}>Record submission</Link>}
          {ctx.can("delete") && <ArchiveButton itemId={item.id} archived={!!item.archived_at} />}
        </div>
      </div>

      {item.status === "suggested" && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm">
          <span>Suggested by {nameOf(item.created_by)}. A Lead needs to approve it before work starts.</span>
          {ctx.can("approve") && <ApproveButtons itemId={item.id} />}
        </div>
      )}

      <div className="mt-5">
        <StepBar itemId={item.id} step={step} statusKey={item.status} canEdit={canEdit && item.status !== "suggested"} canDecide={ctx.can("record_decision")}
          statusOptions={ctx.statuses.filter((s) => s.key !== "suggested" || item.status === "suggested").map((s) => ({ key: s.key, label: s.label }))} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <nav className="flex gap-1 overflow-x-auto border-b border-[color:var(--p-border-strong)]" aria-label="Sections">
            {TABS.map((t) => (
              <Link key={t.key} href={`?tab=${t.key}`} scroll={false} aria-current={t.key === tab ? "page" : undefined}
                className={`whitespace-nowrap border-b-[3px] px-3 py-2 text-sm font-semibold ${t.key === tab ? "border-[color:var(--p-cta-bg)] text-[color:var(--p-accent)]" : `border-transparent ${muted} hover:text-[color:var(--p-accent)]`}`}>
                {t.label}
                {t.key === "subs" && loaded.submissions.length > 0 && <span className={`ml-1 font-mono text-xs ${faint}`}>{loaded.submissions.length}</span>}
                {t.key === "files" && currentDocs.length > 0 && <span className={`ml-1 font-mono text-xs ${faint}`}>{currentDocs.length}</span>}
              </Link>
            ))}
          </nav>

          <div className="flex flex-col gap-5 pt-5">
            {tab === "work" && (
              <>
                {loaded.previous?.tips && (
                  <div className="rounded-lg border-l-[3px] border-[#c9a24b] bg-[color:var(--p-hint-bg)] px-4 py-3 text-sm">
                    <span className="block font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">Tips from last year&apos;s team ({seasonLabel(loaded.previous.season)} retro)</span>
                    <p className="mt-1 whitespace-pre-wrap">{loaded.previous.tips}</p>
                  </div>
                )}
                <section className={panel}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className={sectionTitle}>Checklist · {progress.done} of {progress.total} done</h2>
                    {canEdit && loaded.tasks.length === 0 && <form action={applyTemplate.bind(null, item.id)}><button className={btnSmall}>Add the {KIND_LABEL[item.kind].toLowerCase()} checklist</button></form>}
                  </div>
                  <ul className="mt-3 flex flex-col divide-y divide-[color:var(--p-border)] text-sm">
                    {loaded.tasks.map((t) => (
                      <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                        <TaskCheck itemId={item.id} taskId={t.id} done={!!t.done_at} label={t.label} canTick={canEdit || t.assignee_id === ctx.me.id} />
                        {canEdit ? (
                          <form action={updateTaskBound(item.id, t.id)} className="flex items-center gap-1.5">
                            <input type="hidden" name="label" value={t.label} />
                            <select name="assignee_id" defaultValue={t.assignee_id ?? ""} className={`${inputBase} max-w-[140px] py-0.5 text-xs`} aria-label="Who">
                              <option value="">Anyone</option>
                              {members.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                            <input type="date" name="due_on" defaultValue={t.due_on ?? ""} className={`${inputBase} py-0.5 text-xs`} aria-label="Due" />
                            <button className={btnSmall}>Set</button>
                            <button formAction={deleteTask.bind(null, item.id, t.id)} className={`text-xs ${faint} hover:text-[color:var(--p-accent)]`} aria-label="Delete step">×</button>
                          </form>
                        ) : (
                          <span className={`text-xs ${muted}`}>{t.assignee_id ? nameOf(t.assignee_id) : ""}{t.due_on ? ` · ${shortDate(t.due_on)}` : ""}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {canEdit && (
                    <form action={addTask.bind(null, item.id)} className="mt-3 flex flex-wrap gap-2">
                      <input name="label" className={`${inputBase} min-w-[200px] flex-1`} placeholder="Add a step" aria-label="New step" required />
                      <select name="assignee_id" className={inputBase} aria-label="Who" defaultValue="">
                        <option value="">Anyone</option>
                        {members.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <input type="date" name="due_on" className={inputBase} aria-label="Due" />
                      <button className={btnSmall}>Add</button>
                    </form>
                  )}
                </section>

                <section className="flex flex-col gap-3">
                  <h2 className={sectionTitle}>Questions &amp; answers</h2>
                  <p className={`text-sm ${muted}`}>
                    Copy each question from the application and keep the answer here, even when it was typed straight into a website. Next year&apos;s team starts from these.
                  </p>
                  {loaded.responses.length === 0 && !canEdit && <Empty>No questions recorded yet.</Empty>}
                  {loaded.responses.map((r, k) => (
                    <div key={r.id} className={`${panel} bg-[color:var(--p-surface)]`}>
                      <div className={`mb-2 flex flex-wrap items-center gap-2 text-xs ${muted}`}>
                        <span className="font-mono">Q{k + 1}</span>
                        <span className="rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 font-mono uppercase tracking-[0.1em]">{r.stage}</span>
                        {r.source_id && <span>Reused from an earlier answer</span>}
                        {r.updated_by && <span>Last edit {nameOf(r.updated_by)}, {dateTime(r.updated_at)}</span>}
                      </div>
                      <ResponseEditor itemId={item.id} r={r} canEdit={canEdit} />
                    </div>
                  ))}
                  {canEdit && <NewQuestion itemId={item.id} pastSeason={item.season < ctx.currentSeason} />}
                </section>
              </>
            )}

            {tab === "files" && (
              <>
                {canEdit && <Uploader itemId={item.id} />}
                <section className={panel}>
                  <h2 className={sectionTitle}>Files</h2>
                  {currentDocs.length === 0 ? <p className={`mt-2 text-sm ${muted}`}>No files yet.</p> : (
                    <ul className="mt-2 divide-y divide-[color:var(--p-border)]">
                      {currentDocs.map((d) => {
                        const versions = chain(loaded.documents, d.id);
                        return (
                          <li key={d.id} className="flex flex-col gap-2 py-3 text-sm">
                            <div className="flex flex-wrap items-center gap-3">
                              <span className="w-12 shrink-0 rounded border border-[color:var(--p-border-strong)] py-1 text-center font-mono text-[0.6rem] text-[color:var(--p-accent)]">{ext(d)}</span>
                              <span className="flex min-w-0 flex-1 flex-col">
                                <FileLink url={d.link_url ?? (d.storage_path ? loaded.docUrls[d.storage_path] : undefined)} title={d.title} />
                                <span className={`text-xs ${muted}`}>
                                  {d.version > 1 ? `v${d.version} · ` : ""}{nameOf(d.uploaded_by)} · {shortDate(d.uploaded_at, true)}{d.size_bytes ? ` · ${size(d.size_bytes)}` : ""}
                                </span>
                              </span>
                              <DocTag itemId={item.id} docId={d.id} tag={d.tag} canEdit={canEdit} />
                              {ctx.can("delete") && <RemoveDoc itemId={item.id} docId={d.id} />}
                            </div>
                            {versions.length > 0 && (
                              <details className="ml-14 text-xs">
                                <summary className={`cursor-pointer ${muted}`}>{versions.length} earlier version{versions.length === 1 ? "" : "s"}</summary>
                                <ul className="mt-1 flex flex-col gap-1">
                                  {versions.map((v) => (
                                    <li key={v.id}><FileLink url={v.storage_path ? loaded.docUrls[v.storage_path] : v.link_url ?? undefined} title={`v${v.version} · ${shortDate(v.uploaded_at, true)} · ${nameOf(v.uploaded_by)}`} /></li>
                                  ))}
                                </ul>
                              </details>
                            )}
                            {canEdit && d.storage_path && (
                              <details className="ml-14 text-xs">
                                <summary className={`cursor-pointer ${muted}`}>Upload a new version</summary>
                                <div className="mt-2"><Uploader itemId={item.id} replaces={{ id: d.id, title: d.title, tag: d.tag }} /></div>
                              </details>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
                {canEdit && (
                  <section className={panel}>
                    <h2 className={sectionTitle}>Add a link instead</h2>
                    <p className={`mt-1 text-sm ${muted}`}>For photo albums, videos or anything too big to upload.</p>
                    <div className="mt-3"><LinkForm itemId={item.id} /></div>
                  </section>
                )}
              </>
            )}

            {tab === "subs" && (
              <>
                <p className={`text-sm ${muted}`}>Every time something goes to the funder, record it here: letter of intent, application, revisions, final report. A saved submission can&apos;t be edited, only added to with notes.</p>
                {loaded.submissions.length === 0 && <Empty>Nothing submitted yet.</Empty>}
                <ol className="flex flex-col gap-3">
                  {loaded.submissions.map((s, k) => {
                    const files = loaded.documents.filter((d) => d.submission_id === s.id);
                    return (
                      <li key={s.id} className={panel}>
                        <div className="flex flex-wrap items-baseline gap-2">
                          <h3 className="font-display text-[color:var(--p-text)] text-lg font-bold">{ROUND_LABEL[s.round]}</h3>
                          <span className="rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.1em]">Locked</span>
                          <span className={`font-mono text-xs ${faint}`}>#{loaded.submissions.length - k}</span>
                        </div>
                        <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
                          <Kv k="Sent" v={dateTime(s.submitted_at)} />
                          <Kv k="By" v={nameOf(s.submitted_by)} />
                          <Kv k="How" v={METHOD_LABEL[s.method] ?? s.method} />
                          <Kv k="Reference" v={s.reference || "–"} />
                        </dl>
                        {files.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-3 text-sm">
                            {files.map((f) => <FileLink key={f.id} url={f.link_url ?? (f.storage_path ? loaded.docUrls[f.storage_path] : undefined)} title={f.title} />)}
                          </div>
                        )}
                        {s.answers.length > 0 && (
                          <details className="mt-2 text-sm">
                            <summary className={`cursor-pointer ${linkCls}`}>View the {s.answers.length} answer{s.answers.length === 1 ? "" : "s"} as sent</summary>
                            <ol className="mt-2 flex flex-col gap-3">
                              {s.answers.map((a, j) => (
                                <li key={j} className="rounded-lg border border-[color:var(--p-border)] p-3">
                                  <p className="font-semibold">{a.prompt}</p>
                                  <p className="mt-1 whitespace-pre-wrap">{a.answer || <span className={faint}>(blank)</span>}</p>
                                </li>
                              ))}
                            </ol>
                          </details>
                        )}
                        {s.notes.length > 0 && (
                          <ul className="mt-2 flex flex-col gap-1 text-sm">
                            {s.notes.map((n, j) => <li key={j}><span className={`text-xs ${faint}`}>{nameOf(n.by)}, {dateTime(n.at)}:</span> {n.text}</li>)}
                          </ul>
                        )}
                        {canEdit && (
                          <form action={addSubmissionNote.bind(null, item.id, s.id)} className="mt-2 flex gap-2">
                            <input name="text" className={`${inputBase} flex-1`} placeholder="Add a note (corrections go here)" aria-label="Note" required />
                            <button className={btnSmall}>Add note</button>
                          </form>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {canEdit && (
                  <section id="record" className={panel}>
                    <h2 className={sectionTitle}>Record a submission</h2>
                    <div className="mt-3">
                      <SubmissionForm itemId={item.id} meId={ctx.me.id}
                        people={members.length ? members : [{ id: ctx.me.id, name: ctx.me.full_name || ctx.me.username }]}
                        docs={currentDocs.filter((d) => d.storage_path || d.link_url).map((d) => ({ id: d.id, title: d.title, tag: d.tag }))}
                        answerCount={loaded.responses.length} />
                    </div>
                  </section>
                )}
              </>
            )}

            {tab === "about" && (
              <section className={panel}>
                <AboutForm item={item} money={m} canEdit={canEdit} amounts={amounts} canConfidential={ctx.can("edit_any")}
                  funders={((fundersList.data ?? []) as { id: string; name: string }[])}
                  seasons={Array.from(new Set([...seasons, ...seasonChoices(ctx.currentSeason), item.season])).sort().reverse()} />
              </section>
            )}

            {tab === "after" && (
              <>
                <section id="decision" className={panel}>
                  <h2 className={sectionTitle}>Decision &amp; award</h2>
                  {!ctx.can("record_decision") && <p className={`mt-1 text-sm ${muted}`}>Recording the decision needs the Record decision permission. You can still read it here.</p>}
                  <div className="mt-3"><DecisionForm item={item} money={m} canDecide={ctx.can("record_decision") && canEdit} amounts={amounts} /></div>
                </section>
                <section className={panel}>
                  <h2 className={sectionTitle}>What we owe them</h2>
                  <p className={`mt-1 text-sm ${muted}`}>Thank-yous, logos, posts and reports. Open ones show up in the thank-you queue on the overview.</p>
                  {loaded.obligations.length === 0 ? <p className={`mt-2 text-sm ${muted}`}>Nothing yet.</p> : (
                    <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
                      {loaded.obligations.map((o) => (
                        <li key={o.id} className="flex flex-wrap items-center gap-3 py-2">
                          {(canEdit || o.owner_id === ctx.me.id) ? <ObligationCheck itemId={item.id} id={o.id} done={!!o.done_on} /> : <span>{o.done_on ? "✓" : "○"}</span>}
                          <span className={`min-w-0 flex-1 ${o.done_on ? `line-through ${faint}` : ""}`}>{o.label || OBLIGATION_LABEL[o.type]}</span>
                          {o.due_on && !o.done_on && <Due date={o.due_on} today={today} />}
                          {o.done_on && <span className={`font-mono text-xs ${faint}`}>done {shortDate(o.done_on)}</span>}
                          <span className={`text-xs ${muted}`}>{o.owner_id ? nameOf(o.owner_id) : ""}</span>
                          {o.proof_url && <a href={o.proof_url} target="_blank" rel="noopener" className={`text-xs ${linkCls}`}>proof</a>}
                          {canEdit && <form action={deleteObligation.bind(null, item.id, o.id)}><button className={`text-xs ${faint} hover:text-[color:var(--p-accent)]`} aria-label="Delete">×</button></form>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {canEdit && (
                    <form action={addObligation.bind(null, item.id)} className="mt-3 flex flex-wrap gap-2">
                      <select name="type" className={inputBase} aria-label="Type" defaultValue="thanks">
                        {OBLIGATION_TYPES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                      </select>
                      <input name="label" className={`${inputBase} min-w-[160px] flex-1`} placeholder="Details (optional)" aria-label="Details" />
                      <input type="date" name="due_on" className={inputBase} aria-label="Due" />
                      <select name="owner_id" className={inputBase} aria-label="Owner" defaultValue="">
                        <option value="">Owner…</option>
                        {members.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <button className={btnSmall}>Add</button>
                    </form>
                  )}
                </section>
              </>
            )}

            {tab === "retro" && (
              <section className={panel}>
                <h2 className={sectionTitle}>Handoff notes</h2>
                <p className={`mt-1 text-sm ${muted}`}>What next year&apos;s team should know before they take this on.</p>
                {!decided && <p className={`mt-1 text-sm ${muted}`}>Usually filled in once there&apos;s a decision, but you can start any time.</p>}
                {loaded.retro?.written_by && <p className={`mt-1 text-xs ${faint}`}>Last saved by {nameOf(loaded.retro.written_by)}, {dateTime(loaded.retro.updated_at)}</p>}
                <div className="mt-3"><RetroForm itemId={item.id} retro={loaded.retro} canEdit={canEdit} /></div>
                {ctx.can("create") && (item.recurring || loaded.retro?.reapply === "yes") && (
                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[color:var(--p-border)] pt-4">
                    <RollOverButton itemId={item.id} season={nextSeason(item.season)} />
                    <span className={`text-xs ${muted}`}>Copies funder, title, recurring settings, questions (as drafts), checklist and asked amount. Tips show at the top of the new record.</span>
                  </div>
                )}
              </section>
            )}

            {tab === "activity" && (
              <>
                {ctx.can("comment") && (
                  <form action={addComment.bind(null, item.id)} className="flex flex-col gap-2">
                    <textarea name="body" rows={2} className={inputCls} placeholder="Leave a comment for the team" aria-label="Comment" required />
                    <button className={`${btnSmall} self-start`}>Comment</button>
                  </form>
                )}
                <ol className="flex flex-col gap-3 border-l-2 border-[color:var(--p-border-strong)] pl-4">
                  {loaded.activity.map((a) => (
                    <li key={a.id} className="relative text-sm">
                      <span className="absolute -left-[23px] top-1.5 size-3 rounded-full border-2 border-[color:var(--p-accent)] bg-[color:var(--p-surface)]" />
                      <span className={`block font-mono text-xs ${faint}`}>{dateTime(a.at)}</span>
                      <span><b>{nameOf(a.actor_id)}</b> {describe(a, ctx.statusMap, nameOf)}</span>
                      {a.body && <p className="mt-1 whitespace-pre-wrap rounded-lg bg-[color:var(--p-hint-bg)] px-3 py-2">{a.body}</p>}
                      {a.kind === "comment" && (a.actor_id === ctx.me.id || ctx.can("delete")) && (
                        <form action={deleteComment.bind(null, item.id, a.id)} className="inline"><button className={`text-xs ${faint} hover:underline`}>Delete</button></form>
                      )}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        </div>

        {/* sidebar */}
        <aside className="flex flex-col gap-4">
          <section className={panel}>
            <h2 className="font-display text-[color:var(--p-text)] text-base font-bold">Key facts</h2>
            <dl className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
              {amounts && <Fact k="Asking" v={money(m?.amount_requested)} />}
              {amounts && (m?.amount_min != null || m?.amount_max != null) && <Fact k="Range offered" v={`${money(m?.amount_min)}–${money(m?.amount_max)}`} />}
              {amounts && m?.amount_awarded != null && <Fact k="Awarded" v={money(m.amount_awarded)} />}
              <Fact k="Kind" v={<KindChip kind={item.kind} />} />
              <Fact k="Recurring" v={item.recurring ? "Yes" : "No"} />
              {item.categories.length > 0 && <Fact k="Pays for" v={item.categories.join(", ")} />}
              {item.apply_url && <Fact k="Apply at" v={<a href={item.apply_url} target="_blank" rel="noopener" className={linkCls}>{host(item.apply_url)}</a>} />}
              {item.account_hint && <Fact k="Account" v={item.account_hint} />}
            </dl>
          </section>

          <section className={panel}>
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-[color:var(--p-text)] text-base font-bold">Dates</h2>
            </div>
            {loaded.dates.length === 0 ? <p className={`mt-2 text-sm ${muted}`}>No dates yet.</p> : (
              <ul className="mt-2 flex flex-col divide-y divide-[color:var(--p-border)] text-sm">
                {loaded.dates.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 py-1.5">
                    {canEdit ? (
                      <form action={toggleDate.bind(null, item.id, d.id, !d.done_at)}>
                        <button aria-label={d.done_at ? "Mark not done" : "Mark done"} className={`grid size-4 place-items-center rounded border text-[0.6rem] ${d.done_at ? "border-[#2f6b3a] bg-[#2f6b3a] text-white" : "border-[color:var(--p-border-strong)]"}`}>{d.done_at ? "✓" : ""}</button>
                      </form>
                    ) : <span className="w-4 text-center">{d.done_at ? "✓" : ""}</span>}
                    <span className={`min-w-0 flex-1 ${d.done_at ? `line-through ${faint}` : ""}`}>{d.label || DATE_TYPE_LABEL[d.type]}</span>
                    <span className="text-right">
                      {d.done_at ? <span className={`font-mono text-xs ${faint}`}>{shortDate(d.on_date)}</span> : <Due date={d.on_date} today={today} approx={d.approx} />}
                      {d.at_time && <span className={`block font-mono text-[0.65rem] ${faint}`}>{timeLabel(d.at_time)}</span>}
                    </span>
                    {canEdit && <form action={deleteDate.bind(null, item.id, d.id)}><button className={`text-xs ${faint} hover:text-[color:var(--p-accent)]`} aria-label="Delete date">×</button></form>}
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <details className="mt-2 text-sm">
                <summary className={`cursor-pointer ${linkCls}`}>+ Add a date</summary>
                <form action={addDate.bind(null, item.id)} className="mt-2 grid gap-2">
                  <select name="type" className={inputCls} aria-label="What" defaultValue="app_due">
                    {DATE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                  <input name="label" className={inputCls} placeholder="Custom label (optional)" aria-label="Label" />
                  <span className="flex gap-2">
                    <input type="date" name="on_date" className={inputCls} required aria-label="Date" />
                    <input type="time" name="at_time" className={inputCls} aria-label="Time (Central)" />
                  </span>
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="approx" /> Approximate date</label>
                  <button className={btnSmall}>Add date</button>
                </form>
              </details>
            )}
          </section>

          <section className={panel}>
            <h2 className="font-display text-[color:var(--p-text)] text-base font-bold">Team</h2>
            <div className="mt-2"><ProgressBar {...progress} /></div>
            {progress.manual && <p className={`mt-1 text-xs ${faint}`}>* set by hand</p>}
            <ul className="mt-2 flex flex-col divide-y divide-[color:var(--p-border)] text-sm">
              {loaded.assignees.map((a) => {
                const mine = loaded.tasks.filter((t) => t.assignee_id === a.user_id);
                return (
                  <li key={a.user_id} className="flex items-center gap-2 py-1.5">
                    <Person id={a.user_id} name={nameOf(a.user_id)} />
                    <span className="min-w-0 flex-1 truncate">{nameOf(a.user_id)} <span className={`text-xs ${muted}`}>· {ASSIGNEE_ROLE_LABEL[a.role]}</span></span>
                    {mine.length > 0 && <span className={`font-mono text-xs ${faint}`}>{mine.filter((t) => t.done_at).length}/{mine.length}</span>}
                    {(canAssign || a.user_id === ctx.me.id) && <RemovePerson itemId={item.id} userId={a.user_id} self={a.user_id === ctx.me.id} />}
                  </li>
                );
              })}
            </ul>
            {canAssign && (
              <form action={addAssignee.bind(null, item.id)} className="mt-2 grid gap-2">
                <select name="user_id" className={inputCls} aria-label="Person" required defaultValue="">
                  <option value="" disabled>Add someone…</option>
                  {members.filter((p) => !loaded.assignees.some((a) => a.user_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <span className="flex gap-2">
                  <select name="role" className={inputCls} aria-label="Role" defaultValue="writer">
                    {ASSIGNEE_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                  </select>
                  <button className={btnSmall}>Assign</button>
                </span>
              </form>
            )}
            {(loaded.isOwner || ctx.can("edit_any")) && (
              <details className="mt-2 text-xs">
                <summary className={`cursor-pointer ${muted}`}>Set progress by hand</summary>
                <form action={setProgressOverride.bind(null, item.id)} className="mt-2 flex items-center gap-2">
                  <label className="flex items-center gap-1"><input type="checkbox" name="manual" defaultChecked={item.progress_override != null} /> By hand</label>
                  <input type="number" name="pct" min={0} max={100} defaultValue={item.progress_override ?? progress.pct} className={`${inputBase} w-16`} aria-label="Percent" />%
                  <button className={btnSmall}>Set</button>
                </form>
              </details>
            )}
          </section>

          <section className={panel}>
            <h2 className="font-display text-[color:var(--p-text)] text-base font-bold">Funder</h2>
            <p className="mt-1 text-sm">
              <Link href={`/portal/sponsors/funders/${funder.id}`} className={linkCls}>{funder.name}</Link>
              <span className={muted}> · {FUNDER_KIND_LABEL[funder.kind] ?? funder.kind}</span>
            </p>
            {funder.focus && <p className={`mt-1 line-clamp-4 text-sm ${muted}`}>{funder.focus}</p>}
            {funder.owner_id && <p className={`mt-1 text-xs ${faint}`}>Relationship owner: {nameOf(funder.owner_id)}</p>}
          </section>

          {loaded.isAssigned && !ctx.can("view") && (
            <p className={`text-xs ${faint}`}>You can see this record because you&apos;re assigned to it.</p>
          )}
        </aside>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------- helpers

const updateTaskBound = (itemId: string, taskId: string) => updateTask.bind(null, itemId, taskId);

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-text-faint)]">{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1.5">
      <dt className="text-[color:var(--p-text-muted)]">{k}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{v}</dd>
    </div>
  );
}

function FileLink({ url, title }: { url?: string; title: string }) {
  if (!url) return <span className="font-semibold">{title}</span>;
  return <a href={url} target="_blank" rel="noopener" className="truncate font-semibold text-[color:var(--p-accent)] hover:underline">{title}</a>;
}

function ext(d: { title: string; link_url: string | null; mime: string | null }): string {
  if (d.link_url) return "LINK";
  const m = d.title.match(/\.([a-z0-9]{1,5})$/i);
  return (m?.[1] ?? d.mime?.split("/")[1] ?? "FILE").toUpperCase().slice(0, 4);
}

function size(n: number): string {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

function host(u: string): string {
  try { return new URL(u).host.replace(/^www\./, ""); } catch { return u; }
}

/** Earlier versions of a document (newest first). */
function chain<T extends { id: string; replaces_id: string | null }>(docs: T[], id: string): T[] {
  const out: T[] = [];
  let cur = docs.find((d) => d.id === id);
  const seen = new Set<string>();
  while (cur?.replaces_id && !seen.has(cur.replaces_id)) {
    seen.add(cur.replaces_id);
    const prev = docs.find((d) => d.id === cur!.replaces_id);
    if (!prev) break;
    out.push(prev);
    cur = prev;
  }
  return out;
}

const FIELD_LABEL: Record<string, string> = {
  title: "title", kind: "kind", season: "season", priority: "priority", apply_url: "where to apply", account_hint: "account",
  eligibility: "eligibility", recurring: "recurring", cadence: "cadence", usual_open_month: "usual open month",
  usual_due_month: "usual due month", categories: "what it pays for", confidential: "confidential", funder_id: "funder",
  owner_id: "owner", spending_rules: "spending rules", reviewer_feedback: "reviewer feedback", funds_received_on: "funds received",
  period_start: "grant period", period_end: "grant period", progress_override: "progress", amounts: "amounts",
};

function describe(a: { kind: string; detail: Record<string, unknown> }, statuses: Map<string, { label: string }>, nameOf: (id: string | null) => string): string {
  const d = a.detail ?? {};
  switch (a.kind) {
    case "created": return d.previous_id ? "rolled this over from last season" : "created this record";
    case "status": return `moved it from ${statuses.get(String(d.from))?.label ?? d.from} to ${statuses.get(String(d.to))?.label ?? d.to}`;
    case "field": {
      const f = Array.from(new Set(((d.fields as string[]) ?? []).map((x) => FIELD_LABEL[x] ?? x)));
      return `changed ${f.join(", ")}`;
    }
    case "upload": return `added ${d.title} (${DOC_TAG_LABEL[String(d.tag)] ?? d.tag})`;
    case "submission": return `recorded a submission (${ROUND_LABEL[String(d.round)] ?? d.round}, ${METHOD_LABEL[String(d.method)] ?? d.method})`;
    case "decision": return `recorded the decision: ${DECISIONS.find((x) => x.key === d.decision)?.label ?? "cleared"}`;
    case "assign": return d.added ? `added ${nameOf(String(d.user_id))} as ${ASSIGNEE_ROLE_LABEL[String(d.role)] ?? d.role}` : `removed ${nameOf(String(d.user_id))}`;
    case "retro": return "updated the handoff notes";
    case "comment": return "commented";
    default: return a.kind;
  }
}
