import type { ReactNode } from "react";
import { requireMember } from "@/lib/auth";
import { ScoutingProvider } from "./_components/shell";

// Thin shell, like Tasks: this checks the member once, and each page loads its data in the browser from
// Supabase. What they may see and change is checked there (0075_scouting.sql).
export default async function ScoutingLayout({ children }: { children: ReactNode }) {
  await requireMember("/portal/scouting");
  return <ScoutingProvider>{children}</ScoutingProvider>;
}
