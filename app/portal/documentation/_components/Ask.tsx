"use client";
// Asking for a doc that isn't here. It goes on the Wanted list in the Inbox.
import { useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { useLoad, useSave } from "./shell";
import { btnCta, linkBtn, muted } from "./ui";

interface Want { mine: boolean; others: number }

function useAsk(q: string) {
  const { data, reload } = useLoad(`want:${q}`, () => rpc<Want | null>("doc_want", { p_q: q }));
  const { save, busy, mark } = useSave();
  return { data, busy, mark, ask: (on: boolean) => save(async () => { await rpc("doc_ask", { p_q: q, p_on: on }); await reload(); }, "") };
}

export function Ask({ q }: { q: string }) {
  const { data, busy, mark, ask } = useAsk(q);
  return (
    <section className="mx-auto max-w-md px-2 pb-4 pt-9 text-center">
      <h2 className="!m-0 break-words font-display !text-[25px] font-extrabold leading-tight text-[color:var(--t-title)]">Nothing yet for “{q}”</h2>
      {data?.mine ? (
        <><p role="status" className="!mb-1 !mt-2.5 text-[15px]">✓ It&apos;s on the Wanted list. You&apos;ll get a message when there&apos;s a doc for it.</p><button type="button" disabled={busy} onClick={() => ask(false)} className={`${linkBtn} text-sm`}>Never mind</button></>
      ) : (
        <><p className="!mb-4 !mt-2.5 text-[15px]">Ask for it, and the mentors will see it on their Wanted list.</p><button type="button" disabled={busy || !data} onClick={() => ask(true)} className={`${btnCta} w-full max-w-[352px] py-3.5! text-[15px]!`}>Ask for this doc</button></>
      )}
      {!!data?.others && <p className={`!mb-0 mt-3 text-sm ${muted}`}>{data.others} other {data.others === 1 ? "person has" : "people have"} asked</p>}
      {mark && <p className="mt-2">{mark}</p>}
    </section>
  );
}

/** Under a list that does have results, which may still not have what they need. */
export function AskLine({ q }: { q: string }) {
  const [asked, setAsked] = useState(false);
  const { save, busy, mark } = useSave();
  return <p className={`mt-3 text-sm ${muted}`}>{asked ? <span role="status">✓ “{q}” is on the Wanted list.</span> : <>Not what you need? <button type="button" disabled={busy} className={linkBtn} onClick={() => save(async () => { await rpc("doc_ask", { p_q: q }); setAsked(true); }, "")}>Ask for a doc about “{q}”</button></>} {mark}</p>;
}
