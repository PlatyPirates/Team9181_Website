"use client";
import { useEffect, useState } from "react";
import { labelCls } from "./styles";

type Data = { event: { id: string; status: string; going: number } | null; canCreate: boolean };

/** Team Events sign-up sheet link in the event panel (only when there is one, or you can add one). */
export default function EventSignup({ eventId, occ }: { eventId: string; occ: string }) {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/events/for-calendar?event=${eventId}&occ=${encodeURIComponent(occ)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j && setData(j as Data))
      .catch(() => {});
    return () => { alive = false; };
  }, [eventId, occ]);
  if (!data || (!data.event && !data.canCreate)) return null;
  const link = "text-sm text-[color:var(--p-accent)] underline-offset-2 hover:underline";
  return (
    <div>
      <dt className={labelCls}>Team Events</dt>
      <dd>
        {data.event ? (
          <a href={`/portal/events/${data.event.id}`} className={`${link} font-semibold`}>
            Sign-up sheet{data.event.status === "open" ? ` · ${data.event.going} going` : data.event.status === "draft" ? " (draft)" : ""}
          </a>
        ) : (
          <a href={`/portal/events/link?event=${eventId}&occ=${encodeURIComponent(occ)}`} className={link}>+ Add a sign-up sheet</a>
        )}
      </dd>
    </div>
  );
}
