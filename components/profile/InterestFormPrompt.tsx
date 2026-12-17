import type { Member } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { INQUIRY_PREFILL_COLS, buildPrefill, describePlan, onlyMissing, type PrefillInquiry } from "@/lib/recruit-prefill";
import { dismissInterestForm, applyInterestForm } from "@/app/portal/profile/prefill-actions";

const cta =
  "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)]";
const quiet = "rounded px-3 py-2 text-sm text-[color:var(--p-text-muted)] underline hover:text-[color:var(--p-text)]";

/**
 * "Use your interest form?" card at the top of Profile, for a student or mentor
 * whose account is linked to a Join Us form (by invite, by a Lead, or by the same email).
 */
export default async function InterestFormPrompt({ me }: { me: Member }) {
  if (me.role !== "student" && me.role !== "mentor") return null;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return null;
  }
  const cols = `${INQUIRY_PREFILL_COLS}, account_id, prefill_state`;
  type Row = PrefillInquiry & { account_id: string | null; prefill_state: string | null };

  const { data: linked, error } = await admin
    .from("recruiting_inquiries")
    .select(cols)
    .eq("account_id", me.id)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null; // migration 0049 not run yet
  let inq = linked as Row | null;

  // Signed up on their own with the email from their form: link it now.
  if (!inq && me.email) {
    const pattern = me.email.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data: match } = await admin
      .from("recruiting_inquiries")
      .select(cols)
      .is("account_id", null)
      .eq("kind", me.role)
      .ilike("email", pattern)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (match) {
      await admin.from("recruiting_inquiries").update({ account_id: me.id, invite_token: null }).eq("id", (match as Row).id).is("account_id", null);
      inq = match as Row;
    }
  }
  if (!inq || inq.prefill_state) return null;

  const sb = await createClient();
  const plan = await onlyMissing(sb, me.id, buildPrefill(inq, me.role, me.email));
  const rows = describePlan(plan);
  if (rows.length === 0) return null;

  const when = new Date(inq.submitted_at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" });
  return (
    <section className="portal-surface mb-8 rounded-xl border-2 border-[color:var(--p-accent)] bg-[color:var(--p-surface)] p-5">
      <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Interest form</span>
      <h2 className="mt-1 font-display text-2xl font-extrabold text-[color:var(--p-text)]">Use your interest form to fill in your profile?</h2>
      <p className="mt-2 max-w-2xl text-[color:var(--p-text-muted)]">
        You filled out a Join Us form on {when}. We can copy these answers into the empty parts of your profile. Nothing you already filled in is changed, and you can edit it all afterwards.
      </p>
      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="inline font-semibold text-[color:var(--p-text)]">{k}: </dt>
            <dd className="inline break-words text-[color:var(--p-text-muted)]">{v}</dd>
          </div>
        ))}
      </dl>
      {plan.guardian ? (
        <p className="mt-3 text-xs text-[color:var(--p-text-muted)]">
          You&apos;ll still need to say how your parent or guardian is related to you, and tick the permission boxes yourself.
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <form action={applyInterestForm}>
          <input type="hidden" name="id" value={inq.id} />
          <button className={cta}>Yes, fill in my profile</button>
        </form>
        <form action={dismissInterestForm}>
          <input type="hidden" name="id" value={inq.id} />
          <button className={quiet}>No thanks</button>
        </form>
      </div>
    </section>
  );
}
