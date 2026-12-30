"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";

// The header's Sign In / "Signed in as" button. It is filled in by the browser
// (session read from the cookie, name from Supabase directly), so public pages
// stay fully static and a visit costs no Vercel function time.
//
// Plain links on purpose: an iPhone keeps the install file of the first page it loaded, so
// going to the portal without a full page load made Add to Home Screen save the public site.

type Who = { name: string; href: string };
const CACHE_KEY = "site-header-account";

export function HeaderAccountFallback() {
  return (
    <a
      href="/portal/login"
      className="rounded border border-gold bg-transparent px-3 py-2 text-[0.9rem] font-semibold text-gold-light no-underline hover:bg-gold hover:text-maroon-deep"
    >
      Sign In
    </a>
  );
}

function hasSessionCookie() {
  return document.cookie.split(";").some((c) => {
    const name = c.trim().split("=")[0] ?? "";
    return name.startsWith("sb-") && name.includes("-auth-token");
  });
}

export default function HeaderAccount() {
  const [who, setWho] = useState<Who | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!hasSessionCookie()) { sessionStorage.removeItem(CACHE_KEY); return; }
      const sb = createClient();
      const { data: { session } } = await sb.auth.getSession(); // local cookie read, no network
      const uid = session?.user.id;
      if (!uid) return;
      try {
        const hit = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? "null") as (Who & { uid: string }) | null;
        if (hit?.uid === uid) { if (alive) setWho(hit); return; }
      } catch { /* ignore a bad cache entry */ }
      const { data } = await sb.from("profiles").select("full_name, username, status").eq("id", uid).maybeSingle();
      if (!data || !alive) return;
      const w: Who = {
        name: (data.full_name as string | null)?.split(" ")[0] || (data.username as string),
        href: data.status === "active" ? "/portal" : "/portal/pending",
      };
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ...w, uid })); } catch { /* private mode */ }
      setWho(w);
    })();
    return () => { alive = false; };
  }, []);

  if (!who) return <HeaderAccountFallback />;
  return (
    <a
      href={who.href}
      aria-label={`Signed in as ${who.name} — open portal`}
      className="flex items-center gap-2 rounded border border-gold/60 bg-gold/15 px-3 py-1.5 max-[960px]:px-2 text-[0.9rem] font-semibold text-cream no-underline hover:border-gold hover:bg-gold/25 hover:text-cream"
    >
      <span
        aria-hidden
        className="flex size-7 items-center justify-center rounded-full bg-gold font-mono text-xs font-bold text-maroon-deep"
      >
        {who.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="flex flex-col leading-tight">
        <span className="font-mono text-[0.6rem] uppercase tracking-[0.14em] text-gold-light max-[960px]:hidden">Signed in</span>
        <span className="text-sm max-[960px]:max-w-16 max-[345px]:max-w-10 max-[960px]:truncate">{who.name}</span>
      </span>
    </a>
  );
}
