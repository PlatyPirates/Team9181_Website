"use server";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getPurContext } from "@/lib/purchases-server";
import { saveReceiptTotal, type ActionState } from "./actions";

const UUID = /^[0-9a-f-]{36}$/i;

async function member() {
  const me = await requireMember("/portal/purchases");
  const ctx = await getPurContext(me);
  if (!ctx.can("open_app")) throw new Error("You don't have permission to do that.");
  return { sb: await createClient() };
}

/** Copy the receipt's total and date into the request. The database checks it's the buyer's own. */
export async function applyReceiptTotal(requestId: string, fileId: string): Promise<ActionState> {
  if (!UUID.test(requestId) || !UUID.test(fileId)) return { error: "Receipt not found." };
  const { sb } = await member();
  const { data: f } = await sb.from("pur_files").select("id").eq("id", fileId).eq("request_id", requestId).maybeSingle();
  const { data: r } = f ? await sb.from("pur_receipts").select("total, bought_on").eq("file_id", fileId).maybeSingle() : { data: null };
  if (!r || r.total == null) return { error: "Receipt not found." };
  const { data: req } = await sb.from("pur_requests").select("purchased_on").eq("id", requestId).maybeSingle();
  const fd = new FormData();
  fd.set("actual_total", String(r.total));
  fd.set("purchased_on", (r.bought_on ?? req?.purchased_on ?? "") as string);
  return saveReceiptTotal(requestId, {}, fd);
}
