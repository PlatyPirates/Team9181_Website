"use client";
// Everything with this person's name on it, from every list, and something to pick up when that's done.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isOpen, listHref, mayTick, stateOf, type Item, type MyList } from "@/lib/checklists";
import { rpc, useData } from "@/lib/checklists-client";
import { overlay } from "@/lib/checklists-store";
import { Due, Loading, box, lineBtn, quiet, solidBtn } from "./bits";
import { ChkPage, ErrorBox, useChk } from "./shell";
import { ItemRow, useTicker } from "./ticks";

export const loadMine = () => rpc<MyList[] | null>("chk_my_items");
export const leftOf = <T extends Item>(l: MyList, items: T[]) => items.filter((i) => isOpen(stateOf(i, l.cur, l.rounds)));

export function MyRows({ l, items, named }: { l: MyList; items: MyList["items"]; named?: boolean }) {
  const router = useRouter();
  const { can } = useChk();
  const t = useTicker({ rounds: l.rounds, round: l.cur, runs: l.runs, assigned_only: l.assigned_only, ticks: can("tick") });
  return (
    <div>
      {named && <p className="!mb-1 !mt-0 text-[13px] font-semibold"><Link href={listHref(l.id)} className="text-[color:var(--p-accent)]!">{l.title}</Link></p>}
      <ul className={`${box} !m-0 list-none overflow-hidden !p-0`}>{items.map((i) => <ItemRow key={i.id} i={i} t={t} extra={named ? undefined : i.in} onOpen={() => router.push(listHref(l.id, i.id))} />)}</ul>
      {t.sheet}
    </div>
  );
}

export default function Mine() {
  const { uid, version, ops } = useChk();
  const { data, error, asOf } = useData<MyList[] | null>(uid, "mine", loadMine, version);
  const [show, setShow] = useState<string | null>(null);
  const lists = (data ?? []).map((l) => ({ ...l, items: overlay(l.items, ops.ops, asOf, uid) }));
  const mine = lists.map((l) => ({ l, items: l.items.filter((i) => i.whose === "direct" || i.whose === "team") })).filter((x) => x.items.length);
  const left = mine.reduce((n, x) => n + leftOf(x.l, x.items).length, 0);
  const free = lists.map((l) => ({ l, items: leftOf(l, l.items).filter((i) => i.whose === "free" && mayTick(i, l)) })).filter((x) => x.items.length);
  const one = free.flatMap((x) => x.items.map((i) => ({ l: x.l, i }))).find((x) => x.i.id === show);
  const next = () => { const all = free.flatMap((x) => x.items); const at = all.findIndex((i) => i.id === show); setShow(all[(at + 1) % all.length]?.id ?? null); };
  return (
    <ChkPage title="My items" sub={data ? (left ? `${left} left, from ${mine.length} list${mine.length === 1 ? "" : "s"}` : "Nothing left with your name or your sub-team's on it.") : undefined}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data ? !error && <Loading /> : (
        <div className="grid max-w-3xl gap-6">
          {mine.map(({ l, items }) => { const r = l.rounds.find((x) => x.id === l.cur)!; return (
            <section key={l.id}>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3"><h2 className="!m-0 font-display text-xl font-bold"><Link href={listHref(l.id)} className="text-[color:var(--t-title)]! no-underline hover:underline">{l.title}</Link></h2><span className={`text-[13px] ${quiet}`}>{r.due ? <Due r={r} left={r.must > 0} /> : l.rounds.length > 1 ? r.name : ""}</span></div>
              <MyRows l={l} items={items} />
            </section>); })}
          {free.length > 0 && (
            <section className={`${box} p-4`}>
              <h2 className="!m-0 text-base font-bold">{left ? "Want more to do?" : "Nothing left to do?"}</h2>
              <p className={`!mb-3 !mt-0.5 text-sm ${quiet}`}>{free.map((x) => `${x.items.length} item${x.items.length === 1 ? "" : "s"} on ${x.l.title}`).join(" and ")} {free.length === 1 && free[0]!.items.length === 1 ? "has" : "have"} nobody on {free.length === 1 && free[0]!.items.length === 1 ? "it" : "them"}.</p>
              {one && <div className="mb-3"><p className={`!mb-1 !mt-0 text-[13px] ${quiet}`}>{one.l.title}</p><MyRows l={one.l} items={[one.i]} />
                <button type="button" onClick={() => { ops.add(one.i, { k: "take" }); setShow(null); }} className={`${solidBtn} mt-2 min-h-11 w-full`}>I&apos;ll do it</button></div>}
              <button type="button" onClick={next} className={`${lineBtn} w-full`}>{one ? "Show me another" : "Show me one"}</button>
            </section>
          )}
        </div>
      )}
    </ChkPage>
  );
}
