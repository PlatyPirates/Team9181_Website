// "Look now": one short turn of the Drive check. The page calls it again while there's more to read.
import { NextResponse } from "next/server";
import { syncDocs } from "@/lib/docs-drive";
import { createClient } from "@/utils/supabase/server";

export const maxDuration = 60;

export async function POST() {
  const { data } = await (await createClient()).rpc("doc_can", { want: "folders" });
  if (data !== true) return NextResponse.json({ error: "Only Leads can do that." }, { status: 403 });
  return NextResponse.json(await syncDocs(15_000), { headers: { "Cache-Control": "no-store" } });
}
