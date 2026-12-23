// Impact log CSV (export permission).
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { loadImpact, seasonRange } from "@/lib/events-impact";

const cell = (v: unknown) => {
  const s = v == null ? "" : Array.isArray(v) ? v.join("; ") : String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: NextRequest) {
  const sb = await createClient();
  const { data: ok } = await sb.rpc("evt_can", { want: "export" });
  if (ok !== true) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const season = seasonRange(req.nextUrl.searchParams.get("year"));
  const { events } = await loadImpact(season.from, season.to);
  const { data: types } = await sb.from("evt_types").select("key, name, hour_type");
  const t = new Map((types ?? []).map((x) => [x.key as string, x]));
  const rows = [
    ["Date", "Event", "Type", "Hour type", "Crew checked in", "Crew hours", "People reached", "Estimate", "Audience", "Partners", "What happened"],
    ...events.map((e) => [
      new Date(e.starts_at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }), e.title, t.get(e.type_key)?.name ?? e.type_key,
      e.hours_as ?? t.get(e.type_key)?.hour_type ?? "", e.crew, e.hours, e.reached ?? "", e.reached_estimate ? "yes" : "", e.audience ?? [], e.partners ?? "", e.outcome ?? "",
    ]),
  ];
  const csv = rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="team-events-impact-${season.label}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
