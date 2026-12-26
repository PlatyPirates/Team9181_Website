// The team Drive's folders, for choosing what Documentation shows and where copies go.
import { NextResponse, type NextRequest } from "next/server";
import { listDrives, listFolders } from "@/lib/events-drive";
import { createClient } from "@/utils/supabase/server";

export async function GET(req: NextRequest) {
  const parent = req.nextUrl.searchParams.get("parent") ?? "";
  const { data } = await (await createClient()).rpc("doc_can", { want: "folders" });
  if (data !== true) return NextResponse.json({ error: "Only Leads can do that." }, { status: 403 });
  if (parent && !/^[\w-]{4,100}$/.test(parent)) return NextResponse.json({ error: "Unknown folder." }, { status: 400 });
  try {
    return NextResponse.json({ folders: parent ? await listFolders(parent) : await listDrives() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read Google Drive." }, { status: 502 });
  }
}
