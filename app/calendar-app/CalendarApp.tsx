"use client";
import { Suspense, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { warm } from "@/app/scout/_components/offline";
import CalendarClient from "@/app/portal/calendar/CalendarClient";
import LoginForm from "@/app/portal/login/LoginForm";
import type { CalendarContext } from "@/lib/calendar/types";
import { Install } from "./Install";
import { useCalStore, useMe } from "./store";
import { useAppTheme, useBarColor } from "./theme";

const never = () => () => {};

export default function CalendarApp() {
  // The page is built ahead of time; everything it shows comes from this device and then the portal.
  const here = useSyncExternalStore(never, () => true, () => false);
  const theme = useAppTheme();
  useBarColor(theme);
  useEffect(() => { void warm({ sw: "/calendar-sw.js", scope: "/calendar-app" }); }, []);
  return (
    <div data-portal-theme={theme} className="portal-root min-h-[100dvh] bg-[color:var(--p-bg)] text-[color:var(--p-text)]">
      {here ? <Suspense fallback={<Wait />}><Open /></Suspense> : <Wait />}
    </div>
  );
}

const Wait = () => <p role="status" className="grid min-h-[100dvh] place-items-center text-[color:var(--p-text-muted)]">Opening your calendar…</p>;

function Open() {
  const { me, load } = useMe();
  const q = useSearchParams();
  // Signing in comes back to this same page with ?in, so look again.
  const back = q.get("in");
  useEffect(() => { if (back) void load(); }, [back, load]);
  const id = q.get("event") ?? "";
  const open = /^[0-9a-f-]{36}$/i.test(id) ? { eventId: id, occurrence: q.get("occ") ?? "" } : null;

  if (me.is === "loading") return <Wait />;
  if (me.is === "in") return <Signed key={me.key} ctx={me.ctx} open={open} />;
  if (me.is === "out") return (
    <Page title="Calendar">
      <p className="text-sm text-[color:var(--p-text-muted)]">Sign in with your team portal account. You only need to do this once on this device.</p>
      <LoginForm next={`/calendar-app?in=1${open ? `&event=${open.eventId}&occ=${encodeURIComponent(open.occurrence)}` : ""}`} />
      <p className="mb-0! text-sm"><a href="/portal/forgot-password">Forgot password?</a></p>
      <Install />
    </Page>
  );
  return (
    <Page title="Calendar">
      <p className="text-sm">{me.is === "setup" ? "Finish the required parts of your profile in the portal first. Then come back here." : me.why}</p>
      <div className="flex flex-wrap items-center gap-4">
        {me.is === "setup" && <a href="/portal/profile?setup=1" className="rounded-xl bg-[color:var(--p-cta-bg)] px-4 py-2.5 font-bold text-[color:var(--p-cta-text)]! no-underline">Finish my profile</a>}
        <button type="button" onClick={() => void load()} className="min-h-11 font-semibold text-[color:var(--p-accent)] underline">Try again</button>
      </div>
    </Page>
  );
}

const Page = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="mx-auto grid max-w-md content-start gap-4 px-5 pb-10 pt-[calc(3rem+env(safe-area-inset-top))]">
    <h1 className="mb-0! font-display text-3xl font-extrabold text-[color:var(--p-text)]!">{title}</h1>
    {children}
  </main>
);

function Signed({ ctx, open }: { ctx: CalendarContext; open: { eventId: string; occurrence: string } | null }) {
  return <CalendarClient ctx={ctx} open={open} look="new" title="Calendar" app={useCalStore()} />;
}
