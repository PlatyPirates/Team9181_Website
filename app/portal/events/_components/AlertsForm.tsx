"use client";
import Link from "next/link";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { saveAlerts, type ActionState } from "../actions";
import { SavedNote } from "./forms";
import { btnCta } from "./ui";

export function AlertsForm({ email, push }: { email: boolean; push: boolean }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveAlerts, {});
  return (
    <form onSubmit={submit} className="space-y-2 text-sm">
      <label className="flex items-center gap-2"><input type="checkbox" name="evt_email" defaultChecked={email} /> Email</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="evt_push" defaultChecked={push} /> Phone push (<Link href="/portal/settings#phone" className="underline">set up in Settings</Link>)</label>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button disabled={pending} className={btnCta}>{pending ? "Saving…" : "Save"}</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}
