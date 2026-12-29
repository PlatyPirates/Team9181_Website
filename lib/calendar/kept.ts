// Small things the Calendar app keeps on the device (localStorage). All of it goes when someone signs out.
const P = "calendar-app:";

export function kept<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(P + key) ?? "null") as T | null; } catch { return null; }
}
export function keep(key: string, value: unknown) {
  const put = () => localStorage.setItem(P + key, JSON.stringify(value));
  try { put(); } catch { try { dropKept("out|"); put(); } catch { /* full, or a private window */ } }
}
export function dropKept(prefix = "") {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(P + prefix)) localStorage.removeItem(k); } catch { /* private window */ }
}
type Range = { from: number; to: number };
/** Who's out, for the few stretches looked at most recently. */
export function keepOut(from: number, to: number, data: unknown) {
  const list = (kept<Range[]>("ranges") ?? []).filter((r) => r.from !== from);
  for (const old of list.splice(3)) dropKept(`out|${old.from}`);
  keep("ranges", [{ from, to }, ...list]);
  keep(`out|${from}`, data);
}
export function keptOut<T>(from: number, to: number): (Range & { data: T }) | null {
  const r = (kept<Range[]>("ranges") ?? []).find((x) => x.from <= from && x.to >= to);
  const data = r && kept<T>(`out|${r.from}`);
  return r && data ? { ...r, data } : null;
}
