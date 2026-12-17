"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { SUBTEAMS } from "@/lib/profile";
import { setSubteams, type RoleState } from "./actions";
import SavedMark from "./SavedMark";

export default function SubteamsEditor({ id, subteams, btnCls }: { id: string; subteams: string[]; btnCls: string }) {
  const router = useRouter();
  const savedKey = [...subteams].sort().join(",");
  const [picked, setPicked] = useState<string[]>(subteams);
  const [state, action, pending] = useKeptActionState<RoleState, FormData>(setSubteams, {});

  // Follow the stored value after a save (or anyone else's change).
  const [synced, setSynced] = useState(savedKey);
  if (synced !== savedKey) {
    setSynced(savedKey);
    setPicked(subteams);
  }

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, state.at, router]);

  const dirty = [...picked].sort().join(",") !== savedKey;
  return (
    <form onSubmit={action} className="flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      {SUBTEAMS.map((t) => (
        <label key={t} className="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            name="subteams"
            value={t}
            checked={picked.includes(t)}
            onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t] : p.filter((x) => x !== t)))}
          />
          {t}
        </label>
      ))}
      <button className={btnCls} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      <SavedMark error={state.error} show={!!state.ok && !dirty && !pending} />
    </form>
  );
}
