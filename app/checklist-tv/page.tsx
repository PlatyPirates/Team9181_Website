import type { Metadata } from "next";
import { screenMetadata } from "@/lib/site-icon-server";
import { ChecklistTv } from "./ChecklistTv";

// The buildspace projector: checklists in large type, read only. Like /tv, the page is a static shell and the
// screen holds a token from pairing (Checklists > Admin > Buildspace screen). /checklist-tv?list=<id> shows one
// list to someone signed in.
export async function generateMetadata(): Promise<Metadata> {
  return { ...(await screenMetadata("tasks-tv", "/checklist-tv", "Checklists TV")), title: "Buildspace screen · Checklists", robots: { index: false } };
}

export default function ChecklistTvPage() {
  return <ChecklistTv />;
}
