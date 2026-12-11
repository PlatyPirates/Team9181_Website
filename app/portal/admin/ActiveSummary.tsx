import { createClient } from "@/utils/supabase/server";
import RefreshButton from "./RefreshButton";

interface Row {
  id: string; full_name: string | null; username: string; role: string; status: string;
  last_active_at: string | null; open_sessions: number;
}

// Supabase refreshes a signed-in tab's session about once an hour, so "active in the
// past hour" allows a few extra minutes for that refresh to land.
const WINDOW_MS = 65 * 60 * 1000;

/** Current time, read once per render of the server component. */
function nowMs() {
  return Date.now();
}

function since(iso: string, now: number) {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  return min < 1 ? "just now" : `${min} min ago`;
}

/**
 * Signed-in count and who was active in the past hour. One database read when Admin
 * opens or when a Lead presses Refresh; nothing runs in the background.
 */
export default async function ActiveSummary() {
  const sb = await createClient();
  const { data, error } = await sb.rpc("member_last_active");
  if (error) return null;
  const rows = (data ?? []) as Row[];
  const now = nowMs();
  const signedIn = rows.filter((r) => r.open_sessions > 0);
  const recent = rows.filter((r) => r.last_active_at && now - new Date(r.last_active_at).getTime() <= WINDOW_MS);
  const checked = new Date(now).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });

  return (
    <div className="portal-surface mb-4 rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4 text-[color:var(--p-text)]">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div><span className="font-display text-2xl font-extrabold">{signedIn.length}</span> <span className="text-sm text-[color:var(--p-text-muted)]">signed in</span></div>
        <div><span className="font-display text-2xl font-extrabold">{recent.length}</span> <span className="text-sm text-[color:var(--p-text-muted)]">active in the past hour</span></div>
        <div className="ml-auto flex items-center gap-3 text-xs text-[color:var(--p-text-muted)]">
          Checked {checked} CT
          <RefreshButton />
        </div>
      </div>
      {recent.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2 text-sm">
          {recent.map((r) => (
            <li key={r.id} className="rounded-full border border-[color:var(--p-border)] px-3 py-1">
              <b>{r.full_name || r.username}</b>{" "}
              <span className="text-[color:var(--p-text-muted)]">· {r.role} · {since(r.last_active_at!, now)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-[color:var(--p-text-muted)]">Nobody has been active in the past hour.</p>
      )}
      <p className="mt-2 text-xs text-[color:var(--p-text-faint)]">
        &ldquo;Signed in&rdquo; counts members with at least one browser still signed in. Activity times can lag up to an hour.
      </p>
    </div>
  );
}
