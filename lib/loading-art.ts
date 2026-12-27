// The picture on the portal's loading screen (migration 0100). Leads change it in Settings > App settings > Website.
// It always lives in Supabase's public "portal-look" bucket, also when other uploads move to the NAS: it's one small
// file that has to show before anyone is signed in.
import { asset } from "@/lib/asset";

export const LOADING_BUCKET = "portal-look";
export const LOADING_MAX_MB = 5;
export type LoadingSize = "small" | "medium" | "large";
export const LOADING_SIZES: { key: LoadingSize; label: string; px: number }[] = [
  { key: "small", label: "Small", px: 96 }, { key: "medium", label: "Medium", px: 160 }, { key: "large", label: "Large", px: 260 },
];
/** What can be uploaded, and the ending its file gets. */
export const LOADING_TYPES: Record<string, string> = {
  "image/gif": "gif", "image/webp": "webp", "image/png": "png", "image/apng": "png", "image/jpeg": "jpg", "image/svg+xml": "svg", "image/avif": "avif",
  "video/mp4": "mp4", "video/webm": "webm",
};
export const LOADING_PATH = /^[0-9a-f-]{36}\.(gif|webp|png|jpg|svg|avif|mp4|webm)$/;

export interface LoadingArt { src: string; video: boolean; px: number; sway: boolean }
export interface LoadingSetting { path: string | null; size: LoadingSize; sway: boolean }

export const MASCOT: LoadingArt = { src: asset("/platypus_9181.svg"), video: false, px: 96, sway: true };
export const DEFAULT_LOADING: LoadingSetting = { path: null, size: "medium", sway: true };

export function loadingArt(s: LoadingSetting): LoadingArt {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  if (!s.path || !url) return MASCOT;
  return {
    src: `${url}/storage/v1/object/public/${LOADING_BUCKET}/${s.path}`, video: /\.(mp4|webm)$/.test(s.path),
    px: LOADING_SIZES.find((x) => x.key === s.size)?.px ?? 160, sway: s.sway,
  };
}
