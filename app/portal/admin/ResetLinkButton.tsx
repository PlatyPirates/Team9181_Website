"use client";

import { useState, type FormEvent } from "react";
import { sendPasswordReset } from "./actions";
import { showToast } from "./Toaster";

/** "Email reset link" button; reports the result in the page's snackbar. */
export default function ResetLinkButton({ email, className }: { email: string; className?: string }) {
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const res = await sendPasswordReset({}, new FormData(e.currentTarget));
      if (res.error) showToast(res.error, "error");
      else showToast(res.ok ?? `Password reset email sent to ${email}.`);
    } catch {
      showToast("Couldn't send the email. Try again.", "error");
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <input type="hidden" name="email" value={email} />
      <button className={className} disabled={pending} aria-busy={pending}>
        {pending ? "Sending…" : "Email reset link"}
      </button>
    </form>
  );
}
