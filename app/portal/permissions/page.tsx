import { redirect } from "next/navigation";

// Permissions moved into Settings (2026-12-26). Old links and bookmarks still land in the right place.
export default function Page() {
  redirect("/portal/settings/permissions");
}
