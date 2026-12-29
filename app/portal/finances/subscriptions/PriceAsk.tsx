import Link from "next/link";
import { money2 } from "@/lib/finance";
import { ref } from "@/lib/purchases";
import { cycleUnit, type Subscription } from "@/lib/subscriptions";
import { ActButton } from "@/app/portal/purchases/_components/client";
import { answerPriceAsk } from "./actions";
import { btnCta, linkCls } from "../_components/ui";

/** The purchase behind a subscription was edited to a new price: use it here too? */
export function PriceAsk({ s, num, manage, link }: { s: Subscription; num?: number; manage: boolean; link?: boolean }) {
  if (s.price_ask == null) return null;
  const from = s.price_ask_from && num != null ? <Link href={`/portal/purchases/${s.price_ask_from}`} className={linkCls}>{ref(num)}</Link> : "The purchase";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <p className="min-w-0 flex-1 basis-72">
        {link && <><Link href={`/portal/finances/subscriptions/${s.id}`} className={`${linkCls} font-semibold`}>{s.name}</Link>: </>}
        {from} was changed to <b className="font-mono tabular-nums">{money2(s.price_ask)}</b>. Here it&apos;s still <b className="font-mono tabular-nums">{money2(s.amount)}</b>/{cycleUnit(s.cycle_months)}.
        {manage ? " Update the price?" : ""}
      </p>
      {manage && (
        <span className="flex flex-wrap items-center gap-2">
          <ActButton action={answerPriceAsk.bind(null, s.id, s.price_ask, true)} label={`Update to ${money2(s.price_ask)}`} className={btnCta} />
          <ActButton action={answerPriceAsk.bind(null, s.id, s.price_ask, false)} label={`Keep ${money2(s.amount)}`} />
        </span>
      )}
    </div>
  );
}
