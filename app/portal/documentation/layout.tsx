import type { ReactNode } from "react";
import { requireMember } from "@/lib/auth";
import { DocsProvider } from "./_components/shell";

// Thin shell, like Tasks: this checks the member once, and each page loads its data in the browser from
// Supabase. What they may see and change is checked there (0084_documentation.sql).
export default async function DocumentationLayout({ children }: { children: ReactNode }) {
  await requireMember("/portal/documentation");
  return <DocsProvider>{children}</DocsProvider>;
}
