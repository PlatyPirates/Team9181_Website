"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { money, type MyGifts } from "@/lib/purchases";
import { answerSponsor } from "../actions";
import { btnCta, btnGhost, btnSmall, errorBox, inputCls, muted, panel, sectionTitle } from "@/app/portal/sponsors/_components/ui";

/** My gifts so far and, past the sponsor amount, the choice to be listed as a sponsor. */
export default function GiftCard({ g, name }: { g: MyGifts; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState(g.display_name ?? name);
  const eligible = g.total >= g.sponsor_at;
  const asking = eligible && (!g.listing || editing);
  const answer = (yes: boolean) => start(async () => {
    const r = await answerSponsor(yes, shown);
    if (r.error) return setError(r.error);
    setError(""); setEditing(false); router.refresh();
  });

  return (
    <section className={`${panel} mt-6 ${eligible && !g.listing ? "border-2 !border-[color:var(--p-cta-bg)]" : ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={sectionTitle}>Your gifts to the team</h2>
        <span className="font-mono text-lg font-bold tabular-nums text-[color:var(--p-text)]">{money(g.total)}</span>
      </div>
      {!eligible && !g.listing && (
        <p className={`mt-1 text-sm ${muted}`}>Thank you for giving so much to the team! From {money(g.sponsor_at)} on, you can be listed as a team sponsor if you&apos;d like.</p>
      )}
      {asking && (
        <form className="mt-2 grid gap-3" onSubmit={(e) => { e.preventDefault(); answer(true); }}>
          <p className="text-sm text-[color:var(--p-text)]">
            {g.listing ? "" : `Thank you! Your gifts have reached ${money(g.sponsor_at)}, so you can be listed as a sponsor on our public Sponsors page if you'd like. `}
            Only the name below is shown, never the amount. A Lead checks it before it goes up.
          </p>
          <label className="grid max-w-md gap-1 text-sm">
            <span className={muted}>Name to show (yours, your family&apos;s, or a business)</span>
            <input value={shown} onChange={(e) => setShown(e.target.value)} required minLength={2} maxLength={80} className={inputCls} />
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={btnCta} disabled={pending}>{pending ? "Saving…" : "Yes, list me"}</button>
            {g.listing
              ? <button type="button" className={btnGhost} disabled={pending} onClick={() => setEditing(false)}>Cancel</button>
              : <button type="button" className={btnGhost} disabled={pending} onClick={() => answer(false)}>No thanks</button>}
          </div>
        </form>
      )}
      {!asking && g.listing && (
        <div className={`mt-1 flex flex-wrap items-center gap-2 text-sm ${muted}`}>
          <span className="min-w-0 break-words">
            {g.listing === "published" ? <>You&apos;re on the Sponsors page as <b>{g.display_name}</b>. Thank you!</>
              : g.listing === "asked" ? <>A Lead will check <b>{g.display_name}</b> before it goes on the Sponsors page.</>
                : "You're not listed on the Sponsors page."}
          </span>
          {eligible && <button type="button" className={btnSmall} disabled={pending} onClick={() => setEditing(true)}>{g.listing === "published" || g.listing === "asked" ? "Change the name" : "List me"}</button>}
          {(g.listing === "published" || g.listing === "asked") && <button type="button" className={btnSmall} disabled={pending} onClick={() => answer(false)}>Don&apos;t list me</button>}
        </div>
      )}
      {error && <p className={`${errorBox} mt-3`} role="alert">{error}</p>}
    </section>
  );
}
