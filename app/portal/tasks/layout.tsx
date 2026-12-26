import type { ReactNode } from "react";
import { requireMember } from "@/lib/auth";
import { TasksProvider } from "./_components/shell";

// Thin shell, like Inventory: this checks the member once, and each page loads its data in the
// browser from Supabase. What they may see and change is checked there (0066_tasks.sql).
// The member check reads cookies and the database on every request, so navigating here can't be
// instant. /portal's own `instant = false` covers only that layout, not this one.
export const instant = false;

export default async function TasksLayout({ children }: { children: ReactNode }) {
  const me = await requireMember("/portal/tasks");
  return <TasksProvider uid={me.id}>{children}</TasksProvider>;
}
