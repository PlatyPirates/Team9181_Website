"use client";
import { useSyncExternalStore } from "react";
import { getOnline, getOnlineServer, subscribeOnline } from "@/components/presence/store";

const APP_LABEL: Record<string, string> = {
  home: "Portal home", training: "Training", calendar: "Calendar", attendance: "Attendance", sponsors: "Grants & Sponsors",
  finances: "Finances", purchases: "Purchases", roster: "Crew Roster", profile: "Profile", admin: "Admin", tasks: "Tasks",
  recruiting: "Recruiting", inventory: "Inventory",
};

/** Live list of members with a portal tab open (Realtime presence). */
export default function WhosOnline({ viewerId }: { viewerId: string }) {
  const online = useSyncExternalStore((cb) => subscribeOnline(viewerId, cb), getOnline, getOnlineServer);
  return (
    <div>
      <p className="mb-3 text-sm text-[color:var(--p-text-muted)]">
        {online.length ? `${online.length} ${online.length === 1 ? "person has" : "people have"} the portal open right now.` : "Connecting… (or nobody else is online)"}
      </p>
      {online.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {online.map((o) => (
            <li key={o.id} className="portal-surface flex items-center gap-2 rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)] px-3 py-2 text-sm">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-[#16a34a]" />
              <span className="min-w-0 flex-1 truncate">
                <b className="text-[color:var(--p-text)]">{o.name}</b>{" "}
                <span className="text-[color:var(--p-text-muted)]">· {o.role} · {APP_LABEL[o.app] ?? o.app}{o.tabs > 1 ? ` · ${o.tabs} tabs` : ""}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
