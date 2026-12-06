import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import type { Member } from "@/lib/auth";
import { formatDate } from "@/lib/profile";
import { decideUsernameRequest } from "@/app/portal/profile/username-actions";
import { btnCta, card, muted } from "./styles";

/**
 * Students' username requests this member can decide: all of them for a Lead,
 * their own students' for a parent. Renders nothing when there are none.
 */
export default async function UsernameApprovals({ me, emptyText, heading }: { me: Member; emptyText?: string; heading?: string }) {
  const sb = await createClient();
  let studentIds: string[] | null = null;
  if (me.role !== "lead") {
    const { data } = await sb.from("guardian_links").select("student_id").eq("parent_id", me.id);
    studentIds = (data ?? []).map((r) => r.student_id as string);
    if (studentIds.length === 0) return null;
  }
  const admin = createAdminClient();
  let q = admin.from("username_requests").select("id, user_id, new_username, created_at").eq("status", "pending").order("created_at");
  if (studentIds) q = q.in("user_id", studentIds);
  const { data: reqs } = await q;
  const rows = (reqs ?? []) as { id: string; user_id: string; new_username: string; created_at: string }[];
  if (rows.length === 0) return emptyText ? <p className={`rounded border border-dashed border-[color:var(--p-border-strong)] p-6 ${muted}`}>{emptyText}</p> : null;
  const { data: people } = await admin.from("profiles").select("id, full_name, username").in("id", rows.map((r) => r.user_id));
  const byId = new Map(((people ?? []) as { id: string; full_name: string; username: string }[]).map((p) => [p.id, p]));
  const list = (
    <ul className="space-y-2">
      {rows.map((r) => {
        const p = byId.get(r.user_id);
        return (
          <li key={r.id} className={`${card} flex flex-wrap items-center justify-between gap-3 p-4`}>
            <div className="text-sm text-[color:var(--p-text)]">
              <strong>{p?.full_name || p?.username || "A student"}</strong>{" "}
              <span className={muted}>wants to change their username from</span> @{p?.username}{" "}
              <span className={muted}>to</span> <strong>@{r.new_username}</strong>
              <div className="text-xs text-[color:var(--p-text-faint)]">Asked {formatDate(r.created_at)}</div>
            </div>
            <div className="flex items-center gap-3">
              <form action={decideUsernameRequest}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="decision" value="approve" />
                <button className={btnCta}>Approve</button>
              </form>
              <form action={decideUsernameRequest}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="decision" value="decline" />
                <button className="text-xs text-[color:var(--p-text-faint)] underline hover:text-[color:var(--p-error-text)]">Decline</button>
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
  if (!heading) return list;
  return (
    <section id="username-requests" className="mt-10 scroll-mt-24">
      <h2 className="mb-2 font-display text-2xl font-extrabold text-[color:var(--p-text)]">{heading}</h2>
      <p className={`mb-4 max-w-2xl ${muted}`}>Your student asked for a new username. It changes once you approve it.</p>
      {list}
    </section>
  );
}
