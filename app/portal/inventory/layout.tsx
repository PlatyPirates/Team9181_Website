import type { ReactNode } from "react";
import { requireMember } from "@/lib/auth";
import { InvProvider } from "./_components/shell";

// Inventory pages are thin shells: this layout checks the member once (it stays mounted while
// moving between Inventory pages), and each page loads its data in the browser from Supabase.
// The member check reads cookies and the database on every request, so navigating here can't be
// instant. /portal's own `instant = false` covers only that layout, not this one.
export const instant = false;

export default async function InventoryLayout({ children }: { children: ReactNode }) {
  await requireMember("/portal/inventory");
  return <InvProvider>{children}</InvProvider>;
}
