import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { formData, loadLines, loadLinkedParts, loadRequest, requirePur, waitingCounts } from "@/lib/purchases-server";
import { canEdit, editLabel, ref } from "@/lib/purchases";
import { RequestForm } from "../../_components/client";
import PurPage from "../../_components/PurPage";

export const metadata: Metadata = { title: "Edit request · Purchases" };

export default async function EditRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePur(`/portal/purchases/${id}/edit`);
  const sb = await createClient();
  const r = await loadRequest(sb, id);
  if (!r) notFound();
  if (!canEdit(r, ctx.me)) redirect(`/portal/purchases/${id}`);
  const [data, lines, waiting] = await Promise.all([formData(ctx, sb, r.season ?? ctx.currentSeason), loadLines(sb, [id]), waitingCounts()]);
  const linkedParts = await loadLinkedParts(sb, lines);
  return (
    <PurPage active="home" body="max-w-[1400px]" ctx={ctx} waiting={waiting} over={`BUY · ${ref(r.num)}`} title={`${editLabel(r)}: ${r.title}`}>
      <div className="mt-6"><RequestForm key={r.updated_at} {...data} request={r} lines={lines} linkedParts={linkedParts} canSubmit={data.canSubmit || r.status !== "draft"} /></div>
    </PurPage>
  );
}
