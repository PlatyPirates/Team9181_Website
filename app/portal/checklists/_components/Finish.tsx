"use client";
// Closing a list: what didn't come home, why it's being closed anyway, and a note for next time.
import { useState } from "react";
import { countOf, isOpen, stateOf, type List } from "@/lib/checklists";
import { change, errMsg } from "@/lib/checklists-client";
import { Sheet, bigBtn, btnCta, inputCls, lateText, lbl, lineBtn, quiet, rowLine } from "./bits";
import { useChk } from "./shell";

export function FinishSheet({ l, onClose }: { l: List; onClose: () => void }) {
  const { refresh, ops } = useChk();
  const last = l.rounds[l.rounds.length - 1]!, many = l.rounds.length > 1;
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = l.items.filter((i) => isOpen(stateOf(i, last.id, l.rounds)));
  const must = l.rounds.reduce((n, r) => n + countOf(l.items, r.id, l.rounds).must, 0);
  const waiting = ops.ops.some((o) => !o.sent && !o.bad);
  return (
    <Sheet title={`Finish ${l.title}?`} onClose={onClose}>
      <form className="grid gap-4 text-sm" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await change("chk_finish", { p_list: l.id, p_reason: reason, p_note: note }); refresh(); onClose(); } catch (x) { setErr(errMsg(x)); setBusy(false); }
      }}>
        {open.length ? (
          <section><h3 className="!mb-1 !mt-0 font-body text-sm font-bold">Still open{many ? ` in ${last.name}` : ""}: {open.length}</h3>
            <ul className="!m-0 max-h-[38vh] list-none overflow-y-auto rounded-xl border border-[color:var(--t-line)] !p-0">{open.map((i) => (
              <li key={i.id} className={`flex flex-wrap items-center gap-1.5 px-3 py-2 ${rowLine}`}><span className="min-w-0 flex-1 basis-32 break-words font-semibold">{i.title}{i.optional && <span className={`font-normal ${quiet}`}> optional</span>}</span>
                <button type="button" onClick={() => ops.add(i, { k: "mark", round: last.id, n: i.count })} className={lineBtn}>{many ? "It's here" : "Done"}</button>
                {many ? <><button type="button" onClick={() => ops.add(i, { k: "gone", round: last.id, gone: "used" })} className={lineBtn}>Used up</button><button type="button" onClick={() => ops.add(i, { k: "gone", round: last.id, gone: "left" })} className={lineBtn}>Left there</button></>
                  : <button type="button" onClick={() => ops.add(i, { k: "gone", round: last.id, gone: "skip" })} className={lineBtn}>Not needed</button>}</li>))}</ul></section>
        ) : <p className="!m-0">{must ? `Everything in ${last.name} is done.` : "Everything's done."}</p>}
        {must > 0 && <label className="grid gap-1"><span className={lbl}>{must} must-have{must === 1 ? " is" : "s are"} still open. Why finish anyway?</span><input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={inputCls} /></label>}
        <label className="grid gap-1"><span className={lbl}>For next time</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Bring a second power strip" className={inputCls} /><span className={`text-[12.5px] ${quiet}`}>Shown to whoever starts the next list from the same template.</span></label>
        {err && <p role="alert" className={`!m-0 font-semibold ${lateText}`}>{err}</p>}
        <button disabled={busy || waiting} className={`${btnCta} ${bigBtn}`}>{busy ? "Finishing…" : waiting ? "Sending your ticks first…" : "Finish the list"}</button>
      </form>
    </Sheet>
  );
}
