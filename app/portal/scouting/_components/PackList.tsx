"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { rpc } from "@/lib/inventory-client";
import type { Pack } from "@/lib/scouting";
import { PACK_2026 } from "@/lib/scouting-2026";
import { btnCta, btnSmall, card, muted } from "@/app/portal/inventory/_components/ui";
import { Page, useSave, useScouting, type PackRow } from "./shell";

export function PackList() {
  const { boot, reload } = useScouting();
  const router = useRouter();
  const { save, busy, mark } = useSave();
  const make = (name: string, season: number, draft: () => Promise<Pack> | Pack) => save(async () => {
    const id = await rpc<string>("sct_pack_save", { p_id: null, p_name: name, p_season: season, p_draft: await draft() });
    await reload();
    router.push(`/portal/scouting/packs/${id}`);
  });
  const copy = (p: PackRow) => make(`${p.name} copy`, p.season + 1, async () => (await rpc<{ draft: Pack }>("sct_pack", { p_id: p.id })).draft);
  return (
    <Page title="Season packs" need="packs" sub="A season pack holds everything that changes with the game: match timing, what scores, the questions and the field. Each year, copy last year's and change it."
      actions={<button className={btnCta} disabled={busy} onClick={() => make("REBUILT 2026", 2026, () => PACK_2026)}>+ New from the 2026 game</button>}>
      {mark}
      {!boot.packs.length && <p className={muted}>None yet. Start from the 2026 game; it&apos;s ready to practice with.</p>}
      <ul className="grid list-none gap-2 p-0">
        {boot.packs.map((p) => (
          <li key={p.id} className={`${card} flex flex-wrap items-center gap-3 p-4`}>
            <div className="min-w-0 flex-1 basis-56"><Link href={`/portal/scouting/packs/${p.id}`} className="text-lg font-bold">{p.name}</Link><div className={`text-sm ${muted}`}>{p.season} · {p.version ? `Version ${p.version} is out${p.changed ? ", with changes not published yet" : ""}` : "Not published yet"}</div></div>
            <button className={btnSmall} disabled={busy} onClick={() => copy(p)}>Copy for a new season</button>
            <button className={btnSmall} disabled={busy} onClick={() => { if (window.confirm(`Delete ${p.name}? This can't be undone.`)) save(async () => { await rpc("sct_pack_delete", { p_id: p.id }); await reload(); }, "✓ Deleted"); }}>Delete</button>
          </li>
        ))}
      </ul>
    </Page>
  );
}
