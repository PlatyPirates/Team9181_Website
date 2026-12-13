"use client";

import { useState, type FormEvent } from "react";
import { sendApprovedEmail } from "./actions";
import { showToast } from "./Toaster";

/**
 * Hidden under "More" by default: re-send the "you're approved" email by hand,
 * after an "are you sure?" check. Reports the result in the page's snackbar.
 */
export default function ApprovedEmailButton({ id, name, email, className }: { id: string; name: string; email: string; className?: string }) {
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    if (!window.confirm(`Send ${name} a "You're approved" email at ${email}? Approving someone already sends this, so only use it if they missed it.`)) return;
    setPending(true);
    try {
      const res = await sendApprovedEmail({}, new FormData(e.currentTarget));
      if (res.error) showToast(res.error, "error");
      else showToast(res.ok ?? `"You're approved" email sent to ${email}.`);
    } catch {
      showToast("Couldn't send the email. Try again.", "error");
    } finally {
      setPending(false);
    }
  };

  return (
    <details className="text-right">
      <summary className="cursor-pointer select-none text-xs text-[color:var(--p-text-faint)] hover:text-[color:var(--p-text)]">More</summary>
      <form onSubmit={submit} className="mt-2">
        <input type="hidden" name="id" value={id} />
        <button className={className} disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Email \u201cyou\u2019re approved\u201d"}
        </button>
      </form>
    </details>
  );
}
