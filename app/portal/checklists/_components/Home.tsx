"use client";
import Link from "next/link";
import { BASE, STUCK, aboutText, listHref, type Card, type Home as H, type MyList } from "@/lib/checklists";
import { rpc, useData } from "@/lib/checklists-client";
import { overlay } from "@/lib/checklists-store";
import { Bar, Due, Empty, Faces, Loading, box, lineBtn, quiet, rowLine, solidBtn, stuckText, useNames } from "./bits";
import { ChkPage, ErrorBox, useChk } from "./shell";
import { MyRows, leftOf, loadMine } from "./Mine";

const load = () => rpc<H | null>("chk_home");

export function ListCard({ l, children }: { l: Card; children?: React.ReactNode }) {
  const r = l.rounds.find((x) => x.id === l.cur) ?? l.rounds[0]!;
  const about = aboutText(l);
  return (
    <li className={`${box} relative p-4 hover:bg-[color:var(--p-hint-bg)]`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="!m-0 font-display text-xl font-bold leading-tight text-[color:var(--t-title)]"><Link href={listHref(l.id)} className="break-words text-[color:var(--t-title)]! no-underline after:absolute after:inset-0">{l.title}</Link></h2>
          <p className={`!m-0 text-[13px] ${quiet}`}>{[about, l.staff_only && "mentors and Leads only"].filter(Boolean).join(" · ") || "Just a list"}</p></div>
        <Faces ids={l.who} size={28} />
      </div>
      <Bar done={r.done} stuck={r.stuck} total={r.total} className="mt-3 h-2.5" label={`${l.title}, ${r.name}`} />
      <p className="!mb-0 !mt-1.5 flex flex-wrap gap-x-3 text-[13px]">
        <b>{l.rounds.length > 1 ? `${r.name}: ` : ""}{r.done} of {r.total} done</b>{r.stuck > 0 && <b className={stuckText}>{r.stuck} stuck</b>}
        {!l.finished_at && <span className={`ml-auto ${quiet}`}><Due r={r} left={r.must > 0} /></span>}
      </p>
      {children}
    </li>
  );
}

export default function Home() {
  const { uid, version, can, ops } = useChk();
  const { data, error } = useData<H | null>(uid, "home", load, version);
  const mine = useData<MyList[] | null>(uid, "mine", loadMine, version);
  const names = useNames();
  const starts = can("run_subteam") || can("run_all");
  const yours = (mine.data ?? []).map((l) => ({ ...l, items: overlay(l.items, ops.ops, mine.asOf, uid).filter((i) => i.whose === "direct") })).filter((l) => l.items.length);
  return (
    <ChkPage title="Checklists" sub="What's being packed, prepped and closed down right now." actions={starts && <Link href={`${BASE}/new`} className={`${solidBtn} min-h-11 w-full !text-[color:var(--p-cta-text)] no-underline sm:w-auto`}>+ Start a list</Link>}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data ? !error && <Loading /> : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          {data.lists.length ? <ul className="!m-0 grid list-none gap-3 !p-0">{data.lists.map((l) => <ListCard key={l.id} l={l} />)}</ul>
            : <Empty>{starts ? "No lists going right now. Start one from a template, or from a blank page." : "No lists going right now."}</Empty>}
          <div className="grid gap-4 max-lg:order-first">
            {data.stuck.length > 0 && (
              <section className={`${box} overflow-hidden`}><h2 className="!m-0 px-4 pb-1 pt-3 font-display text-lg font-bold text-[color:var(--t-title)]">Stuck</h2>
                <ul className="!m-0 list-none !p-0">{data.stuck.map((s) => (
                  <li key={`${s.item}-${s.round}`} className={`flex items-center gap-2 px-4 py-2.5 text-sm ${rowLine}`}>
                    <span className="min-w-0 flex-1 break-words"><b>{s.title}</b><span className={`block text-[12.5px] font-semibold ${stuckText}`}>{STUCK[s.kind].is}{s.by ? `, ${names([s.by])}` : ""}</span><span className={`block text-[12.5px] ${quiet}`}>{s.on}</span></span>
                    <Link href={listHref(s.list, s.item)} aria-label={`Open ${s.title}`} className={lineBtn}>Open</Link>
                  </li>))}</ul></section>
            )}
            {yours.length > 0 && (
              <section aria-label="Yours" className="max-lg:hidden"><h2 className="!mb-2 !mt-0 font-display text-lg font-bold text-[color:var(--t-title)]">Yours <span className={`font-body text-[13px] font-normal ${quiet}`}>{yours.reduce((n, l) => n + leftOf(l, l.items).length, 0)} left</span></h2>
                <div className="grid gap-3">{yours.map((l) => <MyRows key={l.id} l={l} items={l.items} named />)}</div></section>
            )}
          </div>
        </div>
      )}
    </ChkPage>
  );
}
