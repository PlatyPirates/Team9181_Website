"use client";

import { useState, type FormEvent } from "react";
import { deleteDeclined, deleteDisabled } from "./actions";
import { showToast } from "./Toaster";

/** Deletes an account for good, after asking. Reports the result in the page's snackbar. */
export default function DeleteAccountButton({ id, name, declined = false, className }: { id: string; name: string; declined?: boolean; className?: string }) {
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending || !window.confirm(`Delete ${name}'s account for good? ${declined ? "This" : "Their sign-in and profile are removed, and this"} can't be undone.`)) return;
    setPending(true);
    try {
      const res = await (declined ? deleteDeclined : deleteDisabled)(id);
      if (res.error) showToast(res.error, "error");
      else showToast(`${name}'s account is deleted.`);
    } catch {
      showToast("Couldn't delete the account. Try again.", "error");
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <button className={className} disabled={pending} aria-busy={pending}>{pending ? "Deleting…" : declined ? "Delete now" : "Delete account"}</button>
    </form>
  );
}
