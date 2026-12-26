import { isIconFile } from "@/lib/scouting-icon";
import { readIconFile } from "@/lib/scouting-icon-server";

/** The picked Home Screen icon. Its address changes with every new pick, so each one is only fetched once. */
export async function GET(_req: Request, { params }: { params: Promise<{ v: string; file: string }> }) {
  const name = (await params).file.replace(/\.png$/, "");
  const png = isIconFile(name) ? await readIconFile(name) : null;
  if (!png) return new Response("Not found", { status: 404 });
  return new Response(png, { headers: { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" } });
}
