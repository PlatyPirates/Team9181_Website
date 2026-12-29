import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { CARRIERS, SHIP_STATUS, trackUrl, type LiveCarrier, type Shipment } from "@/lib/tracking";
import { shortDate } from "@/lib/purchases";
import { addTracking, checkNow, removeTracking } from "../actions";
import { ActButton } from "./client";
import { CopyNumber } from "./CopyNumber";
import { Field, faint, inputCls, linkCls, muted, panel, sectionTitle } from "./ui";

export const shipName = (s: Pick<Shipment, "carrier" | "number">) => (s.number ? `${s.carrier === "other" ? "Tracking #" : CARRIERS[s.carrier]} ${s.number}` : s.carrier === "other" ? "Tracking link" : `${CARRIERS[s.carrier]} tracking`);

/** Every package's link on one line, for lists. */
export function TrackLinks({ ships }: { ships: Shipment[] }) {
  return <>{ships.map((s) => {
    const url = trackUrl(s), label = `${CARRIERS[s.carrier] === "Other" ? "tracking" : `${CARRIERS[s.carrier]} tracking`}${s.status === "delivered" ? " (delivered)" : s.status === "out" ? " (out for delivery)" : ""}`;
    return url ? <span key={s.id}> · <a href={url} target="_blank" rel="noreferrer" className={linkCls}>{label}</a></span> : s.number ? <span key={s.id}> · tracking # {s.number}</span> : null;
  })}</>;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

/** The packages on a purchase: number, what the carrier says, and a box to add more. */
export function TrackingPanel({ id, ships, canEdit, live, planned }: { id: string; ships: Shipment[]; canEdit: boolean; /** Tell Leads that automatic updates are coming. */ planned: boolean; live: Record<LiveCarrier, boolean> }) {
  const auto = Object.values(live).some(Boolean);
  const isLive = (s: Shipment) => s.number != null && s.carrier in live && live[s.carrier as LiveCarrier];
  const checkable = ships.some((s) => isLive(s) && s.status !== "delivered");
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={sectionTitle}>Tracking</h2>
        {canEdit && checkable && <ActButton action={checkNow.bind(null, id)} label="Check now" />}
      </div>
      <ul className="mt-2 grid gap-2 text-sm">
        {ships.map((s) => {
          const url = trackUrl(s);
          return (
            <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words">
                {url ? <a href={url} target="_blank" rel="noreferrer" className={linkCls}>{shipName(s)}</a> : shipName(s)}
                {s.number && <> <CopyNumber number={s.number} /></>}
                {s.status !== "new" && <> · <b>{SHIP_STATUS[s.status]}</b>{s.delivered_on ? ` ${shortDate(s.delivered_on)}` : s.eta && s.status !== "delivered" ? `, expected ${shortDate(s.eta)}` : ""}</>}
                {s.detail && s.detail.toLowerCase() !== SHIP_STATUS[s.status].toLowerCase() && <span className={muted}> · {s.detail}</span>}
                {auto && <span className={`block text-xs ${faint}`}>
                  {isLive(s) ? s.error ?? (s.checked_at ? `Checked ${when(s.checked_at)}` : "Checked with the next update") : "Link only. Set the arrival date by hand."}
                </span>}
              </span>
              {canEdit && <ActButton action={removeTracking.bind(null, id, s.id)} label="Remove" confirm="Yes, remove it" />}
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <ActionForm action={addTracking.bind(null, id)} submitLabel="Add tracking" resetOnSave className="mt-3 grid gap-3 text-sm sm:grid-cols-[minmax(0,1fr)_10rem]">
          <Field label="Tracking numbers or links" hint="Several packages? Put each on its own line.">
            <textarea name="tracking" rows={ships.length ? 1 : 2} required maxLength={4000} className={inputCls} />
          </Field>
          <Field label="Carrier">
            <select name="carrier" className={inputCls}>
              <option value="">Work it out</option>
              {Object.entries(CARRIERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </ActionForm>
      )}
      {planned && <p className={`mt-3 text-xs ${faint}`}>Planned for the future: arrival dates that update automatically from the carrier. Only Leads see this note.</p>}
    </section>
  );
}
