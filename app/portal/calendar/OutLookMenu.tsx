"use client";
import { useState } from "react";
import { OUT_SIZES, OUT_STYLES, type OutLook, type OutLooks, type OutStyle } from "@/lib/calendar/attendance";
import Pop, { PopHead, spotOf, type Spot } from "./Pop";
import { saveOutLooks } from "./actions";
import { Seg } from "@/components/portal/look";
import { btnSmall, muted } from "./styles";

/** Brings a day with someone out above a phone's sheet, so the change shows while you drag. */
const showDays = () => {
  const el = document.querySelector(".cal-theme .out-day") ?? document.querySelector(".cal-theme .fc-daygrid-body, .cal-theme .fc-view-harness");
  if (el) window.scrollBy({ top: el.getBoundingClientRect().top - 150 });
};

/** How "who's out" looks, with sizes. The calendar behind it changes as you go. */
export default function OutLookMenu({ looks, narrow, lead, team, onChange, className = "", onClose }: {
  looks: OutLooks; narrow: boolean; lead: boolean; team: OutLooks; onChange: (l: OutLooks) => void; className?: string;
  /** The Calendar app opens it from its own menu, so there's no button here. */ onClose?: () => void;
}) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const close = () => { setSpot(null); onClose?.(); };
  const [said, setSaid] = useState<string | null>(null);
  const key = narrow ? "phone" : "wide";
  const look = looks[key];
  const save = async (next: OutLooks | null, forTeam = false) => {
    const r = await saveOutLooks(next, forTeam);
    setSaid(r.error ?? (forTeam ? "✓ Saved for everyone who hasn't picked their own" : "✓ Saved"));
  };
  const change = (patch: Partial<OutLook>, keep = true) => {
    const next = { ...looks, [key]: { ...look, ...patch } };
    setSaid(null);
    onChange(next);
    if (keep) void save(next);
  };
  const style = look.style;

  return (
    <>
      {!onClose && <button type="button" className={className} aria-haspopup="dialog" aria-expanded={Boolean(spot)} onClick={(e) => { setSaid(null); setSpot(spotOf(e.currentTarget)); if (narrow) showDays(); }}>
        Who&apos;s out: {OUT_STYLES.find((s) => s.value === style)!.label}
      </button>}
      {(spot || onClose) && (
        <Pop spot={spot} label="How who's out looks" onClose={close} width={340} clear>
          <PopHead title="Who's out" sub={narrow ? "For phones. Computers keep their own look." : "For computers. Phones keep their own look."} onClose={close} />
          <Seg label="Look" active={style} onPick={(k) => change({ style: k as OutStyle })} items={OUT_STYLES.map((s) => ({ key: s.value, label: s.label }))} />
          <p className={`text-xs ${muted}`}>{OUT_STYLES.find((s) => s.value === style)!.hint}</p>
          {style !== "off" && OUT_SIZES[style].map((s, i) => {
            const put = (v: number, keep: boolean) => change({ [style]: look[style].map((x, j) => (j === i ? v : x)) }, keep);
            return (
              <label key={`${style}${i}`} className="grid gap-1 text-sm">
                <span className="flex justify-between"><span>{s.label}</span><span className={muted}>{look[style][i]} px</span></span>
                <input type="range" min={s.min} max={s.max} value={look[style][i]} className="h-7 w-full accent-[color:var(--p-cta-bg)]"
                  onChange={(e) => put(Number(e.target.value), false)} onPointerUp={() => void save(looks)} onKeyUp={() => void save(looks)} />
              </label>
            );
          })}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={look.mine} onChange={(e) => change({ mine: e.target.checked })} className="size-4 accent-[color:var(--p-cta-bg)]" />
            Show my answer on events
          </label>
          <div className="flex flex-wrap items-center gap-2 border-t border-[color:var(--p-border)] pt-2.5">
            <button type="button" className={btnSmall} onClick={() => { onChange(team); void save(null); }}>Use the team default</button>
            {lead && <button type="button" className={btnSmall} onClick={() => void save(looks, true)}>Make this the team default</button>}
            {said && <span role="status" className={`text-xs ${muted}`}>{said}</span>}
          </div>
        </Pop>
      )}
    </>
  );
}
