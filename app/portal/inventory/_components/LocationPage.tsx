"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { locHex, locHref, qty, type LocColor, type MoveReply, type PartRow } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, LocChip, Loading, PartLine, QuickPlusMinus, Toaster, btnGhost, card, muted } from "./ui";

interface LocView {
  location: { id: string; code: string; name: string; notes: string | null; path: string; eff_color: LocColor | null; color: LocColor | null };
  children: { id: string; code: string; name: string; color: LocColor | null }[];
  parts: (PartRow & { here: number })[];
}

/** What a bin label opens: everything in this spot, with quick +/- for a fast count. */
export default function LocationPage() {
  const { code } = useParams<{ code: string }>();
  const { ready, catalog } = useInv();
  const [v, setV] = useState<LocView | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    rpc<LocView | null>("inv_location_view", { p_code: decodeURIComponent(code) }).then(setV).catch((e) => setErr(errMsg(e)));
  }, [code]);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  if (v === undefined) return <InvPage eyebrow="Location" title="…">{err ? <ErrorLine>{err}</ErrorLine> : <Loading />}</InvPage>;
  if (v === null) return <InvPage eyebrow="Location" title="Not found"><Empty>No location {decodeURIComponent(code)}.</Empty></InvPage>;
  const l = v.location;
  const patch = (id: string, r: MoveReply) => setV((x) => x && {
    ...x, parts: x.parts.map((p) => (p.id === id ? { ...p, ...r, here: r.stock.find((s) => s.location_id === l.id)?.qty ?? p.here } : p)),
  });
  // Path from the top room down to here; each level above opens that location.
  const byId = new Map((catalog?.locations ?? []).map((x) => [x.id, x]));
  const up: { label: string; href?: string }[] = [];
  for (let x = byId.get(l.id); x && up.length < 10; x = x.parent_id ? byId.get(x.parent_id) : undefined)
    up.unshift({ label: x.name, href: x.id === l.id ? undefined : locHref(x.code) });
  return (
    <InvPage eyebrow={up.length ? up : l.path} title={<span className="flex items-center gap-3"><span className="size-5 rounded" style={{ background: locHex(l.eff_color) }} aria-hidden />{l.code} · {l.name}</span>}
      sub={l.notes ?? undefined}
      actions={<>
        <Link href={`/portal/inventory/labels?l=${encodeURIComponent(l.code)}`} className={btnGhost}>Print label</Link>
        <Link href={`/portal/inventory/history?loc=${l.id}`} className={btnGhost}>History</Link>
      </>}>
      <Toaster onUndone={load} />
      {v.children.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">{v.children.map((c) => <LocChip key={c.id} loc={c} />)}</div>
      )}
      {v.parts.length === 0 ? <Empty>Nothing stored here.</Empty> : (
        <div className={`${card} divide-y divide-[color:var(--p-border)] px-3`}>
          {v.parts.map((p) => (
            <div key={p.id}>
              <PartLine p={p} right={<QuickPlusMinus p={{ ...p, loc: { id: l.id, code: l.code, name: l.name, color: l.color } }} onDone={(r) => patch(p.id, r)} />} />
              {!p.track_pieces && p.here !== p.on_hand && <p className={`-mt-2 pb-2 pl-[52px] text-xs ${muted}`}>{qty(p.here)} here, {qty(p.on_hand)} in all</p>}
            </div>
          ))}
        </div>
      )}
    </InvPage>
  );
}
