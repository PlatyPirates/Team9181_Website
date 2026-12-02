"use client";
import ActionForm from "./ActionForm";
import { requestAccess } from "../actions";
import { inputCls, labelCls, muted, card } from "./ui";

export default function AccessRequest({ pending }: { pending: { level: string; created_at: string } | null }) {
  return (
    <div className={`${card} mt-8 max-w-xl p-6`}>
      <h2 className="font-display text-[color:var(--p-text)] text-2xl font-bold">You don&apos;t have access yet</h2>
      <p className={`mt-2 ${muted}`}>
        Grants &amp; Sponsors is open to mentors and Leads. Ask for access and a Lead will see your request.
        If you&apos;re helping with one grant, a Lead can also just add you to that record.
      </p>
      {pending ? (
        <p className={`mt-4 text-sm ${muted}`}>
          Your request is waiting for a Lead ({pending.level === "read" ? "read only" : pending.level === "contributor" ? "contributor" : "one record"}).
        </p>
      ) : (
        <ActionForm action={requestAccess} submitLabel="Request access" className="mt-4 grid gap-3">
          <label>
            <span className={labelCls}>What do you need?</span>
            <select name="level" className={inputCls} defaultValue="read">
              <option value="read">Read only: browse records, files and handoff notes</option>
              <option value="contributor">Contributor: also suggest prospects and work on what I&apos;m assigned</option>
              <option value="item">Just the record I&apos;m helping with</option>
            </select>
          </label>
          <label>
            <span className={labelCls}>Why (optional)</span>
            <textarea name="reason" rows={3} className={inputCls} placeholder="I'm writing the outreach section for the Harbor grant." />
          </label>
        </ActionForm>
      )}
    </div>
  );
}
