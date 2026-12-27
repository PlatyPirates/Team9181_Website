import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Next 16 renamed middleware to "proxy".
 *
 * Two jobs:
 *   1. Refresh the Supabase session cookie on every request.
 *   2. Bounce signed-out visitors away from /portal/* (except the public
 *      auth routes) toward /portal/login.
 *
 * This is a cheap first check only. Each portal page re-verifies the user
 * on the server (lib/auth.ts), and the database enforces access via RLS.
 */
const AUTH_ROUTES = ["/portal/login", "/portal/signup", "/portal/forgot-password", "/portal/reset-password"];

function isAuthRoute(pathname: string) {
  return AUTH_ROUTES.includes(pathname) || pathname.startsWith("/portal/signup/") || pathname.startsWith("/portal/auth");
}

/** Supabase keeps the session in sb-<project>-auth-token cookies (sometimes split into .0, .1). */
function hasSessionCookie(request: NextRequest) {
  return request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Visitors with no session cookie (almost all public-site traffic) skip the
  // Supabase round trip entirely. Signed-out portal visits go straight to login.
  if (!hasSessionCookie(request)) {
    if (pathname.startsWith("/portal") && !isAuthRoute(pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = "/portal/login";
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Must be called to refresh the session cookie. getClaims checks the JWT
  // locally when the project uses signing keys (no network call), and falls
  // back to the Auth server otherwise. Pages still verify with getUser().
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ?? null;

  if (pathname.startsWith("/portal") && !isAuthRoute(pathname) && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/portal/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Run on everything except static assets and the API routes that never
     * use the visitor's session (cron, public calendar feeds, form intake,
     * personal .ics links, match-day times). Keep it light — this hits every other request.
     */
    "/((?!_next/static|_next/image|favicon.ico|api/calendar/cron|api/calendar/public|api/calendar/ics|api/recruiting/intake|api/scouting/live|api/scouting/official|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|txt|xml|webmanifest|woff2?|ttf|pdf|mp4|webm)$).*)",
  ],
};
