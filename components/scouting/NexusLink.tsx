"use client";
// Links the current event to Nexus with our team's QR code, and shows that code to members who want Nexus's own alerts.
// On Match day and the pit screen. The pit screen never shows the code, because people walking by could scan it.
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { errMsg, rpc } from "@/lib/inventory-client";
import type { Day } from "@/lib/match-day";
import type { TeamCode } from "@/lib/nexus";
import { qrSvgPath } from "@/lib/qr";

const NexusScan = dynamic(() => import("@/app/portal/scouting/_components/NexusScan").then((m) => m.NexusScan), { ssr: false });
const muted = "text-[color:var(--p-text-muted)]";
const btn = "min-h-[2.6em] rounded-lg border border-[color:var(--p-border-strong)] px-[0.9em] font-semibold disabled:opacity-60";
const main = `${btn} !border-transparent bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]`;

export function Qr({ text, label, className }: { text: string; label: string; className: string }) {
  const { path, size } = qrSvgPath(text);
  return <svg role="img" aria-label={label} viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" className={`rounded-lg bg-white ${className}`}><path d={path} fill="#000" /></svg>;
}

/** Without `member` it's a shared screen: it can link, and it never gets the code back. */
export function NexusLink({ day, link, member, start = false }: { day: Day; link: (c: TeamCode) => Promise<void>; member?: { manage: boolean; forget: () => Promise<void> }; start?: boolean }) {
  const [scan, setScan] = useState(start && day.linked === false), [phone, setPhone] = useState(false), [said, setSaid] = useState<string | null>(null), [bad, setBad] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const busy = useRef(false);
  // An older copy of the database doesn't say, so there's nothing to offer.
  if (day.linked === undefined || !day.active) return null;
  const say = (text: string | null, wrong = false) => { setSaid(text); setBad(wrong); };
  const got = async (c: TeamCode) => {
    if (busy.current) return;
    busy.current = true; setScan(false); say("Saving…");
    try {
      await link(c);
      const kept = c.team === 9181 && c.key;
      say(`✓ ${day.name} is linked to Nexus.${kept ? "" : ` That was team ${c.team}'s code, so scan ours too if you want alerts for our team.`}`);
      setPhone(false);
    } catch (e) { say(errMsg(e), true); }
    busy.current = false;
  };
  const show = async () => { say(null); try { setUrl(await rpc<string | null>("sct_nexus_code", { p_event: day.id })); } catch (e) { say(errMsg(e), true); } };
  const note = said && <p role={bad ? "alert" : "status"} className={`mb-0 mt-[0.6em] font-semibold ${bad ? "text-[color:var(--p-error-text)]" : ""}`}>{said}</p>;
  if (scan) return <NexusScan onEvent={got} onClose={() => setScan(false)} />;
  if (day.linked && (!member || day.handout === undefined)) return note ? <section aria-label="Nexus">{note}</section> : null;
  return (
    <section aria-label="Nexus">
      {!day.linked ? (
        <>
          <p className="mb-0"><b>Not linked to Nexus yet.</b> <span className={muted}>Scan the QR code on our team&apos;s Nexus handout to get live queue times.</span></p>
          <div className="mt-[0.6em] flex flex-wrap gap-[0.6em]">
            <button type="button" className={main} onClick={() => { say(null); setScan(true); }}>Scan the Nexus QR code</button>
            {!member && <button type="button" className={btn} aria-expanded={phone} onClick={() => setPhone(!phone)}>Use my phone</button>}
          </div>
          {phone && <div className="mt-[0.8em] flex flex-wrap items-center gap-[1em]"><Qr text={`${location.origin}/portal/scouting?nexus=1`} label="Opens the scanner on your phone" className="w-[9em]" /><p className={`m-0 min-w-0 flex-1 basis-[10em] ${muted}`}>Scan this with your phone&apos;s camera and sign in. Then scan the Nexus code there.</p></div>}
        </>
      ) : day.handout ? (
        <>
          <p className="mb-0"><b>Nexus alerts</b> <span className={muted}>Get told when we&apos;re called to the queue. You choose how in Nexus.</span></p>
          {url ? (
            <div className="mt-[0.8em] flex flex-wrap items-center gap-[1em]">
              <Qr text={url} label="Our team's Nexus QR code" className="w-44" />
              <div className="grid min-w-0 flex-1 basis-[13rem] gap-[0.6em]">
                <p className="m-0">Scan it with your phone, or <a href={url} target="_blank" rel="noreferrer" className="font-semibold underline">open it in Nexus</a> on this device.</p>
                <p className={`m-0 ${muted}`}>Only for our team. It works like a password, so don&apos;t post it.</p>
                <div className="flex flex-wrap gap-[0.6em]"><button type="button" className={btn} onClick={() => setUrl(null)}>Hide</button>{member?.manage && <button type="button" className={btn} onClick={async () => { try { await member.forget(); setUrl(null); say("Removed. The event is still linked."); } catch (e) { say(errMsg(e), true); } }}>Remove the code</button>}</div>
              </div>
            </div>
          ) : <button type="button" className={`${btn} mt-[0.6em]`} onClick={show}>Show our QR code</button>}
        </>
      ) : (
        <>
          <p className="mb-0"><b>Nexus alerts</b> <span className={muted}>Scan our team&apos;s Nexus QR code once, and everyone on the team can use it from here to get alerts.</span></p>
          <button type="button" className={`${btn} mt-[0.6em]`} onClick={() => { say(null); setScan(true); }}>Add our Nexus QR code</button>
        </>
      )}
      {note}
    </section>
  );
}
