// QR target: team9181.org/here/ABC123. Turns the kiosk's rotating code into a
// 10-minute pass right away (so signing in first doesn't make it expire), then
// sends the phone to the check-in page. Signed-out phones go through login first.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { publicUrl } from "@/lib/site-origin";

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const sb = await createClient();
  const { data } = await sb.rpc("att_kiosk_pass", { p_code: code });
  const r = data as { ok?: boolean; pass?: string } | null;
  const url = publicUrl(req);
  url.search = "";
  url.pathname = r?.ok && r.pass ? `/portal/here/${r.pass}` : "/portal/here";
  if (!r?.ok) url.searchParams.set("expired", "1");
  return NextResponse.redirect(url);
}
