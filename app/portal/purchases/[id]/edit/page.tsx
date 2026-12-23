import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { formData, loadLines, loadLinkedParts, loadRequest, requirePur, waitingCounts } from "@/lib/purchases-server";
import { ref } from "@/lib/purchases";
import { RequestForm } from "../../_components/client";
import { PageHead, PurNav } from "../../_components/ui";

export const metadata: Metadata = { title: "Edit request · Purchases" };

export default async function EditRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePur(`/portal/purchases/${id}/edit`);
  const sb = await createClient();
  const r = await loadRequest(sb, id);
  if (!r) notFound();
  if (r.requested_by !== ctx.me.id || !["draft", "submitted"].includes(r.status)) redirect(`/portal/purchases/${id}`);
  const [data, lines, waiting] = await Promise.all([formData(ctx, sb, r.season ?? ctx.currentSeason), loadLines(sb, [id]), waitingCounts()]);
  const linkedParts = await loadLinkedParts(sb, lines);
  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText={`BUY · ${ref(r.num)}`} title={`Edit: ${r.title}`} />
      <PurNav active="home" can={ctx.can} waiting={waiting} />
      <div className="mt-6"><RequestForm {...data} request={r} lines={lines} linkedParts={linkedParts} canSubmit={data.canSubmit || r.status === "submitted"} /></div>
    </main>
  );
}
