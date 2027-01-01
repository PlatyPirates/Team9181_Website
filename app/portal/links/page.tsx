import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { appsFor } from "@/lib/app-access";
import { SHORT_LINKS } from "@/lib/portal-links";
import { box, solidBtn } from "@/components/portal/look-classes";
import CopyLink from "./CopyLink";

export const metadata: Metadata = { title: "Screens and links" };

const line = "inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--t-line)] px-3.5 text-[13px] font-semibold text-[color:var(--p-accent)]! no-underline hover:bg-[color:var(--p-hint-bg)]";

export default async function LinksPage() {
  const m = await requireMember("/portal/links");
  const open = new Set((await appsFor(m)).map((a) => a.key));
  const groups = SHORT_LINKS.map((g) => ({ ...g, links: g.links.filter((l) => l.app === "dashboard" || open.has(l.app)) })).filter((g) => g.links.length);
  return (
    <main className="mx-auto max-w-[1000px] px-4 pb-24 pt-8 sm:px-6 md:pb-10">
      <h1 className="font-display text-3xl font-extrabold text-[color:var(--p-text)]">Screens and links</h1>
      <p className="mt-2 max-w-xl text-[color:var(--p-text-muted)]">
        Every page with its own short address. To get back here from any device, type <b className="whitespace-nowrap font-mono text-[color:var(--p-text)]">/links</b> after the site&apos;s address.
      </p>
      {groups.map((g) => (
        <section key={g.title} className="mt-8">
          <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">{g.title}</h2>
          <p className="mb-3 mt-1 text-sm text-[color:var(--p-text-muted)]">{g.sub}</p>
          <ul className={`${box} m-0 list-none divide-y divide-[color:var(--t-row-line)] p-0`}>
            {g.links.map((l) => (
              <li key={l.path} className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-center">
                <div className="min-w-0 flex-1 text-[color:var(--p-text)]">
                  <div className="flex flex-wrap items-baseline gap-x-2.5"><b>{l.title}</b><span className="font-mono text-sm text-[color:var(--p-accent)]">{l.path}</span></div>
                  <p className="mb-0 mt-0.5 text-sm text-[color:var(--t-muted)]">{l.what}</p>
                </div>
                <div className="flex flex-wrap gap-2 max-md:*:flex-1">
                  {l.setup && m.role !== "parent" && <Link href={l.setup.href} prefetch={false} className={`${line} whitespace-nowrap`}>{l.setup.label}</Link>}
                  <CopyLink path={l.path} className={`${line} whitespace-nowrap md:min-w-28`} />
                  <a href={l.path} target="_blank" rel="noopener" aria-label={`Open ${l.title} in a new tab`} className={`${solidBtn} min-h-11 whitespace-nowrap text-[color:var(--p-cta-text)]! no-underline`}>Open ↗</a>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
