// Date ranges for People and Metrics (?range=season|30|90|year or ?from=&to=).
import { addDays, todayYmd, type Season } from "@/lib/attendance";

export function pickRange(q: { range?: string; from?: string; to?: string }, season: Season | null) {
  const today = todayYmd();
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (q.from && ymd.test(q.from)) return { key: "custom", from: q.from, to: q.to && ymd.test(q.to) ? q.to : today, label: `${q.from} to ${q.to || today}` };
  if (q.range === "30") return { key: "30", from: addDays(today, -29), to: today, label: "Last 30 days" };
  if (q.range === "90") return { key: "90", from: addDays(today, -89), to: today, label: "Last 90 days" };
  if (q.range === "year") return { key: "year", from: addDays(today, -364), to: today, label: "Last 12 months" };
  const from = season?.starts_on ?? addDays(today, -89);
  const to = season?.ends_on && season.ends_on < today ? season.ends_on : today;
  return { key: "season", from, to, label: season ? season.name : "Last 90 days" };
}

export const RANGES = [
  { key: "season", label: "Season" }, { key: "30", label: "30 days" }, { key: "90", label: "90 days" }, { key: "year", label: "12 months" },
];
