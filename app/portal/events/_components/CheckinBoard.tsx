"use client";
// Organizer check-in: tap list for the crew, walk-ups, and a rotating QR code
// people scan with their own phone.
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import qrcode from "qrcode-generator";
import { kioskCode, prettyCode } from "@/lib/attendance";
import { checkPerson } from "../actions";
import { btnCta, btnGhost, btnSmall, inputCls, muted, panel } from "./ui";

export interface CrewPerson {
  id: string; name: string; note: string; helper: boolean; needsOk: boolean;
  in_at: string | null; out_at: string | null; walkup: boolean;
}

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

function useTick(ms: number) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const f = () => setT(Date.now());
    f();
    const h = setInterval(f, ms);
    return () => clearInterval(h);
  }, [ms]);
  return t;
}

export function CheckinBoard({ eventId, crew, others, canOverride, startQr }: {
  eventId: string; crew: CrewPerson[]; others: { id: string; name: string }[]; canOverride: boolean; startQr: boolean;
}) {
  const [q, setQ] = useState("");
  const [walk, setWalk] = useState("");
  const [msg, setMsg] = useState<{ id: string; text: string; needsOk?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [qr, setQr] = useState(startQr);
  const router = useRouter();

  const run = (id: string, action: "in" | "out" | "undo" | "present", override = false) => start(async () => {
    const r = await checkPerson(eventId, id, action, override);
    setMsg(r.error ? { id, text: r.error, needsOk: r.needsOk } : null);
    router.refresh();
  });

  const t = q.trim().toLowerCase();
  const shown = crew.filter((p) => !t || p.name.toLowerCase().includes(t));
  const here = crew.filter((p) => p.in_at && !p.out_at).length;
  const done = crew.filter((p) => p.out_at).length;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input className={`${inputCls} sm:max-w-xs`} placeholder="Find a name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a name" />
          <span className={`text-sm ${muted}`}>{here} here · {done} checked out · {crew.length - here - done} not yet</span>
        </div>
        <ul className="portal-surface divide-y divide-[color:var(--p-border)] rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{p.name}{p.helper && <span className={`ml-2 text-xs ${muted}`}>adult</span>}{p.walkup && <span className={`ml-2 text-xs ${muted}`}>walk-up</span>}</div>
                <div className={`text-xs ${muted}`}>
                  {p.in_at ? `In ${time(p.in_at)}` : p.note}{p.out_at ? ` · out ${time(p.out_at)}` : ""}{p.needsOk && !p.in_at ? " · no parent OK yet" : ""}
                </div>
                {msg?.id === p.id && (
                  <div className="mt-1 text-xs text-[color:var(--p-error-text)]" role="alert">
                    {msg.text}
                    {msg.needsOk && canOverride && <button type="button" className={`${btnSmall} ml-2`} onClick={() => run(p.id, "in", true)}>Let them in anyway</button>}
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                {!p.in_at && <button type="button" disabled={pending} className={btnCta} onClick={() => run(p.id, "in")}>Check in</button>}
                {p.in_at && !p.out_at && <button type="button" disabled={pending} className={btnGhost} onClick={() => run(p.id, "out")}>Check out</button>}
                {p.in_at && <button type="button" disabled={pending} className={btnSmall} onClick={() => run(p.id, "undo")} title="Undo the last tap">Undo</button>}
              </div>
            </li>
          ))}
          {!shown.length && <li className={`px-3 py-4 text-sm ${muted}`}>Nobody matches.</li>}
        </ul>
        <div className={`${panel} space-y-2`}>
          <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Walk-up</h2>
          <p className={`text-sm ${muted}`}>Someone came who didn&apos;t sign up? Check them in here.</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select className={inputCls} value={walk} onChange={(e) => setWalk(e.target.value)} aria-label="Walk-up">
              <option value="">Pick a member…</option>
              {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <button type="button" className={btnCta} disabled={!walk || pending} onClick={() => { run(walk, "in"); setWalk(""); }}>Check in</button>
          </div>
          {msg && !crew.some((c) => c.id === msg.id) && <p className="text-sm text-[color:var(--p-error-text)]" role="alert">{msg.text}</p>}
        </div>
        <p className={`text-xs ${muted}`}>Forgot to check people out? That&apos;s OK: when you mark the crew list Done, anyone still checked in gets hours to the end of their shift.</p>
      </div>
      <aside className="min-w-0">
        {qr ? <EventQr eventId={eventId} onHide={() => setQr(false)} /> : (
          <div className={`${panel} space-y-2 text-center`}>
            <p className="text-sm">Let people check themselves in with their phone.</p>
            <button type="button" className={btnCta} onClick={() => setQr(true)}>Show the QR code</button>
          </div>
        )}
      </aside>
    </div>
  );
}

function EventQr({ eventId, onHide }: { eventId: string; onHide: () => void }) {
  const [secret, setSecret] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/portal/events/${eventId}/checkin/secret`).then(async (r) => {
      if (!live) return;
      if (r.ok) setSecret(((await r.json()) as { secret: string }).secret);
      else setErr("Couldn't load the QR code.");
    }).catch(() => live && setErr("Couldn't load the QR code."));
    return () => { live = false; };
  }, [eventId]);
  const now = useTick(1000);
  const w = Math.floor((now || 0) / 60000);
  const left = 60 - Math.floor(((now || 0) / 1000) % 60);
  const [code, setCode] = useState<{ w: number; code: string } | null>(null);
  useEffect(() => {
    if (!secret || !now) return;
    let live = true;
    kioskCode(secret, w).then((c) => { if (live) setCode({ w, code: c }); });
    return () => { live = false; };
  }, [secret, w, now]);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const url = code ? `${origin}/portal/events/${eventId}/here/${code.code}` : "";
  const cells = useMemo(() => {
    if (!url) return null;
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [url]);
  return (
    <div className={`${panel} text-center`}>
      {err ? <p className="text-sm text-[color:var(--p-error-text)]">{err}</p> : (
        <>
          <div className="rounded-2xl bg-white p-3">
            {cells ? (
              <svg viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`} className="block aspect-square w-full" role="img" aria-label="QR code to check in">
                <path d={cells.d} fill="#111" shapeRendering="crispEdges" />
              </svg>
            ) : <div className="aspect-square w-full" />}
          </div>
          <div className="mx-auto mt-2 h-1 overflow-hidden rounded-full bg-[color:var(--p-border)]">
            <div className="h-full bg-[color:var(--p-accent)] transition-[width] duration-1000 ease-linear" style={{ width: `${(left / 60) * 100}%` }} />
          </div>
          <p className="mt-2 font-semibold">Scan to check in or out</p>
          <p className="mt-1 font-mono text-3xl font-extrabold tracking-[0.18em] text-[color:var(--p-accent)]">{code ? prettyCode(code.code) : "···-···"}</p>
          <p className={`mt-1 text-xs ${muted}`}>The code changes every minute and stays good for 10.</p>
        </>
      )}
      <button type="button" className={`${btnSmall} mt-3`} onClick={onHide}>Hide</button>
    </div>
  );
}
