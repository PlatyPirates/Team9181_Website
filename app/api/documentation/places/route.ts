// Folders a page's own folder can go in. People who run the folders see all of the team Drive. Others only see the
// folders Documentation shows them, so this never gives away the name of a private one.
import { NextResponse, type NextRequest } from "next/server";
import { listDrives, listFolders } from "@/lib/events-drive";
import { createClient } from "@/utils/supabase/server";

export async function GET(req: NextRequest) {
  const parent = req.nextUrl.searchParams.get("parent") ?? "", sb = await createClient();
  const [{ data: place }, { data: all }] = await Promise.all([sb.rpc("doc_can", { want: "place" }), sb.rpc("doc_can", { want: "folders" })]);
  if (place !== true) return NextResponse.json({ error: "You don't have permission to pick folders." }, { status: 403 });
  if (parent && !/^[\w-]{4,100}$/.test(parent)) return NextResponse.json({ error: "Unknown folder." }, { status: 400 });
  try {
    let folders;
    if (all === true) folders = parent ? await listFolders(parent) : await listDrives();
    else {
      const { data, error } = await sb.rpc("doc_places", { p_parent: parent || null });
      if (error) throw new Error(error.message);
      folders = data;
    }
    return NextResponse.json({ folders }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read Google Drive." }, { status: 502 });
  }
}
