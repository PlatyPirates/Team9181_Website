// Folder picker: list the team Drive's Shared drives, or the subfolders of one folder.
// For Leads with Settings, people who create events, and an event's organizers.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { listDrives, listFolders } from "@/lib/events-drive";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const parent = q.get("parent") ?? "";
  const event = q.get("event") ?? "";
  const sb = await createClient();
  const [{ data: st }, { data: cr }, { data: mg }] = await Promise.all([
    sb.rpc("evt_can", { want: "settings" }),
    sb.rpc("evt_can", { want: "create" }),
    /^[0-9a-f-]{36}$/i.test(event) ? sb.rpc("evt_manages", { e: event }) : Promise.resolve({ data: false }),
  ]);
  if (st !== true && cr !== true && mg !== true) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (parent && !/^[\w-]{4,100}$/.test(parent)) return NextResponse.json({ error: "bad folder" }, { status: 400 });
  try {
    const folders = parent ? await listFolders(parent) : await listDrives();
    return NextResponse.json({ folders }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read Google Drive." }, { status: 502 });
  }
}
