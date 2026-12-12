"use client";
import Link from "next/link";
import { locHex, locHref, treeOrder } from "@/lib/inventory";
import { InvPage, useInv } from "./shell";
import { Empty, Loading, btnGhost, card, muted } from "./ui";

export default function Locations() {
  const { catalog, can } = useInv();
  if (!catalog) return <InvPage eyebrow="Locations" title="Locations"><Loading /></InvPage>;
  const tree = treeOrder(catalog.locations);
  return (
    <InvPage eyebrow="Locations" title="Locations" sub="Every room, cabinet, shelf and bin. Tap one to see what's in it."
      actions={<>
        <Link href="/portal/inventory/labels" className={btnGhost}>Print labels</Link>
        {can("manage_locations") && <Link href="/portal/inventory/admin/settings#locations" className={btnGhost}>Edit locations</Link>}
      </>}>
      {tree.length === 0 ? <Empty>No locations yet.</Empty> : (
        <ul className={`${card} divide-y divide-[color:var(--p-border)]`}>
          {tree.map((l) => (
            <li key={l.id}>
              <Link href={locHref(l.code)} className="flex items-center gap-3 px-4 py-3 no-underline hover:bg-[color:var(--p-hint-bg)]" style={{ paddingLeft: `${1 + l.depth * 1.25}rem` }}>
                <span className="size-3 shrink-0 rounded-sm" style={{ background: locHex(l.eff_color) }} aria-hidden />
                <b className="w-20 shrink-0 font-mono text-[color:var(--p-text)]">{l.code}</b>
                <span className="min-w-0 flex-1 truncate text-[color:var(--p-text)]">{l.name}</span>
                {l.notes && <span className={`hidden truncate text-xs md:block ${muted}`}>{l.notes}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </InvPage>
  );
}
