// QR target: team9181.org/d/ABC123, the short address on a doc's label. The doc's own page checks who may see it.
import { NextResponse, type NextRequest } from "next/server";
import { publicUrl } from "@/lib/site-origin";

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const url = publicUrl(req);
  url.search = "";
  url.pathname = `/portal/documentation/d/${encodeURIComponent(code)}`;
  return NextResponse.redirect(url);
}
