import { COHORTS } from "@/lib/training";

export interface AssignmentRow {
  id: string; module_id: string | null; track_id: string | null;
  audience_kind: "member" | "subteam" | "cohort" | "everyone"; audience_value: string | null;
  priority: "required" | "recommended"; due_on: string | null; note: string | null;
  assigned_by: string | null; created_at: string; archived_at: string | null;
}

export function audienceText(a: Pick<AssignmentRow, "audience_kind" | "audience_value">, names: Record<string, string>) {
  switch (a.audience_kind) {
    case "member": return names[a.audience_value ?? ""] ?? "One person";
    case "subteam": return `${a.audience_value} subteam`;
    case "cohort": return COHORTS.find((c) => c.value === a.audience_value)?.label.replace(/ \(.*\)$/, "") ?? "A group";
    default: return "Everyone (students and mentors)";
  }
}
