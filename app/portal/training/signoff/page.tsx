import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { peopleNames, publishedContent, requireTrn, signPaths, type ClaimRow } from "@/lib/training-server";
import { shortDate, type Block } from "@/lib/training";
import { Empty, PageHead, faint, muted, sectionTitle } from "../_components/ui";
import { TrnNav } from "../_components/nav";
import SignoffList, { type QueueItem } from "./SignoffList";

export const metadata: Metadata = { title: "Sign-off · Training" };

export default async function SignoffPage() {
  const ctx = await requireTrn("/portal/training/signoff", "signoff");
  const sb = await createClient();
  const [{ data: q }, { data: recent }] = await Promise.all([
    sb.rpc("trn_signoff_queue"),
    sb.from("trn_task_claims").select("*").eq("decided_by", ctx.me.id).order("decided_at", { ascending: false }).limit(15),
  ]);
  const queue = (q ?? []) as Pick<ClaimRow, "id" | "member_id" | "module_id" | "block_id" | "note" | "evidence_path" | "claimed_at">[];
  const done = (recent ?? []) as ClaimRow[];
  const modIds = Array.from(new Set([...queue, ...done].map((c) => c.module_id)));
  const [{ data: mods }, contents, names, urls] = await Promise.all([
    modIds.length ? sb.from("trn_modules").select("id, title, slug").in("id", modIds) : Promise.resolve({ data: [] }),
    Promise.all(modIds.map(async (id) => [id, await publishedContent(sb, id)] as const)),
    peopleNames(sb, [...queue, ...done].map((c) => c.member_id)),
    signPaths(sb, queue.map((c) => c.evidence_path).filter(Boolean) as string[]),
  ]);
  const modById = new Map((mods ?? []).map((m) => [m.id as string, m as { id: string; title: string; slug: string }]));
  const blocks = new Map<string, Extract<Block, { type: "task" }>>();
  for (const [id, c] of contents) for (const s of c?.content.sections ?? []) for (const b of s.blocks) if (b.type === "task") blocks.set(`${id}:${b.id}`, b);

  const items: QueueItem[] = queue.map((c) => ({
    id: c.id,
    learner: names[c.member_id] ?? "Member",
    learnerId: c.member_id,
    module: modById.get(c.module_id)?.title ?? "Module",
    moduleSlug: modById.get(c.module_id)?.slug ?? "",
    task: blocks.get(`${c.module_id}:${c.block_id}`)?.title || "Hands-on task",
    instructions: blocks.get(`${c.module_id}:${c.block_id}`)?.instructions ?? null,
    note: c.note,
    evidenceUrl: c.evidence_path ? urls[c.evidence_path] ?? null : null,
    claimedAt: c.claimed_at,
  }));

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="TRN · Sign-off" title="Hands-on sign-off">
        Learners in your areas and subteams who asked you to confirm a hands-on task. Check their work (in person or from the photo),
        then sign it off or send it back with what to fix.
      </PageHead>
      <TrnNav active="signoff" ctx={ctx} />
      <div className="mt-6">
        {items.length ? <SignoffList items={items} /> : <Empty>Nothing waiting for you. 🎉</Empty>}
      </div>
      <p className={`mt-3 text-xs ${faint}`}>To sign off someone who showed you in person without asking here, open their page under Progress.</p>

      {done.length > 0 && (
        <section className="mt-10">
          <h2 className={sectionTitle}>Recently handled by you</h2>
          <ul className="mt-3 grid gap-1 text-sm">
            {done.map((c) => (
              <li key={c.id} className={muted}>
                <b className="text-[color:var(--p-text)]">{names[c.member_id] ?? "Member"}</b> · {blocks.get(`${c.module_id}:${c.block_id}`)?.title || "Hands-on task"} in {modById.get(c.module_id)?.title ?? "a module"} ·{" "}
                {c.status === "approved" ? "signed off" : "sent back"} {shortDate(c.decided_at)}
                {c.decision_note ? <span className={faint}> · “{c.decision_note}”</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
