import Link from "next/link";
import type { ReactNode } from "react";
import type { PortalApp } from "@/lib/portal-apps";
import PortalIcon from "./PortalIcon";
import CardSnowCap from "./CardSnowCap";

/** `badge`: number of things waiting on this person in the app (shown as a red count on the corner). */
export default function PortalTile({ app, locked = false, note, noteTone, action, badge }: { app: PortalApp; locked?: boolean; note?: string | null; noteTone?: "ok"; action?: ReactNode; badge?: number }) {
  const tile = (
    <Link
      href={locked ? "/portal/profile?setup=1" : app.href}
      title={locked ? "Finish your profile to unlock this app" : undefined}
      className={`portal-surface group ${locked ? "opacity-60 grayscale-[35%] " : ""} flex flex-col overflow-hidden rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] shadow-[0_8px_24px_rgba(0,0,0,0.15)] transition hover:-translate-y-0.5 hover:border-[color:var(--p-border-strong)] hover:shadow-[0_14px_30px_rgba(0,0,0,0.25)]`}
    >
      <div className={`flex h-14 items-center justify-between gap-2 px-3 sm:h-20 sm:gap-3 sm:px-5 ${app.color}`}>
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg sm:size-11 bg-white/18 backdrop-blur-sm transition group-hover:bg-white/28">
          <PortalIcon name={app.icon} className="size-5 sm:size-6" />
        </div>
        <span className="truncate font-mono text-[0.58rem] uppercase tracking-[0.12em] opacity-90 sm:text-[0.72rem] sm:tracking-[0.18em]">{app.tag}</span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:gap-2 sm:p-5">
        <h3 className="font-display text-base leading-tight font-extrabold sm:text-xl text-[color:var(--p-text)]">{app.title}</h3>
        <p className="line-clamp-3 flex-1 text-xs text-[color:var(--p-text-muted)] sm:line-clamp-none sm:text-sm">{app.description}</p>
        {note && !locked && (noteTone === "ok" ? (
          <p className="w-fit rounded-full bg-[#15803d] px-3 py-1 text-xs font-bold text-white shadow">● {note}</p>
        ) : (
          <p className="rounded bg-[color:var(--p-hint-bg)] px-2 py-1 text-xs font-semibold text-[color:var(--p-text)]">{note}</p>
        ))}
        <span className="font-mono text-[0.6rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)] sm:text-xs sm:tracking-[0.14em] group-hover:text-[color:var(--p-accent-strong)]">
          {locked ? (
            <>Locked<span className="hidden sm:inline"> · finish your profile</span></>
          ) : app.soon ? (
            <>Coming soon<span className="hidden sm:inline"> · Leads only</span></>
          ) : (
            <>Open<span className="hidden sm:inline"> {app.title}</span> →</>
          )}
        </span>
      </div>
    </Link>
  );
  const count = !locked && badge && badge > 0 ? badge : 0;
  // The action (a button), the badge and the Christmas snow cap sit over the tile but
  // outside the link, so it stays valid HTML. The snow cap shows only with decorations on.
  return (
    <div className="relative flex flex-col [&>a]:flex-1">
      {tile}
      <CardSnowCap />
      {count > 0 && (
        <span className="pointer-events-none absolute -right-2 -top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#dc2626] px-1.5 text-xs font-bold tabular-nums text-white shadow-md ring-2 ring-[color:var(--p-bg)] sm:h-7 sm:min-w-7 sm:text-sm"
          role="status" aria-label={`${count} waiting for you`}>
          {count > 99 ? "99+" : count}
        </span>
      )}
      {action && !locked && <div className="absolute bottom-3 right-3 z-10 sm:bottom-4 sm:right-4">{action}</div>}
    </div>
  );
}
