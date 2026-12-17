import { redirect } from "next/navigation";

// Service / Outreach became Team Events.
export default function Page() {
  redirect("/portal/events");
}
