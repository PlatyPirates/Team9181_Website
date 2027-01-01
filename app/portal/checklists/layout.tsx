import type { ReactNode } from "react";
import { requireMember } from "@/lib/auth";
import { ChecklistsProvider } from "./_components/shell";

// Thin shell, like Tasks: this checks the member once, and each page loads its data in the browser from
// Supabase. What they may see and change is checked there (0124_checklists.sql).
// The member check reads cookies and the database on every request, so navigating here can't be instant.
export const instant = false;

export default async function ChecklistsLayout({ children }: { children: ReactNode }) {
  const me = await requireMember("/portal/checklists");
  return <ChecklistsProvider uid={me.id}>{children}</ChecklistsProvider>;
}
