import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { driveRow, syncGrants, type Grants } from "@/lib/events-drive";

// Team Events prep docs: templates and the Drive sharing sync.

export interface PrepTemplate { key: string; label: string; kind: "doc" | "sheet" | "slides" | "folder"; about: string; content?: string }

const h = (title: string, parts: [string, string][]) =>
  `<html><body><h1>${title}</h1>${parts.map(([t, p]) => `<h2>${t}</h2><p>${p}</p>`).join("")}</body></html>`;

export const PREP_TEMPLATES: PrepTemplate[] = [
  {
    key: "brainstorm", label: "Brainstorm", kind: "doc", about: "Goals, ideas, and open questions",
    content: h("Brainstorm", [
      ["Why are we doing this?", "What should this event do for the team and for the people we reach?"],
      ["Ideas", "Anything goes at first. Star the ones worth trying."],
      ["Who it's for", "Audience, how many people, ages."],
      ["Questions to answer", ""],
      ["Next steps", "Who does what by when."],
    ]),
  },
  {
    key: "research", label: "Research", kind: "doc", about: "Venue, contacts, rules, costs, notes from past years",
    content: h("Research", [
      ["Venue and logistics", "Address, parking, power, tables, Wi-Fi, load-in time."],
      ["Contacts", "Name, role, phone, email."],
      ["Rules and permissions", "Forms, insurance, school approval, photo rules."],
      ["Costs", "What it will cost and who pays."],
      ["Lessons from past years", "What worked, what didn't."],
      ["Sources and links", ""],
    ]),
  },
  {
    key: "timeline", label: "Timeline", kind: "sheet", about: "Tasks, owners and due dates",
    content: [
      "When,Task,Owner,Due date,Status,Notes",
      "6 weeks before,Pick the date and book the place,,,Not started,",
      "5 weeks before,Set the budget and get it approved,,,Not started,",
      "4 weeks before,Open sign-ups and invite people,,,Not started,",
      "3 weeks before,Order supplies and swag,,,Not started,",
      "2 weeks before,Plan activities and who runs each,,,Not started,",
      "1 week before,Confirm volunteers and transportation,,,Not started,",
      "Day before,Pack and load the robot and supplies,,,Not started,",
      "Day of,Set up / run / clean up,,,Not started,",
      "After,Wrap-up: numbers / photos / thank-yous,,,Not started,",
    ].join("\r\n"),
  },
  {
    key: "budget", label: "Budget", kind: "sheet", about: "Planned and actual costs",
    content: ["Item,Category,Planned cost,Actual cost,Paid by,Receipt?,Notes", ",,,,,,", ",,,,,,", "Total,,,,,,"].join("\r\n"),
  },
  { key: "slides", label: "Slides", kind: "slides", about: "Pitch, presentation or display" },
  { key: "media", label: "Media folder", kind: "folder", about: "Logos, flyers, graphics and other files to share" },
  { key: "blank_doc", label: "Blank Doc", kind: "doc", about: "", content: "<html><body></body></html>" },
  { key: "blank_sheet", label: "Blank Sheet", kind: "sheet", about: "", content: "" },
];

/** Write-ups made after the event (wrap-up page). */
export const AFTER_TEMPLATES: PrepTemplate[] = [
  {
    key: "recap", label: "Write-up", kind: "doc", about: "The story of the event, for the blog, awards and sponsors",
    content: h("Write-up", [
      ["What happened", "Who came, what we did, the best moments."],
      ["Why it mattered", "What it did for the people we reached and for the team."],
      ["Quotes", "Ask first, and say who said it."],
      ["Photos to use", "Only ones marked OK to share."],
      ["Thank-yous", "Hosts, sponsors, volunteers."],
    ]),
  },
  {
    key: "lessons", label: "Lessons learned", kind: "doc", about: "What to keep and what to change next time",
    content: h("Lessons learned", [
      ["What worked", ""],
      ["What didn't", ""],
      ["What to do differently next time", ""],
      ["Numbers", "Cost, turnout, how much food or swag we used."],
    ]),
  },
  { key: "after_slides", label: "Slides", kind: "slides", about: "Photo recap or presentation" },
  { key: "after_doc", label: "Blank Doc", kind: "doc", about: "", content: "<html><body></body></html>" },
];

/** Share one doc's Drive file with exactly the people the portal lets see it. */
export async function syncDoc(id: string): Promise<{ shared: number; failed: number }> {
  const admin = createAdminClient();
  const { data: d } = await admin.from("evt_docs").select("id, drive_file_id, shared_with").eq("id", id).maybeSingle();
  if (!d) return { shared: 0, failed: 0 };
  if (!d.drive_file_id) {
    await admin.from("evt_docs").update({ needs_sync: false, synced_at: new Date().toISOString(), share_errors: [] }).eq("id", id);
    return { shared: 0, failed: 0 };
  }
  const [{ data: people }, row] = await Promise.all([admin.rpc("evt_doc_audience", { d: id }), driveRow()]);
  const team = row?.google_email?.toLowerCase() ?? null;
  const want = new Map<string, "reader" | "writer">();
  const nameOf = new Map<string, string>();
  for (const p of (people ?? []) as { member_id: string; email: string | null; google_email: string | null; can_edit: boolean }[]) {
    const email = (p.google_email || p.email || "").trim().toLowerCase();
    if (!email || email === team) continue;
    if (want.get(email) !== "writer") want.set(email, p.can_edit ? "writer" : "reader");
    nameOf.set(email, p.member_id);
  }
  const { grants, failed } = await syncGrants(d.drive_file_id as string, want, (d.shared_with ?? {}) as Grants);
  let named: { email: string; error: string; name?: string }[] = failed;
  if (failed.length) {
    const ids = failed.map((f) => nameOf.get(f.email)).filter(Boolean) as string[];
    const { data: ps } = ids.length ? await admin.from("profiles").select("id, full_name, username").in("id", ids) : { data: [] };
    const nm = new Map((ps ?? []).map((p) => [p.id as string, ((p.full_name as string) || (p.username as string)) as string]));
    named = failed.map((f) => ({ ...f, name: nm.get(nameOf.get(f.email) ?? "") ?? f.email, error: shortError(f.error) }));
  }
  await admin.from("evt_docs").update({
    shared_with: grants, share_errors: named, needs_sync: false, synced_at: new Date().toISOString(),
  }).eq("id", id);
  return { shared: Object.keys(grants).length, failed: failed.length };
}

function shortError(e: string): string {
  if (/notif|not.*google account|invalid.*email|no google/i.test(e)) return "That email doesn't have a Google account.";
  if (/sharing|outside|domain|policy/i.test(e)) return "The Shared drive's settings don't allow sharing with this person.";
  return e.slice(0, 200);
}

/** Background job: sync docs whose audience changed (signed up, organizers, people picked). */
export async function syncDueDocs(limit = 25): Promise<number> {
  const admin = createAdminClient();
  const { data: row } = await admin.from("evt_drive").select("refresh_token_enc").eq("id", true).maybeSingle();
  if (!row?.refresh_token_enc) return 0;
  const { data } = await admin.from("evt_docs").select("id").eq("needs_sync", true).not("drive_file_id", "is", null).order("updated_at").limit(limit);
  let n = 0;
  for (const d of data ?? []) {
    try {
      await syncDoc(d.id as string);
      n++;
    } catch {
      break; // Drive is down or disconnected: try again next run.
    }
  }
  return n;
}
