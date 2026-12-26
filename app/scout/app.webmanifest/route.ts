import { iconUrl } from "@/lib/scouting-icon";
import { getScoutIcon } from "@/lib/scouting-icon-server";
import standard from "../manifest.json";

/** What Android and Chrome read to install the scouting app. Only the icon can change. */
export async function GET() {
  const i = await getScoutIcon();
  const body = !i ? standard : {
    ...standard, background_color: i.background,
    icons: [
      { src: iconUrl(i, "icon-192"), sizes: "192x192", type: "image/png" },
      { src: iconUrl(i, "icon-512"), sizes: "512x512", type: "image/png" },
      { src: iconUrl(i, "maskable-512"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=0, must-revalidate" } });
}
