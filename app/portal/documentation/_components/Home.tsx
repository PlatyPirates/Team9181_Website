"use client";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useRouter } from "next/navigation";
import type { DocRow } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { CheckMark, DocLine, Empty, Recent, useMeta } from "./bits";
import { Page, useDocs, useLoad } from "./shell";
import { btnCta, card, errorBox, muted } from "./ui";

const BASE = "/portal/documentation";
const h2 = "!m-0 font-display !text-xl font-bold text-[color:var(--t-title)]";

export function Home() {
  const { boot, can, tops, under } = useDocs();
  const router = useRouter(), meta = useMeta();
  const { data, err } = useLoad("home", () => rpc<{ pinned: DocRow[]; recent: DocRow[]; starred: DocRow[]; popular: string[]; due?: DocRow[] }>("doc_home"));
  return (
    <Page>
      <section className="doc-find portal-surface rounded-[18px] border border-[color:var(--f-line)] bg-[color:var(--f-bg)] px-4 py-5 text-[color:var(--f-text)] sm:px-8 sm:py-7">
        <h1 className="!m-0 font-display !text-[26px] font-extrabold leading-tight !text-[color:var(--f-title)] sm:!text-[30px]">What are you looking for?</h1>
        <form role="search" className="mt-3.5 flex flex-wrap gap-2.5" onSubmit={(e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get("q")?.toString().trim(); router.push(`${BASE}/browse${q ? `?q=${encodeURIComponent(q)}` : ""}`); }}>
          <input name="q" type="search" aria-label="Search docs" placeholder="Try “swerve zeroing” or “bumper rules”" className="min-w-0 flex-[1_1_16rem] rounded-xl border border-[color:var(--f-box-line)] bg-[color:var(--f-box)] px-4 py-3.5 text-base text-[color:var(--f-box-text)] placeholder:text-[color:var(--f-hint)]" />
          <button className="flex-none rounded-xl bg-[#c9a24b] px-6 py-3.5 text-[15px] font-bold text-[#3f0f1a] max-sm:w-full hover:bg-[#d9b661]">Search</button>
        </form>
        {!!data?.popular.length && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]"><span className="opacity-75">Searched a lot this week:</span>
            {data.popular.map((q) => <Link key={q} href={`${BASE}/browse?q=${encodeURIComponent(q)}`} className="rounded-[10px] border border-[color:var(--f-box-line)] px-2.5 py-0.5 text-[color:var(--f-text)]! no-underline hover:underline">{q}</Link>)}</div>
        )}
      </section>
      {err && <p role="alert" className={`${errorBox} mt-4`}>{err}</p>}
      {!boot.watching && can("folders") && (
        <div className={`${card} mt-4 flex flex-wrap items-center gap-3 p-4`}>
          <div className="min-w-0 flex-[1_1_16rem]"><b>No Drive folders are on yet.</b><p className={`!mb-0 text-sm ${muted}`}>Pick the folders whose files should be searchable here. You&apos;ll see what each one holds before anyone else does.</p></div>
          <Link href={`${BASE}/folders`} className={btnCta}>Pick folders</Link>
        </div>
      )}
      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,350px)]">
        <div className="min-w-0 max-lg:contents">
          <section className="min-w-0"><div className="mb-2.5 flex items-center justify-between gap-3"><h2 className={h2}>Topics</h2>{can("write") && <Link href={`${BASE}/new`} className={btnCta}>+ Add a doc</Link>}</div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-2 min-[75rem]:grid-cols-3 min-[87.5rem]:grid-cols-4">
            {tops.map((t) => (
              <Link key={t.id} href={`${BASE}/browse?topic=${t.id}`} className={`${card} min-w-0 border-l-[5px] !border-l-[color:var(--c)] p-3 no-underline hover:bg-[color:var(--p-hint-bg)] sm:border-l sm:border-t-[5px] sm:!border-l-[color:var(--t-line)] sm:!border-t-[color:var(--c)] sm:p-3.5`} style={{ "--c": t.color } as CSSProperties}>
                <span className="flex items-baseline justify-between gap-2"><b className="min-w-0 break-words text-[15px] text-[color:var(--t-title)]">{t.name}</b><span className="font-mono text-xs text-[color:var(--t-muted)]">{t.n}</span></span>
                {under(t.id).length > 0 && <span className="mt-1 hidden truncate text-[12.5px] text-[color:var(--t-muted)] sm:block">{under(t.id).slice(0, 3).map((u) => u.name).join(", ")}</span>}
              </Link>
            ))}
          </div></section>
          <section className="min-w-0 max-lg:order-3"><h2 className={`${h2} !mb-2.5 lg:!mt-6`}>Recently changed</h2>
          <ul className={`${card} !m-0 !list-none overflow-hidden !p-0`}>{data?.recent.map((d) => <Recent key={d.id} d={d} />)}</ul>
          {data && !data.recent.length && <Empty>Nothing here yet.{can("write") && " Write the first page, or add a link."}</Empty>}</section>
        </div>
        <div className="min-w-0 max-lg:order-2">
          {!!data?.due?.length && <><h2 className={`${h2} !mb-1 lg:leading-[37px]`}>Yours to look over</h2><p className={`!mb-2.5 !mt-0 text-[13px] ${muted}`}>You own these, and they&apos;re past their check-by date.</p><ul className={`${card} !mb-6 !mt-0 !list-none overflow-hidden !p-0`}>{data.due.map((d) => <DocLine key={d.id} d={d} star={false} sub={<CheckMark d={d} />} />)}</ul></>}
          {!!data?.pinned.length && <><h2 className={`${h2} !mb-2.5 lg:leading-[37px]`}>Pinned</h2><ul className={`${card} !mb-0 !mt-0 !list-none lg:!mb-6 overflow-hidden !p-0`}>{data.pinned.map((d) => <DocLine key={d.id} d={d} star={false} sub={meta.topics(d) || "No topic"} />)}</ul></>}
          {data && (data.starred.length > 0 || !data.pinned.length) && <div className={data.starred.length ? "" : "max-lg:hidden"}><h2 className={`${h2} !mb-2.5 lg:leading-[37px]`}>Your starred docs</h2>
            {data.starred.length ? <ul className={`${card} !m-0 !list-none overflow-hidden !p-0`}>{data.starred.map((d) => <DocLine key={d.id} d={d} sub={meta.topics(d) || "No topic"} />)}</ul> : <div className={card}><Empty>Tap the star on a doc to keep it here.</Empty></div>}</div>}
        </div>
      </div>
    </Page>
  );
}
