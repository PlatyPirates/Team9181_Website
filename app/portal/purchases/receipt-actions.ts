"use server";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getPurContext } from "@/lib/purchases-server";
import { countedTotal, payingFiles, sumReceipts, type Receipt } from "@/lib/receipts";
import { saveReceiptTotal, type ActionState } from "./actions";

const UUID = /^[0-9a-f-]{36}$/i;

async function member() {
  const me = await requireMember("/portal/purchases");
  const ctx = await getPurContext(me);
  if (!ctx.can("open_app")) throw new Error("You don't have permission to do that.");
  return { sb: await createClient() };
}

async function saveTotal(sb: Awaited<ReturnType<typeof createClient>>, requestId: string, total: number, boughtOn: string | null): Promise<ActionState> {
  const { data: req } = await sb.from("pur_requests").select("purchased_on").eq("id", requestId).maybeSingle();
  const fd = new FormData();
  fd.set("actual_total", String(total));
  fd.set("purchased_on", (boughtOn ?? req?.purchased_on ?? "") as string);
  return saveReceiptTotal(requestId, {}, fd);
}

/** Copy one receipt's total (without the items left out) and date into the request. The database checks it's the buyer's own. */
export async function applyReceiptTotal(requestId: string, fileId: string): Promise<ActionState> {
  if (!UUID.test(requestId) || !UUID.test(fileId)) return { error: "Receipt not found." };
  const { sb } = await member();
  const { data: f } = await sb.from("pur_files").select("id").eq("id", fileId).eq("request_id", requestId).maybeSingle();
  const { data: r } = f ? await sb.from("pur_receipts").select("*").eq("file_id", fileId).maybeSingle() : { data: null };
  const total = r && countedTotal(r as Receipt);
  if (total == null) return { error: "Receipt not found." };
  return saveTotal(sb, requestId, total, (r as Receipt).bought_on);
}

/** The same for all receipts on the request together: their sum, and the newest date. */
export async function applyAllReceipts(requestId: string): Promise<ActionState> {
  if (!UUID.test(requestId)) return { error: "Receipts not found." };
  const { sb } = await member();
  const { data: files } = await sb.from("pur_files").select("id, kind").eq("request_id", requestId);
  const paying = payingFiles((files ?? []) as { id: string; kind: string }[]);
  if (!paying.length) return { error: "Receipts not found." };
  const { data: read } = await sb.from("pur_receipts").select("*").in("file_id", paying.map((f) => f.id));
  const sum = sumReceipts(paying.map((f) => ((read ?? []) as Receipt[]).find((r) => r.file_id === f.id) ?? null));
  if (sum.unread) return { error: "One of the receipts has no total yet." };
  return saveTotal(sb, requestId, sum.total, sum.boughtOn);
}
