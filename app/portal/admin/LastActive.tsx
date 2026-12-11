import { createClient } from "@/utils/supabase/server";

interface Row {
  id: string; full_name: string | null; username: string; role: string; status: string;
  last_sign_in_at: string | null; last_active_at: string | null; open_sessions: number;
}

function ago(iso: string | null): string {
  if (!iso) return "never";
  const t = new Date(iso);
  return t.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Lead-only table: when each member last signed in and was last active (Supabase sign-in records). */
export default async function LastActive() {
  const sb = await createClient();
  const { data, error } = await sb.rpc("member_last_active");
  if (error) {
    return <p className="text-sm text-[color:var(--p-text-muted)]">Run migration 0036_last_active.sql in Supabase to see this.</p>;
  }
  const rows = (data ?? []) as Row[];
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-xs text-[color:var(--p-text-muted)]">
        &ldquo;Last active&rdquo; updates about once an hour while someone has the portal open. &ldquo;Signed-in devices&rdquo;
        counts browsers that are still signed in (people stay signed in until they sign out).
      </p>
      <table className="w-full text-left text-sm">
        <thead className="text-[color:var(--p-text-muted)]">
          <tr><th className="py-1 pr-3">Member</th><th className="py-1 pr-3">Role</th><th className="py-1 pr-3">Last active (CT)</th><th className="py-1 pr-3">Last sign-in</th><th className="py-1">Signed-in devices</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-[color:var(--p-border)]">
              <td className="py-1.5 pr-3 text-[color:var(--p-text)]">{r.full_name || r.username}{r.status === "pending" ? " (pending)" : ""}</td>
              <td className="py-1.5 pr-3">{r.role}</td>
              <td className="py-1.5 pr-3">{ago(r.last_active_at)}</td>
              <td className="py-1.5 pr-3">{ago(r.last_sign_in_at)}</td>
              <td className="py-1.5">{r.open_sessions}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
