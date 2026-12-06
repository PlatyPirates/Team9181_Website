import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { loadModules, myProgress, requireTrn } from "@/lib/training-server";
import { fmtMinutes, shortDate } from "@/lib/training";
import { sectionCounts } from "../../_components/data";
import { AreaChip, Empty, PageHead, ProgressChip, TrnNav, faint, muted, panel, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Progress · Training" };

export default async function PersonProgress({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const ctx = await requireTrn(`/portal/training/progress/${raw}`);
  const id = raw === "me" ? ctx.me.id : raw;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const self = id === ctx.me.id;
  if (self && !ctx.can("take")) redirect("/portal/training");
  const sb = await createClient();
  const { data: person } = await sb.from("profiles").select("id, full_name, username").eq("id", id).maybeSingle();
  if (!person) notFound();
  const [mods, prog] = await Promise.all([loadModules(sb, { status: ["published", "archived"] }), myProgress(sb, id)]);
  if (!self && !prog.size && !ctx.can("progress") && !ctx.isGuardian) notFound();
  const counts = await sectionCounts(sb, mods);
  const rows = mods.filter((m) => prog.has(m.id))
    .sort((a, b) => (prog.get(b.id)!.last_seen_at).localeCompare(prog.get(a.id)!.last_seen_at));
  const done = rows.filter((m) => prog.get(m.id)!.status === "completed");
  const going = rows.filter((m) => prog.get(m.id)!.status !== "completed");
  const secs = rows.reduce((s, m) => s + prog.get(m.id)!.seconds_spent, 0);
  const name = (person.full_name as string) || (person.username as string);

  const list = (items: typeof rows) => (
    <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
      <table className="w-full min-w-[600px] border-collapse text-left text-sm">
        <tbody>
          {items.map((m) => {
            const p = prog.get(m.id)!;
            return (
              <tr key={m.id} className="border-b border-[color:var(--p-border)]">
                <td className="px-3 py-2">
                  <Link href={`/portal/training/m/${m.slug}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{m.title}</Link>
                  <div className="mt-1 flex flex-wrap gap-1">{m.areas.map((a) => <AreaChip key={a} area={a} />)}</div>
                </td>
                <td className="px-3 py-2"><ProgressChip p={p} total={counts[m.id]} /></td>
                <td className={`px-3 py-2 ${muted}`}>{p.completed_at ? `Finished ${shortDate(p.completed_at)}` : `Started ${shortDate(p.started_at)}`}</td>
                <td className={`px-3 py-2 ${muted}`}>{fmtMinutes(p.seconds_spent)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="TRN · Progress" title={self ? "My progress" : name}>
        {self ? "Everything you've started or finished." : `${name}'s training${ctx.can("all_areas") ? "" : " that you can see"}.`}
      </PageHead>
      <TrnNav active={self ? "mine" : "people"} ctx={ctx} />
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className={panel}><div className={`text-xs ${muted}`}>Completed</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{done.length}</div></div>
        <div className={panel}><div className={`text-xs ${muted}`}>In progress</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{going.length}</div></div>
        <div className={panel}><div className={`text-xs ${muted}`}>Time spent</div><div className="font-display text-3xl font-bold text-[color:var(--p-text)]">{Math.round(secs / 60)} min</div></div>
      </div>
      {going.length > 0 && (<section className="mt-8"><h2 className={sectionTitle}>In progress</h2>{list(going)}</section>)}
      {done.length > 0 && (<section className="mt-8"><h2 className={sectionTitle}>Completed</h2>{list(done)}</section>)}
      {!rows.length && <div className="mt-8"><Empty>{self ? <>Nothing yet. <Link href="/portal/training/catalog" className="underline">Find a module</Link> to start.</> : "No training started yet."}</Empty></div>}
      <p className={`mt-6 text-xs ${faint}`}>Time is an estimate: it counts while the module is open and in use.</p>
    </main>
  );
}
