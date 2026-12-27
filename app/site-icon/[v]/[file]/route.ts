import { iconFromFile } from "@/lib/site-icon";
import { readSiteIconFile } from "@/lib/site-icon-server";

/** An icon a Lead picked. Its address changes with every save, so each one is only fetched once. */
export async function GET(_req: Request, { params }: { params: Promise<{ v: string; file: string }> }) {
  const f = iconFromFile((await params).file);
  const png = f && (await readSiteIconFile(f.app, f.name));
  if (!png) return new Response("Not found", { status: 404 });
  return new Response(png, { headers: { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" } });
}
