// Nudges the server to look for new scores and schedule changes. Any open Competition page or pit screen does it during
// the event, and the server only asks The Blue Alliance once every 2 minutes however many there are.
export function pingOfficial(e: { code?: string | null; starts?: string | null; ends?: string | null } | null | undefined) {
  if (!e?.code || !e.starts || document.visibilityState !== "visible" || !navigator.onLine) return;
  const day = 864e5, from = new Date(`${e.starts}T00:00`).getTime() - day, to = new Date(`${e.ends ?? e.starts}T00:00`).getTime() + 2 * day;
  if (Date.now() < from || Date.now() > to) return;
  // No cookies, so the shared copy at the edge can answer.
  fetch("/api/scouting/official", { credentials: "omit" }).catch(() => {});
}
