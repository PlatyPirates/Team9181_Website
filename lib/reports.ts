// The "Report" button: what a report holds. Shared by the form and /api/report.
export const REPORT_KINDS = [
  { key: "problem", label: "Something's broken", tag: "Problem" },
  { key: "change", label: "I'd like a change", tag: "Change" },
] as const;
export const REPORT_PRIORITIES = [
  { key: "low", label: "Low", hint: "Small or cosmetic" },
  { key: "normal", label: "Medium", hint: "Annoying, but I can work around it" },
  { key: "high", label: "High", hint: "I can't do what I need to" },
] as const;
export const MAX_SHOTS = 3;
/** Each picture, after the browser has shrunk it. Vercel takes 4.5 MB in one go. */
export const SHOT_KB = 900;
export const SHOT_LIMIT = 1_400_000;

/** Links in the page can open this from anywhere. */
export const OPEN_REPORT = "open-report";

export interface MyReport { id: string; title: string; at: string; /** Null: the task was deleted. */ kind: string | null; /** Only for people who can open the task. */ n: number | null }
export const reportState = (kind: string | null) =>
  ({ idea: "New", ready: "On the list", active: "In progress", blocked: "On hold", review: "Being checked", done: "Done" })[kind ?? ""] ?? "Closed";
