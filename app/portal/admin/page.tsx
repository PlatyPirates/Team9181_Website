import type { Metadata } from "next";
import { Suspense } from "react";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import Link from "next/link";
import { approveMember, declineMember, deleteDeclined, deleteDisabled, linkGuardian, restoreDeclined, unlinkGuardian } from "./actions";
import { createAdminClient } from "@/utils/supabase/admin";
import ConfirmSubmit from "./ConfirmSubmit";
import ResetLinkButton from "./ResetLinkButton";
import ApprovedEmailButton from "./ApprovedEmailButton";
import Toaster from "./Toaster";
import CreateAccountForm from "./CreateAccountForm";
import RoleEditor from "./RoleEditor";
import StatusEditor from "./StatusEditor";
import SubteamsEditor from "./SubteamsEditor";
import { AccessGrants, LinkRequests, PhotoApprovals } from "./ProfileAdmin";
import UsernameApprovals from "@/components/profile/UsernameApprovals";
import WhosOnline from "./WhosOnline";
import LastActive from "./LastActive";
import ActiveSummary from "./ActiveSummary";

export const metadata: Metadata = { title: "Admin" };

interface Row {
  id: string;
  full_name: string;
  username: string;
  email: string;
  role: "student" | "mentor" | "lead" | "parent";
  lead_title: string | null;
  student_title: string | null;
  mentor_title: string | null;
  has_student: boolean | null;
  is_team_admin: boolean | null;
  is_alumni: boolean | null;
  status: "pending" | "active" | "disabled" | "declined";
  subteams: string[];
}

const btnSmall =
  "rounded border border-[color:var(--p-border-strong)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-cta-bg)] hover:text-[color:var(--p-cta-text)]";
const btnSmallD = `${btnSmall} disabled:opacity-60`;
const btnCta =
  "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)]";
const btnGhost =
  "rounded border border-[color:var(--p-border-strong)] px-4 py-2 text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]";
const btnDanger =
  "rounded border border-[color:var(--p-error-border)] px-2 py-1 text-xs text-[color:var(--p-error-text)] hover:bg-[color:var(--p-error-bg)]";
const selectCls =
  "rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1 text-[color:var(--p-text)]";

export default async function AdminPage() {
  const me = await requireLead("/portal/admin");
  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <Toaster />
      <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">LEAD</span>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Admin</h1>
      <p className="mt-3 max-w-2xl text-[color:var(--p-text-muted)]">
        Approve new accounts, change roles, create accounts for members who didn&apos;t sign up themselves,
        and send password resets. To delete an approved account, set its status to Disabled first, and a Delete
        account button appears next to it.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link href="/portal/admin/site" className={btnGhost + " inline-block no-underline"}>Site &amp; server usage →</Link>
        <Link href="/portal/admin/uptime" className={btnGhost + " inline-block no-underline"}>Uptime &amp; outages →</Link>
        <Link href="/portal/admin/deployments" className={btnGhost + " inline-block no-underline"}>Deployments →</Link>
        <Link href="/portal/admin/seasons" className={btnGhost + " inline-block no-underline"}>Seasonal themes →</Link>
        <span className="text-sm text-[color:var(--p-text-muted)]">Server-time budget, background schedule, outages, versions to roll back to, and holiday themes.</span>
      </div>

      <section className="mt-10">
        <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Who&apos;s online</h2>
        <Suspense fallback={<p className="mb-4 text-sm text-[color:var(--p-text-muted)]">Loading…</p>}>
          <ActiveSummary />
        </Suspense>
        <WhosOnline viewerId={me.id} />
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-[color:var(--p-accent)]">Last active (all members)</summary>
          <div className="mt-3">
            <Suspense fallback={<p className="text-sm text-[color:var(--p-text-muted)]">Loading…</p>}>
              <LastActive />
            </Suspense>
          </div>
        </details>
      </section>

      <section className="mt-10">
        <h2 className="mb-4 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Pending approvals</h2>
        <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
          <PendingList />
        </Suspense>
      </section>

      <section className="mt-12" id="declined">
        <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Declined accounts</h2>
        <p className="mb-4 max-w-2xl text-[color:var(--p-text-muted)]">
          Declined accounts can&apos;t sign in. Each one is deleted automatically 30 days after it was declined, or you can
          delete it now. Restore sends it back to Pending approvals.
        </p>
        <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
          <DeclinedList />
        </Suspense>
      </section>

      <section className="mt-12" id="link-requests">
        <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Parent link requests</h2>
        <p className="mb-4 max-w-2xl text-[color:var(--p-text-muted)]">
          Parents ask to be linked to their students when they sign up or from their Profile, and students can ask to be
          linked to a parent who has a portal account. Check who&apos;s who, then link.
        </p>
        <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
          <LinkRequests />
        </Suspense>
      </section>

      <section className="mt-12" id="username-requests">
        <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Student username requests</h2>
        <p className="mb-4 max-w-2xl text-[color:var(--p-text-muted)]">
          Students&apos; new usernames wait for a Lead or one of their linked parents to approve them. Everyone else
          changes theirs straight from Profile.
        </p>
        <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
          <UsernameApprovals me={me} emptyText="No username requests waiting." />
        </Suspense>
      </section>

      <section className="mt-12" id="photos">
        <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Student photos</h2>
        <p className="mb-4 max-w-2xl text-[color:var(--p-text-muted)]">
          A student&apos;s uploaded photo stays hidden until a Lead approves it; everyone sees their avatar meanwhile.
          Mentors&apos; and parents&apos; photos don&apos;t need approval.
        </p>
        <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
          <PhotoApprovals />
        </Suspense>
      </section>

      <section className="mt-12" id="access">
        <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Profile access</h2>
        <p className="mb-4 max-w-2xl text-[color:var(--p-text-muted)]">
          Let a mentor, Team Captain or Sub-Team Lead see specific private profile sections, read-only. Every change is
          recorded in that person&apos;s profile history.
        </p>
        <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
          <AccessGrants />
        </Suspense>
      </section>

      <section className="mt-12">
        <Suspense
          fallback={
            <>
              <h2 className="mb-4 font-display text-2xl font-extrabold text-[color:var(--p-text)]">All members</h2>
              <p className="text-[color:var(--p-text-muted)]">Loading…</p>
            </>
          }
        >
          <AllMembers meId={me.id} />
        </Suspense>
      </section>

      <section className="mt-12" id="parents">
        <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Parents and students</h2>
        <p className="mb-4 max-w-2xl text-[color:var(--p-text-muted)]">
          Link a parent&apos;s account to their student. Anyone can be a parent, including a mentor or coach; they keep
          their own role and also get parent access to the calendar (acting for their student). Use the
          &ldquo;Parent only&rdquo; role above for parents with no other team role.
        </p>
        <Suspense fallback={<p className="text-[color:var(--p-text-muted)]">Loading…</p>}>
          <GuardianLinks />
        </Suspense>
      </section>

      <section className="mt-12">
        <h2 className="mb-4 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Create an account</h2>
        <p className="mb-4 max-w-xl text-[color:var(--p-text-muted)]">
          Use this for members who shouldn&apos;t self-register (e.g. coaches, mentors).
          The account starts active with the role you pick.
        </p>
        <CreateAccountForm />
      </section>
    </main>
  );
}

async function PendingList() {
  const sb = await createClient();
  const { data } = await sb
    .from("profiles")
    .select("id, full_name, username, email, role, lead_title, student_title, status")
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  const rows = (data ?? []) as Row[];
  if (rows.length === 0)
    return (
      <p className="rounded border border-dashed border-[color:var(--p-border-strong)] p-6 text-[color:var(--p-text-muted)]">
        Nothing waiting.
      </p>
    );
  return (
    <ul className="space-y-2">
      {rows.map((m) => (
        <li
          key={m.id}
          className="portal-surface flex flex-wrap items-center justify-between gap-3 rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4"
        >
          <div>
            <div className="font-display text-lg font-extrabold text-[color:var(--p-text)]">{m.full_name || m.username}</div>
            <div className="font-mono text-xs text-[color:var(--p-text-muted)]">@{m.username} · {m.email}</div>
          </div>
          <div className="flex items-center gap-2">
            <form action={declineMember}>
              <input type="hidden" name="id" value={m.id} />
              <ConfirmSubmit
                className={btnGhost}
                message={`Decline ${m.full_name || m.username}? They won't be able to sign in, and the account is deleted in 30 days unless you restore it.`}
              >
                Decline
              </ConfirmSubmit>
            </form>
            <form action={approveMember}>
              <input type="hidden" name="id" value={m.id} />
              <button className={btnCta}>Approve</button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  );
}

const DAY = 24 * 60 * 60 * 1000;
const shortDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

/** Whole days from now until `d` (never below 0). */
function daysUntil(d: Date) {
  return Math.max(0, Math.ceil((d.getTime() - Date.now()) / DAY));
}

async function DeclinedList() {
  // Clear out anything past its 30 days first (the daily job does this too, if it's set up).
  await createAdminClient().rpc("purge_declined_accounts");
  const sb = await createClient();
  const { data } = await sb
    .from("profiles")
    .select("id, full_name, username, email, declined_at")
    .eq("status", "declined")
    .order("declined_at", { ascending: true });
  const rows = (data ?? []) as { id: string; full_name: string; username: string; email: string; declined_at: string | null }[];
  if (rows.length === 0)
    return (
      <p className="rounded border border-dashed border-[color:var(--p-border-strong)] p-6 text-[color:var(--p-text-muted)]">
        No declined accounts.
      </p>
    );
  return (
    <ul className="space-y-2">
      {rows.map((m) => {
        const declined = m.declined_at ? new Date(m.declined_at) : null;
        const deletes = declined ? new Date(declined.getTime() + 30 * DAY) : null;
        const daysLeft = deletes ? daysUntil(deletes) : null;
        const name = m.full_name || m.username;
        return (
          <li
            key={m.id}
            className="portal-surface flex flex-wrap items-center justify-between gap-3 rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4"
          >
            <div>
              <div className="font-display text-lg font-extrabold text-[color:var(--p-text)]">{name}</div>
              <div className="font-mono text-xs text-[color:var(--p-text-muted)]">@{m.username} · {m.email}</div>
              {declined && deletes ? (
                <div className="mt-1 text-xs text-[color:var(--p-text-muted)]">
                  Declined {shortDate(declined)} · deletes {shortDate(deletes)} ({daysLeft} {daysLeft === 1 ? "day" : "days"} left)
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <form action={restoreDeclined}>
                <input type="hidden" name="id" value={m.id} />
                <button className={btnSmall}>Restore</button>
              </form>
              <form action={deleteDeclined}>
                <input type="hidden" name="id" value={m.id} />
                <ConfirmSubmit className={btnDanger} message={`Delete ${name}'s account for good? This can't be undone.`}>
                  Delete now
                </ConfirmSubmit>
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

async function AllMembers({ meId }: { meId: string }) {
  const sb = await createClient();
  const { data } = await sb
    .from("profiles")
    .select("id, full_name, username, email, role, lead_title, student_title, mentor_title, has_student, is_team_admin, is_alumni, status, subteams")
    .neq("status", "declined")
    .order("role", { ascending: true })
    .order("full_name", { ascending: true });
  const rows = (data ?? []) as Row[];
  const count = (role: Row["role"]) => rows.filter((r) => r.role === role).length;
  const counts: [string, number][] = [
    ["Total", rows.length],
    ["Students", count("student")],
    ["Mentors", count("mentor")],
    ["Leads", count("lead")],
    ["Parents", count("parent")],
  ];
  const heading = (
    <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-2">
      <h2 className="font-display text-2xl font-extrabold text-[color:var(--p-text)]">All members</h2>
      <ul className="flex flex-wrap gap-2 text-xs" aria-label="Member counts">
        {counts.map(([label, n]) => (
          <li key={label} className="rounded-full bg-[color:var(--p-chip-bg)] px-2.5 py-0.5 text-[color:var(--p-chip-text)]">
            {label} <span className="font-semibold">{n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  if (rows.length === 0) return <>{heading}<p className="text-[color:var(--p-text-muted)]">No accounts yet.</p></>;
  return (
    <>
    {heading}
    <div className="portal-surface overflow-x-auto rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
      <table className="w-full text-left text-sm text-[color:var(--p-text)]">
        <thead className="border-b border-[color:var(--p-border-strong)] font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
          <tr>
            <th className="px-4 py-3">Member</th>
            <th className="px-4 py-3">Role</th>
            <th className="px-4 py-3">Subteams</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[color:var(--p-border)]">
          {rows.map((m) => (
            <tr key={m.id}>
              <td className="px-4 py-3">
                <Link href={`/portal/roster/${m.username}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{m.full_name || m.username}</Link>
                <div className="font-mono text-xs text-[color:var(--p-text-faint)]">@{m.username} · {m.email}</div>
              </td>
              <td className="px-4 py-3 align-top">
                <RoleEditor
                  id={m.id}
                  role={m.role}
                  lead_title={m.lead_title}
                  student_title={m.student_title}
                  mentor_title={m.mentor_title}
                  has_student={m.has_student}
                  is_team_admin={m.is_team_admin}
                  is_alumni={m.is_alumni}
                />
              </td>
              <td className="px-4 py-3 align-top">
                {m.role === "parent" ? (
                  <span className="text-xs text-[color:var(--p-text-faint)]">—</span>
                ) : (
                  <SubteamsEditor id={m.id} subteams={m.subteams ?? []} btnCls={btnSmallD} />
                )}
              </td>
              <td className="px-4 py-3 align-top">
                <StatusEditor id={m.id} status={m.status} selectCls={selectCls} btnCls={btnSmallD} />
              </td>
              <td className="px-4 py-3 text-right align-top">
                <div className="flex flex-col items-end gap-2">
                  <ResetLinkButton email={m.email} className={btnSmall} />
                  {m.status === "active" && m.email ? (
                    <ApprovedEmailButton id={m.id} name={m.full_name || m.username} email={m.email} className={btnSmall} />
                  ) : null}
                  {m.status === "disabled" && m.id !== meId ? (
                    <form action={deleteDisabled}>
                      <input type="hidden" name="id" value={m.id} />
                      <ConfirmSubmit
                        className={btnDanger}
                        message={`Delete ${m.full_name || m.username}'s account for good? Their sign-in and profile are removed, and this can't be undone.`}
                      >
                        Delete account
                      </ConfirmSubmit>
                    </form>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

async function GuardianLinks() {
  const sb = await createClient();
  const [{ data: people }, { data: links }] = await Promise.all([
    sb.from("profiles").select("id, full_name, username, role, status").order("full_name"),
    sb.from("guardian_links").select("parent_id, student_id"),
  ]);
  const all = (people ?? []) as { id: string; full_name: string; username: string; role: string; status: string }[];
  const name = new Map(all.map((p) => [p.id, p.full_name || p.username]));
  const students = all.filter((p) => p.role === "student" && p.status !== "disabled" && p.status !== "declined");
  const adults = all.filter((p) => p.role !== "student" && p.status !== "disabled" && p.status !== "declined");
  return (
    <div className="portal-surface rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4">
      <form action={linkGuardian} className="flex flex-wrap items-center gap-2">
        <select name="parent_id" required defaultValue="" className={selectCls} aria-label="Parent">
          <option value="" disabled>Parent…</option>
          {adults.map((p) => (
            <option key={p.id} value={p.id}>{p.full_name || p.username}</option>
          ))}
        </select>
        <span className="text-sm text-[color:var(--p-text-muted)]">is a parent of</span>
        <select name="student_id" required defaultValue="" className={selectCls} aria-label="Student">
          <option value="" disabled>Student…</option>
          {students.map((p) => (
            <option key={p.id} value={p.id}>{p.full_name || p.username}</option>
          ))}
        </select>
        <button className={btnSmall}>Link</button>
      </form>
      {(links ?? []).length > 0 ? (
        <ul className="mt-4 divide-y divide-[color:var(--p-border)] text-sm">
          {(links ?? []).map((l) => (
            <li key={`${l.parent_id}-${l.student_id}`} className="flex items-center justify-between gap-3 py-2">
              <span>
                <strong>{name.get(l.parent_id as string) ?? "Unknown"}</strong>{" "}
                <span className="text-[color:var(--p-text-muted)]">is a parent of</span>{" "}
                <strong>{name.get(l.student_id as string) ?? "Unknown"}</strong>
              </span>
              <form action={unlinkGuardian}>
                <input type="hidden" name="parent_id" value={l.parent_id as string} />
                <input type="hidden" name="student_id" value={l.student_id as string} />
                <button className="text-xs text-[color:var(--p-text-faint)] underline hover:text-[color:var(--p-error-text)]">Unlink</button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-[color:var(--p-text-muted)]">No links yet.</p>
      )}
    </div>
  );
}
