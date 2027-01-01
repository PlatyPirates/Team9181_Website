import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireFunding, loadList, pendingCounts, seasonsInUse, type ListItem } from "@/lib/funding-server";
import {
  DATE_TYPE_LABEL, KIND_LABEL, OBLIGATION_LABEL, money, seasonLabel, shortDate, tierForAmount, todayCT,
} from "@/lib/funding";
import { shownTier, sponsorTiers } from "@/lib/sponsor-tiers";
import { getShowAdmiral } from "@/lib/sponsor-levels-public";
import AccessRequest from "./_components/AccessRequest";
import SeasonPicker from "./_components/SeasonPicker";
import {
  Due, Empty, FunderLogo, KindChip, PageHead, People, SponsorsNav, StatusPill, btnCta, btnGhost, faint, muted, panel, sectionTitle,
} from "./_components/ui";

export const metadata: Metadata = { title: "Grants & Sponsors" };

const RECEIVED = new Set(["awarded", "partial"]);
const isReceived = (i: ListItem) => i.grp === "won" || (i.decision != null && RECEIVED.has(i.decision));

export default async function SponsorsHome({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const ctx = await requireFunding("/portal/sponsors");
  const sb = await createClient();
  const today = todayCT();

  if (!ctx.can("view")) {
    const [{ data: req }, mine] = await Promise.all([
      sb.from("funding_access_requests").select("level, created_at").eq("user_id", ctx.me.id).eq("status", "pending").maybeSingle(),
      loadList(ctx, { season: "all" }),
    ]);
    return (
      <main className="mx-auto max-w-[1200px] px-6 py-10">
        <PageHead eyebrowText="GRN · Grants & Sponsors" title="Grants & Sponsors" />
        {mine.length > 0 && (
          <section className="mt-8">
            <h2 className={sectionTitle}>Records you&apos;re helping with</h2>
            <ul className="mt-3 grid gap-2">
              {mine.map((i) => (
                <li key={i.id}>
                  <Link href={`/portal/sponsors/items/${i.id}`} className={`${panel} flex items-center gap-3 hover:border-[color:var(--p-border-strong)]`}>
                    <FunderLogo name={i.funder.name} url={i.funder.logo} />
                    <span className="min-w-0 flex-1"><b>{i.funder.name}</b> · {i.title}</span>
                    <StatusPill label={i.statusLabel} color={i.statusColor} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <AccessRequest pending={(req as { level: string; created_at: string } | null) ?? null} />
      </main>
    );
  }

  const sp = await searchParams;
  const [all, seasons, counts, oblig, showAdmiral] = await Promise.all([
    loadList(ctx, { season: "all" }),
    seasonsInUse(ctx),
    pendingCounts(ctx),
    sb.from("funding_obligations").select("id, item_id, type, label, due_on, owner_id").is("done_on", null).order("due_on", { nullsFirst: false }).limit(50),
    getShowAdmiral(),
  ]);
  const season = sp.season && seasons.includes(sp.season) ? sp.season : ctx.currentSeason;
  const items = all.filter((i) => i.season === season);
  const byId = new Map(all.map((i) => [i.id, i]));
  const amounts = ctx.can("view_amounts");

  const received = items.filter(isReceived);
  const receivedTotal = received.reduce((s, i) => s + (i.awarded ?? 0), 0);
  const inkindTotal = received.reduce((s, i) => s + (i.inkindValue ?? 0), 0);
  const waiting = items.filter((i) => i.grp === "waiting");
  const waitingTotal = waiting.reduce((s, i) => s + (i.asked ?? 0), 0);
  const in14 = all.filter((i) => i.next && i.next.date >= today && i.next.date <= addDays(today, 14) && i.grp !== "closed");

  // Sponsors this season, one tile per funder, in the website's tiers.
  const byFunder = new Map<string, { funder: ListItem["funder"]; total: number; items: ListItem[] }>();
  for (const i of received) {
    const cur = byFunder.get(i.funder.id) ?? { funder: i.funder, total: 0, items: [] };
    cur.total += i.awarded ?? 0;
    cur.items.push(i);
    byFunder.set(i.funder.id, cur);
  }
  const openOblig = (oblig.data ?? []) as { id: string; item_id: string; type: string; label: string | null; due_on: string | null; owner_id: string | null }[];
  const obligByItem = new Map<string, typeof openOblig>();
  for (const o of openOblig) obligByItem.set(o.item_id, [...(obligByItem.get(o.item_id) ?? []), o]);
  const tiers = [...sponsorTiers(showAdmiral).map((t) => ({ id: t.id as string, name: t.name, range: t.range })), { id: "other", name: "Other supporters", range: "" }];
  const tierOf = (f: { funder: ListItem["funder"]; total: number }) =>
    shownTier(f.funder.siteTier ?? (amounts ? tierForAmount(f.total) : null) ?? "other", showAdmiral);
  const sponsorsByTier = tiers
    .map((t) => ({ ...t, funders: [...byFunder.values()].filter((f) => tierOf(f) === t.id).sort((a, b) => b.total - a.total) }))
    .filter((t) => t.funders.length);

  const grants = received.filter((i) => i.kind === "grant");
  const { data: upcoming } = await sb
    .from("funding_dates")
    .select("id, item_id, type, label, on_date, approx")
    .is("done_at", null)
    .gte("on_date", today)
    .lte("on_date", addDays(today, 30))
    .order("on_date")
    .limit(12);

  const goal = ctx.settings.season_goal;
  const pct = (n: number) => (goal ? Math.min(100, (n / goal) * 100) : 0);

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <PageHead
        eyebrowText="GRN · Grants & Sponsors"
        title={`${seasonLabel(season)} season`}
        actions={
          <>
            <SeasonPicker seasons={seasons} value={season} />
            <Link href="/portal/sponsors/items" className={btnGhost}>All opportunities</Link>
            {(ctx.can("create") || ctx.can("suggest")) && (
              <Link href={`/portal/sponsors/items/new${season !== ctx.currentSeason && season !== "all" ? `?season=${season}` : ""}`} className={btnCta}>{ctx.can("create") ? "+ New" : "+ Suggest"}</Link>
            )}
          </>
        }
      />
      <SponsorsNav active="home" can={ctx.can} pending={counts.suggestions + counts.requests + counts.listings} />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi k="Received this season" v={amounts ? money(receivedTotal) : String(received.length)}
          s={`${received.length} award${received.length === 1 ? "" : "s"} · ${grants.length} grant${grants.length === 1 ? "" : "s"}${amounts && inkindTotal ? ` · ${money(inkindTotal)} in-kind` : ""}`} />
        <Kpi k="Sponsors this season" v={String(byFunder.size)} s={`${items.filter((i) => i.grp === "progress").length} in progress`} />
        <Kpi k="Waiting to hear" v={amounts ? money(waitingTotal) : String(waiting.length)} s={`${waiting.length} submitted`} />
        <Kpi k="Due in 14 days" v={String(in14.length)} s={in14[0]?.next ? `next: ${shortDate(in14.sort((a, b) => a.next!.date.localeCompare(b.next!.date))[0]!.next!.date)}` : "nothing due"} />
      </div>

      {amounts && goal ? (
        <div className={`${panel} mt-4`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[color:var(--p-text)] text-lg font-bold">Season goal: {money(goal)}</h2>
            <span className={`font-mono text-xs ${faint}`}>{Math.round(pct(receivedTotal))}% received</span>
          </div>
          <div className="mt-2 flex h-3.5 overflow-hidden rounded-full bg-[color:var(--p-border)]" role="img"
            aria-label={`Received ${money(receivedTotal)} of ${money(goal)}; ${money(waitingTotal)} waiting`}>
            <span className="bg-[#2f6b3a]" style={{ width: `${pct(receivedTotal)}%` }} />
            <span className="border-l border-[#b45309] bg-[repeating-linear-gradient(135deg,rgba(201,130,20,0.35)_0_4px,transparent_4px_8px)]"
              style={{ width: `${Math.min(100 - pct(receivedTotal), pct(waitingTotal))}%` }} />
          </div>
          <div className={`mt-2 flex flex-wrap gap-4 text-xs ${muted}`}>
            <span><span className="mr-1.5 inline-block size-2.5 rounded-sm bg-[#2f6b3a]" />Received {money(receivedTotal)}</span>
            <span><span className="mr-1.5 inline-block size-2.5 rounded-sm border border-[#b45309] bg-[rgba(201,130,20,0.35)]" />Waiting to hear {money(waitingTotal)}</span>
          </div>
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className={panel}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className={sectionTitle}>Our sponsors this season</h2>
            <Link href={`/portal/sponsors/items?view=blocks&season=${season}`} className="font-mono text-[0.7rem] text-[color:var(--p-accent)]">See records</Link>
          </div>
          {sponsorsByTier.length === 0 ? (
            <div className="mt-3"><Empty>No awards recorded for {seasonLabel(season)} yet. When a record is marked Awarded it shows up here, grouped by sponsor tier.</Empty></div>
          ) : (
            <div className="mt-3 flex flex-col gap-4">
              {sponsorsByTier.map((t) => (
                <div key={t.id}>
                  <div className="flex items-baseline gap-2">
                    <h3 className="font-display text-[color:var(--p-text)] text-base font-bold">{t.name}</h3>
                    {t.range && <span className={`font-mono text-[0.68rem] ${faint}`}>{t.range}</span>}
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {t.funders.map((f) => {
                      const todo = f.items.flatMap((i) => obligByItem.get(i.id) ?? []);
                      return (
                        <Link key={f.funder.id} href={`/portal/sponsors/funders/${f.funder.id}`}
                          className="portal-surface flex min-w-0 items-center gap-2.5 rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-2.5 hover:border-[color:var(--p-border-strong)]">
                          <FunderLogo name={f.funder.name} url={f.funder.logo} />
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate text-sm font-semibold">{f.funder.name}</span>
                            <span className={`text-xs ${muted}`}>
                              {amounts && f.total ? money(f.total) : f.items.map((i) => KIND_LABEL[i.kind]).join(", ")}
                            </span>
                            {todo.length > 0 && (
                              <span className="mt-0.5 flex flex-wrap gap-1">
                                {todo.slice(0, 2).map((o) => (
                                  <span key={o.id} className="rounded bg-[#b45309]/15 px-1.5 font-mono text-[0.6rem] text-[#a15c07]">
                                    {o.label || OBLIGATION_LABEL[o.type]}{o.due_on ? ` · ${shortDate(o.due_on)}` : ""}
                                  </span>
                                ))}
                              </span>
                            )}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="flex flex-col gap-4">
          <section className={panel}>
            <h2 className={sectionTitle}>Grants received</h2>
            {grants.length === 0 ? (
              <p className={`mt-2 text-sm ${muted}`}>None recorded for this season yet.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={`border-b border-[color:var(--p-border)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] ${faint}`}>
                      <th className="py-1 pr-2 font-normal">Grant</th>
                      {amounts && <th className="py-1 pr-2 text-right font-normal">Amount</th>}
                      <th className="py-1 font-normal">Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grants.map((g) => {
                      const rep = (obligByItem.get(g.id) ?? []).find((o) => o.type === "report");
                      return (
                        <tr key={g.id} className="border-b border-[color:var(--p-border)] last:border-0">
                          <td className="py-2 pr-2">
                            <Link href={`/portal/sponsors/items/${g.id}`} className="font-semibold hover:underline">{g.funder.name}</Link>
                            <div className={`text-xs ${faint}`}>{g.title}</div>
                          </td>
                          {amounts && <td className="py-2 pr-2 text-right font-mono tabular-nums">{money(g.awarded)}</td>}
                          <td className="py-2">{rep?.due_on ? <Due date={rep.due_on} today={today} /> : <span className={`text-xs ${faint}`}>None</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={panel}>
            <h2 className={sectionTitle}>Coming up</h2>
            {(upcoming ?? []).filter((d) => byId.has(d.item_id as string)).length === 0 ? (
              <p className={`mt-2 text-sm ${muted}`}>Nothing due in the next 30 days.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[color:var(--p-border)]">
                {(upcoming ?? []).filter((d) => byId.has(d.item_id as string)).map((d) => {
                  const it = byId.get(d.item_id as string)!;
                  return (
                    <li key={d.id as string} className="flex items-center gap-3 py-2 text-sm">
                      <span className="w-[11ch] shrink-0"><Due date={d.on_date as string} today={today} approx={d.approx as boolean} /></span>
                      <Link href={`/portal/sponsors/items/${it.id}`} className="min-w-0 flex-1 truncate hover:underline">
                        {it.funder.name} · {(d.label as string) || DATE_TYPE_LABEL[d.type as string]}
                      </Link>
                      <People people={it.assignees} max={3} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={panel}>
            <h2 className={sectionTitle}>Thank-you queue</h2>
            {openOblig.filter((o) => byId.has(o.item_id)).length === 0 ? (
              <p className={`mt-2 text-sm ${muted}`}>Nothing owed right now.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[color:var(--p-border)]">
                {openOblig.filter((o) => byId.has(o.item_id)).slice(0, 8).map((o) => {
                  const it = byId.get(o.item_id)!;
                  return (
                    <li key={o.id} className="flex items-center gap-3 py-2 text-sm">
                      <span className="w-[11ch] shrink-0">{o.due_on ? <Due date={o.due_on} today={today} /> : <span className={`font-mono text-xs ${faint}`}>no date</span>}</span>
                      <Link href={`/portal/sponsors/items/${it.id}?tab=after`} className="min-w-0 flex-1 truncate hover:underline">
                        {o.label || OBLIGATION_LABEL[o.type]} · {it.funder.name}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {items.some((i) => i.grp === "progress" || i.grp === "waiting") && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Being worked on</h2>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {items.filter((i) => i.grp === "progress" || i.grp === "waiting").slice(0, 8).map((i) => (
              <Link key={i.id} href={`/portal/sponsors/items/${i.id}`} className={`${panel} flex min-w-0 items-center gap-3 p-3 hover:border-[color:var(--p-border-strong)]`}>
                <FunderLogo name={i.funder.name} url={i.funder.logo} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-semibold">{i.funder.name} · {i.title}</span>
                  <span className="flex flex-wrap items-center gap-2"><KindChip kind={i.kind} /><StatusPill label={i.statusLabel} color={i.statusColor} />{i.next && <Due date={i.next.date} today={today} approx={i.next.approx} />}</span>
                </span>
                <People people={i.assignees} max={3} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function Kpi({ k, v, s }: { k: string; v: string; s: string }) {
  return (
    <div className={`${panel} flex flex-col gap-0.5 p-3`}>
      <span className="font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-text-muted)]">{k}</span>
      <span className="font-display text-2xl font-extrabold tabular-nums">{v}</span>
      <span className="text-xs text-[color:var(--p-text-muted)]">{s}</span>
    </div>
  );
}

function addDays(ymd: string, n: number): string {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
