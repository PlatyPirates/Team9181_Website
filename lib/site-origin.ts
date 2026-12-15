import { headers } from "next/headers";

/**
 * The origin to put in links inside auth emails (confirm, reset, email change).
 *
 * On the production deployment this is always the public domain
 * (NEXT_PUBLIC_SITE_URL, default https://www.team9181.org), even if the visitor
 * came in through the *.vercel.app address, so emails never show the Vercel URL.
 * Preview and local dev use whatever address the visitor is on.
 */
export async function requestOrigin(): Promise<string> {
  if (process.env.VERCEL_ENV === "production") {
    return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "");
  }
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || /^\d/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * The URL the visitor used. Route handlers must build redirects from this, not from
 * req.url or req.nextUrl: behind a tunnel or proxy those hold the server's own address.
 */
export function publicUrl(req: Request): URL {
  const url = new URL(req.url);
  const first = (name: string) => req.headers.get(name)?.split(",")[0].trim();
  const host = first("x-forwarded-host") ?? first("host");
  const proto = first("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return host ? new URL(`${proto}://${host}${url.pathname}${url.search}`) : url;
}
