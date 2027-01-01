"use client";
import { useEffect, useState, useTransition } from "react";
import { DateTime } from "luxon";
import {
  type CalendarContext, type CalendarEventRow, type EditScope, type GridEvent,
} from "@/lib/calendar/types";
import { describeRecurrence, parseRRule } from "@/lib/calendar/recurrence";
import { formatRange } from "@/lib/calendar/time";
import { ymd, type AskEvent } from "@/lib/calendar/attendance";
import useAttendance, { answersFor } from "./useAttendance";
import { NamesPicker, PeopleLists, Totals } from "./WhosOut";
import StatusPicker from "./StatusPicker";
import { addComment, deleteEvent, removeComment } from "./actions";
import type { FormTarget } from "./EventForm";
import EventChecklists from "./EventChecklists";
import EventTraining from "./EventTraining";
import EventSignup from "./EventSignup";
import EventAttended from "./EventAttended";
import { btnGhost, btnSmall, chip, errorBox, inputBase, inputCls, labelCls, muted } from "./styles";

interface Detail {
  event: CalendarEventRow;
  exception: { starts_at: string | null; ends_at: string | null; title: string | null; location: string | null; description: string | null; notes: string | null; kind: string } | null;
  groupIds: string[];
  comments: { id: string; author_id: string; posted_by: string | null; body: string; created_at: string; edited_at: string | null; deleted_at: string | null }[];
  activity: { id: number; actor_id: string | null; subject_id: string | null; by_parent: boolean; action: string; detail: Record<string, unknown>; at: string }[];
  names: Record<string, string>;
  canEdit: boolean;
  canDelete: boolean;
  countdown?: boolean;
}

const ACTION_LABEL: Record<string, string> = {
  created: "created this", requested: "asked to add this to the team calendar", approved: "approved this",
  rejected: "didn't approve this", edited: "edited this", deleted: "deleted this",
  cancelled_date: "removed one date", edited_date: "changed one date", rsvp: "answered",
  commented: "commented", removed_comment: "removed a comment", edited_comment: "edited a comment",
};

const SAID: Record<string, string> = { yes: "coming", no: "can't make it", away: "can't make it", maybe: "not sure", late: "coming late", early: "leaving early", online: "joining online" };

const KEEPS_TEAM_EVENT = "Its team event stays in Team Events: cancel it there too.";

const ago = (iso: string) => DateTime.fromISO(iso).toRelative() ?? "";

export default function EventPanel({
  ctx, eventId, occurrence, zone, saved, inline = false, fresh = 0, onClose, onChanged, onEdit, onBlock,
}: {
  ctx: CalendarContext;
  eventId: string;
  occurrence: string;
  zone: string;
  /** The Calendar app: what it knows about the event with no connection. */
  saved?: GridEvent | null;
  /** Just the details, for the panel beside the calendar, instead of a drawer over the page. */
  inline?: boolean;
  /** Goes up when an answer changed somewhere else on the page. */
  fresh?: number;
  onClose: () => void;
  onChanged: (message?: string) => void;
  onEdit: (target: FormTarget) => void;
  /** Block out dates, starting from this event's day. */
  onBlock: (day: string) => void;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actingFor, setActingFor] = useState<string>(() => answersFor(ctx));
  const [comment, setComment] = useState("");
  const [askScope, setAskScope] = useState<null | "edit" | "delete">(null);
  const [scope, setScope] = useState<EditScope>("this");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [hasTeamEvent, setHasTeamEvent] = useState(false);
  const [pending, startTransition] = useTransition();

  const [openedAt] = useState(() => Date.now());
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((n) => n + 1);

  useEffect(() => {
    let alive = true;
    fetch(`/api/calendar/events/${eventId}?occ=${encodeURIComponent(occurrence)}`, { cache: "no-store" })
      .then(async (r) => {
        const json = await r.json();
        if (!alive) return;
        if (!r.ok) setError(json.error || "Couldn't load this event.");
        else setD(json as Detail);
      })
      .catch(() => alive && setError("Couldn't load this event."));
    return () => {
      alive = false;
    };
  }, [eventId, occurrence, version]);

  useEffect(() => {
    if (inline) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inline, onClose]);

  const name = (id: string | null | undefined) => (id && d?.names[id]) || "Someone";
  const ev = d?.event;
  const recurring = Boolean(ev?.rrule);
  const dur = ev ? Date.parse(ev.ends_at) - Date.parse(ev.starts_at) : 0;
  const occStart = d?.exception?.starts_at ?? (recurring && occurrence ? occurrence : ev?.starts_at ?? "");
  const occEnd = d?.exception?.ends_at ?? (recurring && occurrence ? new Date(Date.parse(occurrence) + dur).toISOString() : ev?.ends_at ?? "");
  const title = d?.exception?.title ?? ev?.title ?? "";
  const location = d?.exception?.location ?? ev?.location;
  const description = d?.exception?.description ?? ev?.description;
  const notes = d?.exception?.notes ?? ev?.notes;
  const category = ctx.categories.find((c) => c.id === ev?.category_id);
  const groupNames = ctx.groups.filter((g) => d?.groupIds.includes(g.id)).map((g) => g.name);
  const lastChange = d?.activity.find((a) => ["created", "requested", "edited", "edited_date", "cancelled_date"].includes(a.action));
  const parentEdited = Boolean(lastChange?.by_parent && lastChange.actor_id === ev?.updated_by);
  const ask: AskEvent | null = ev && occStart && occEnd ? {
    eventId, occurrence: recurring ? occurrence : "", title, start: occStart, end: occEnd, allDay: ev.all_day, recurring,
    status: ev.status, isPrivate: ev.is_private, categoryId: ev.category_id, groupIds: d?.groupIds ?? [],
  } : null;
  const { att, reload: reloadAtt } = useAttendance(ctx, ask && !ask.isPrivate ? new Date(Date.parse(occStart)).toISOString() : null, ask ? new Date(Date.parse(occEnd)).toISOString() : null);
  useEffect(() => { if (fresh) reloadAtt(); }, [fresh, reloadAtt]);
  const asks = att && ask && att.asks(ask) ? { att, ev: ask, sum: att.summary(ask) } : null;
  const actors = [{ id: ctx.me.id, label: "Me" }, ...ctx.students.map((s) => ({ id: s.id, label: `${s.full_name || s.username} (my student)` }))];
  const moderator = ctx.perms.includes("moderate_comments");

  const run = (fn: () => Promise<{ error?: string; message?: string }>, after?: (msg?: string) => void) => {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (res.error) setError(res.error);
      else {
        reload();
        after?.(res.message);
      }
    });
  };

  const startEdit = (sc: EditScope) => {
    if (!d || !ev) return;
    // "This and following" starts from the series' regular time, so a change
    // made to this one date (a later start, "CANCELLED") doesn't spread.
    const regular = sc === "following" && recurring && occurrence;
    onEdit({
      kind: "edit", event: ev, countdown: d.countdown ?? false, groupIds: d.groupIds, scope: sc, occurrence,
      occStart: regular ? occurrence : occStart,
      occEnd: regular ? new Date(Date.parse(occurrence) + dur).toISOString() : occEnd,
      occText: { title, location: location ?? "", description: description ?? "", notes: notes ?? "" },
    });
  };

  const doDelete = (sc: EditScope) => {
    setError(null);
    startTransition(async () => {
      const res = await deleteEvent(eventId, sc, occurrence);
      if (res.error) setError(res.error);
      else {
        onChanged(res.message);
        onClose();
      }
    });
  };

  const body = (
    <>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {category && <span className={`${chip} text-white`} style={{ background: category.color }}>{category.name}</span>}
            {ev?.custom_label && <span className={`${chip} border border-[color:var(--p-border-strong)] text-[color:var(--p-text)]`}>{ev.custom_label}</span>}
            {ev?.is_private && <span className={`${chip} bg-slate-500 text-white`}>Personal</span>}
            {ev?.status === "pending" && <span className={`${chip} bg-amber-600 text-white`}>Waiting for approval</span>}
            {ev?.status === "rejected" && <span className={`${chip} bg-stone-500 text-white`}>Not approved</span>}
            {d?.exception?.kind === "modified" && <span className={`${chip} border border-[color:var(--p-border-strong)] text-[color:var(--p-text-muted)]`}>Changed for this date</span>}
          </div>
          {!inline && <button type="button" onClick={onClose} className="text-2xl leading-none text-[color:var(--p-text-muted)] hover:text-[color:var(--p-text)]" aria-label="Close">×</button>}
        </div>

        {error && !d && saved ? (
          <>
            <h2 id="event-panel-title" className="mt-3 font-display text-2xl font-extrabold text-[color:var(--p-text)]">{saved.title}</h2>
            <p className="mt-1 text-sm font-semibold text-[color:var(--p-text)]">{formatRange(saved.start, saved.end, saved.allDay, zone)}</p>
            {saved.location && <p className="text-sm">{saved.location}</p>}
            {saved.description && <p className="whitespace-pre-line text-sm">{saved.description}</p>}
            {saved.notes && <p className="whitespace-pre-line text-sm">{saved.notes}</p>}
            <p className={`mt-3 text-sm ${muted}`}>No connection, so this is the copy saved on this device. Answers, comments and changes need a connection.</p>
          </>
        ) : error && <p className={`mt-3 ${errorBox}`} role="alert">{error}</p>}
        {!d && !error && <p className={`mt-6 ${muted}`}>Loading…</p>}

        {d && ev && (
          <>
            <h2 id="event-panel-title" className="mt-3 font-display text-2xl font-extrabold text-[color:var(--p-text)]">{title}</h2>
            <p className="mt-1 text-sm font-semibold text-[color:var(--p-text)]">{formatRange(occStart, occEnd, ev.all_day, zone)}</p>
            {recurring && <p className={`text-xs ${muted}`}>{describeRecurrence(parseRRule(ev.rrule), ev.starts_at)}</p>}
            {ev.status === "rejected" && ev.review_note && <p className={`mt-2 text-sm ${muted}`}>Approver&apos;s note: {ev.review_note}</p>}

            {!ctx.viewOnly && ctx.students.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                <label htmlFor="acting-for" className={muted}>Answer and comment as</label>
                <select id="acting-for" className={`${inputBase} w-auto`} value={actingFor} onChange={(e) => setActingFor(e.target.value)}>
                  {actors.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                </select>
              </div>
            )}

            {asks && (
              <section className="mt-4 rounded-xl border border-[color:var(--p-border)] p-3" aria-label="Who's coming">
                {!ctx.viewOnly && Date.parse(occEnd) > openedAt && (
                  <div className="mb-3 border-b border-[color:var(--p-border)] pb-3">
                    <StatusPicker key={actingFor} ev={asks.ev} who={actingFor} whose={actingFor === ctx.me.id ? "" : ctx.students.find((x) => x.id === actingFor)?.full_name || "Your student"} note
                      status={asks.att.status(actingFor, asks.ev)}
                      onSaved={() => { reloadAtt(); reload(); onChanged(); }}
                      onBlock={() => onBlock(ymd(occStart))} />
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2"><Totals sum={asks.sum} /><NamesPicker /></div>
                <div className="mt-3"><PeopleLists sum={asks.sum} /></div>
              </section>
            )}

            <dl className="mt-4 space-y-2 text-sm">
              {location && (
                <div>
                  <dt className={labelCls}>Where</dt>
                  <dd>
                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`} target="_blank" rel="noreferrer" className="text-[color:var(--p-accent)] underline">{location}</a>
                  </dd>
                </div>
              )}
              {ev.link_url && (
                <div>
                  <dt className={labelCls}>Link</dt>
                  <dd className="break-all"><a href={ev.link_url} target="_blank" rel="noreferrer" className="text-[color:var(--p-accent)] underline">{ev.link_url}</a></dd>
                </div>
              )}
              {description && (
                <div>
                  <dt className={labelCls}>Details</dt>
                  <dd className="whitespace-pre-line text-[color:var(--p-text)]">{description}</dd>
                </div>
              )}
              {!ev.all_day && <EventAttended eventId={eventId} occurrence={occurrence} />}
              <EventTraining eventId={eventId} />
              {!ev.is_private && <EventChecklists eventId={eventId} occurrence={recurring ? occurrence : ""} />}
              {!ev.is_private && <EventSignup eventId={eventId} occ={occurrence || occStart} onLoaded={setHasTeamEvent} />}
              {notes && (
                <div>
                  <dt className={labelCls}>Notes</dt>
                  <dd className="whitespace-pre-line text-[color:var(--p-text)]">{notes}</dd>
                </div>
              )}
              {ev.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {ev.tags.map((t) => <span key={t} className={`${chip} bg-[color:var(--p-hint-bg)] text-[color:var(--p-text)]`}>#{t}</span>)}
                </div>
              )}
              {groupNames.length > 0 && <p className={`text-xs ${muted}`}>Visible to: {groupNames.join(", ")}</p>}
              <p className={`text-xs ${muted}`}>
                Added by {name(ev.created_by)}{ev.on_behalf_of ? ` for ${name(ev.on_behalf_of)}` : ""}
                {ev.created_by && ev.on_behalf_of && ev.created_by !== ev.on_behalf_of ? " (by parent)" : ""}
                {ev.updated_by && ev.updated_at !== ev.created_at ? ` · last edited by ${name(ev.updated_by)} ${ago(ev.updated_at)}` : ""}
                {parentEdited ? " (by parent)" : ""}
                {lastChange?.detail?.via === "google" && lastChange.actor_id === ev.updated_by ? " in Google Calendar" : ""}
              </p>
            </dl>

            {!ctx.viewOnly && (d.canEdit || d.canDelete) && (
              <div className="mt-4 border-t border-[color:var(--p-border)] pt-3">
                {askScope ? (
                  <div className="grid gap-2 text-sm">
                    <p className="font-semibold">{askScope === "edit" ? "Edit which dates?" : "Delete which dates?"}</p>
                    {askScope === "delete" && hasTeamEvent && <p className={`text-xs ${muted}`}>{KEEPS_TEAM_EVENT}</p>}
                    {(["this", "following", "all"] as EditScope[]).map((sc) => (
                      <label key={sc} className="flex items-center gap-2">
                        <input type="radio" name="scope" checked={scope === sc} onChange={() => setScope(sc)} />
                        {sc === "this" ? "This date only" : sc === "following" ? "This and following dates" : "All dates in the series"}
                      </label>
                    ))}
                    <div className="flex gap-2">
                      <button type="button" className={btnSmall} disabled={pending} onClick={() => (askScope === "edit" ? startEdit(scope) : doDelete(scope))}>
                        {askScope === "edit" ? "Continue" : "Delete"}
                      </button>
                      <button type="button" className={`text-xs ${muted} underline`} onClick={() => setAskScope(null)}>Cancel</button>
                    </div>
                  </div>
                ) : confirmDelete ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span>Delete this event for everyone?{hasTeamEvent && ` ${KEEPS_TEAM_EVENT}`}</span>
                    <button type="button" className={btnSmall} disabled={pending} onClick={() => doDelete("all")}>Yes, delete</button>
                    <button type="button" className={`text-xs ${muted} underline`} onClick={() => setConfirmDelete(false)}>Cancel</button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    {d.canEdit && (
                      <button type="button" className={btnGhost} onClick={() => (recurring ? setAskScope("edit") : startEdit("all"))}>Edit</button>
                    )}
                    {d.canDelete && (
                      <button type="button" className={btnGhost} onClick={() => (recurring ? setAskScope("delete") : setConfirmDelete(true))}>Delete</button>
                    )}
                  </div>
                )}
              </div>
            )}

            <section className="mt-4 border-t border-[color:var(--p-border)] pt-3">
              <h3 className={labelCls}>Comments</h3>
              {d.comments.length === 0 && <p className={`text-sm ${muted}`}>No comments yet.</p>}
              <ul className="space-y-3">
                {d.comments.map((c) => {
                  const mine = c.author_id === ctx.me.id || c.posted_by === ctx.me.id || ctx.students.some((s) => s.id === c.author_id);
                  return (
                    <li key={c.id} className="text-sm">
                      <div className={`text-xs ${muted}`}>
                        <strong className="text-[color:var(--p-text)]">{name(c.author_id)}</strong>
                        {c.posted_by && c.posted_by !== c.author_id && <> · posted by {name(c.posted_by)} (parent)</>}
                        {" · "}{ago(c.created_at)}{c.edited_at ? " · edited" : ""}
                      </div>
                      {c.deleted_at ? (
                        <p className={`italic ${muted}`}>Comment removed.</p>
                      ) : (
                        <p className="whitespace-pre-line text-[color:var(--p-text)]">{c.body}</p>
                      )}
                      {!ctx.viewOnly && !c.deleted_at && (mine || moderator) && (
                        <button type="button" className={`text-xs ${muted} underline`} disabled={pending} onClick={() => run(() => removeComment(c.id))}>Remove</button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {!ctx.viewOnly && <form
                className="mt-3 grid gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const body = comment;
                  run(() => addComment(eventId, actingFor, body), () => setComment(""));
                }}
              >
                <textarea className={`${inputCls} min-h-[60px]`} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment…" maxLength={4000} aria-label="Comment" />
                <div><button className={btnSmall} disabled={pending || !comment.trim()}>Post comment</button></div>
              </form>}
            </section>

            {d.activity.length > 0 && (
              <details className="mt-4 border-t border-[color:var(--p-border)] pt-3 text-sm">
                <summary className={`cursor-pointer ${labelCls}`}>History</summary>
                <ul className="mt-2 space-y-1">
                  {d.activity.map((a) => (
                    <li key={a.id} className={muted}>
                      <strong className="text-[color:var(--p-text)]">{name(a.actor_id)}</strong> {ACTION_LABEL[a.action] ?? a.action}{a.action === "rsvp" && SAID[String(a.detail?.response)] ? `: ${SAID[String(a.detail?.response)]}` : ""}
                      {a.by_parent && <span className={`${chip} ml-1 bg-amber-600 text-white`}>by parent for {name(a.subject_id)}</span>}
                      {a.detail?.via === "google" && " in Google Calendar"}
                      <span className="text-xs"> · {ago(a.at)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
    </>
  );
  if (inline) return <section aria-labelledby="event-panel-title">{body}</section>;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        className="portal-surface h-full w-full max-w-[460px] overflow-y-auto border-l border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-panel-title"
      >
        {body}
      </aside>
    </div>
  );
}
