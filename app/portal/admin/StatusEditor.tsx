"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { setStatus, type RoleState } from "./actions";
import SavedMark from "./SavedMark";

type Status = "pending" | "active" | "disabled" | "declined";

export default function StatusEditor({ id, status, selectCls, btnCls }: { id: string; status: Status; selectCls: string; btnCls: string }) {
  const router = useRouter();
  const [value, setValue] = useState<string>(status);
  const [state, action, pending] = useKeptActionState<RoleState, FormData>(setStatus, {});

  // Follow the stored value after a save (or anyone else's change).
  const [synced, setSynced] = useState<string>(status);
  if (synced !== status) {
    setSynced(status);
    setValue(status);
  }

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, state.at, router]);

  const dirty = value !== status;
  return (
    <form onSubmit={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <select name="status" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Status" className={selectCls}>
        <option value="pending">Pending</option>
        <option value="active">Active</option>
        <option value="disabled">Disabled</option>
      </select>
      <button className={btnCls} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      <SavedMark error={state.error} show={!!state.ok && !dirty && !pending} />
    </form>
  );
}
