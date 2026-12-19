// "Not open" page for the guest sign-up link, with the mascot (like Amazon's dog page).
import Link from "next/link";

export const GUEST_ERRORS = {
  not_found: { code: "EVT-404", title: "Arr, this link sank", body: "We couldn't find a sign-up at this link. It may have been replaced with a new one. Ask whoever sent it for the current link." },
  not_yet: { code: "EVT-425", title: "Ahoy, you're early!", body: "This sign-up isn't open yet." },
  closed: { code: "EVT-410", title: "This ship has sailed", body: "Sign-ups for this list are closed. If you still need to change something, reach out to the team." },
  event_over: { code: "EVT-410", title: "This ship has sailed", body: "This event is over, so sign-ups are closed. Thanks for checking!" },
} as const;
export type GuestErrorKind = keyof typeof GUEST_ERRORS;

export function GuestError({ kind, title, detail }: { kind: GuestErrorKind; title?: string; detail?: string }) {
  const e = GUEST_ERRORS[kind];
  return (
    <main className="flex min-h-screen items-center justify-center bg-parchment px-5 py-12">
      <div className="w-full max-w-[560px] text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mascot.svg" alt="The Platy Pirates platypus" width={220} height={220}
          className="mx-auto h-auto w-[180px] -rotate-6 drop-shadow-md sm:w-[220px]" />
        <h1 className="mt-6 text-[2.2rem] sm:text-[2.8rem]">{e.title}</h1>
        {title && <p className="m-0 mt-1 text-[1.05rem] font-semibold text-charcoal">{title}</p>}
        <p className="mx-auto mt-3 max-w-[44ch] text-[1.05rem] text-charcoal">{e.body}{detail ? ` ${detail}` : ""}</p>
        <p className="mt-6 inline-block rounded border border-fog px-3 py-1 font-mono text-[0.8rem] tracking-[0.12em] text-charcoal/75">
          Error code: {e.code}
        </p>
        <p className="mt-6 text-[0.95rem]">
          <Link href="/">Visit the Platy Pirates (Team 9181) site</Link>
        </p>
      </div>
    </main>
  );
}
