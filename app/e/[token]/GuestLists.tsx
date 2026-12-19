"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, buttonClass } from "@/components/ui";
import { NOTE_PROMPT, atLabel, nowMs } from "@/lib/events";
import { guestClaim, guestOrder, guestUnclaim, type GuestState } from "../actions";

export interface GuestView {
  state: "ok" | "not_yet" | "closed" | "event_over";
  opens_at?: string | null;
  event: { title: string; starts_at: string; ends_at: string; all_day: boolean; location: string | null; summary: string | null };
  lists: {
    id: string; title: string; about: string | null; closes_at: string | null; note_required: boolean; note_prompt: string | null;
    slots: {
      id: string; label: string; about: string | null; need: number | null; taken: number;
      take_orders: boolean; orders_open: boolean; orders_open_at: string | null; orders_close_at: string | null; orders_note: string | null;
      claims: { id: string; name: string; qty: number; note: string | null; mine: boolean | null }[];
      my_order: { id: string; name: string; body: string } | null;
    }[];
  }[];
}

const input = "w-full rounded border-[1.5px] border-fog bg-cream px-3 py-2 font-body text-base text-charcoal";
const small = "cursor-pointer border-0 bg-transparent p-0 text-[0.85rem] text-charcoal/70 underline hover:text-burgundy";
const NAME_KEY = "evt-guest-name";

export function GuestLists({ token, view }: { token: string; view: GuestView }) {
  const [name, setName] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser
    setName(localStorage.getItem(NAME_KEY) ?? "");
  }, []);
  const saveName = (n: string) => { setName(n); localStorage.setItem(NAME_KEY, n); };
  return (
    <div className="space-y-6">
      <Card>
        <label className="block text-[0.95rem] font-semibold">
          Your name <span className="font-normal text-charcoal/70">(so the team knows who signed up)</span>
          <input className={`${input} mt-1`} value={name} onChange={(e) => saveName(e.target.value)} maxLength={80} placeholder="First and last name" autoComplete="name" />
        </label>
      </Card>
      {view.lists.map((l) => (
        <Card key={l.id}>
          <h2 className="mb-1 text-[1.4rem]">{l.title}</h2>
          {l.about && <p className="mb-3 whitespace-pre-line text-[0.95rem] text-charcoal/80">{l.about}</p>}
          {l.closes_at && <p className="mb-3 text-[0.85rem] font-semibold text-charcoal/80">Sign-ups close {atLabel(l.closes_at)} (Central time)</p>}
          <ul className="m-0 list-none divide-y divide-fog p-0">
            {l.slots.map((s) => <Slot key={s.id} token={token} slot={s} name={name} required={l.note_required} prompt={l.note_prompt || NOTE_PROMPT} />)}
          </ul>
        </Card>
      ))}
      <p className="text-center text-[0.85rem] text-charcoal/70">You can change or remove your own sign-ups from this device.</p>
    </div>
  );
}

function Slot({ token, slot: s, name, required, prompt }: { token: string; slot: GuestView["lists"][number]["slots"][number]; name: string; required: boolean; prompt: string }) {
  const left = s.need == null ? null : Math.max(0, s.need - s.taken);
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState("1");
  const [note, setNote] = useState("");
  const [order, setOrder] = useState(s.my_order?.body ?? "");
  const [msg, setMsg] = useState<GuestState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const needName = name.trim().length < 2;
  const run = (f: () => Promise<GuestState>, done?: () => void) => start(async () => {
    const r = await f();
    setMsg(r);
    if (r.ok) done?.();
    router.refresh();
  });
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{s.label}</div>
          {s.about && <div className="text-[0.9rem] text-charcoal/75">{s.about}</div>}
          <div className="text-[0.85rem] text-charcoal/70">
            {s.need != null ? (left === 0 ? "✓ All covered" : `${s.taken} of ${s.need} · ${left} still needed`) : s.taken ? `${s.taken} signed up` : "Nobody yet"}
          </div>
        </div>
        {left !== 0 && !open && <button type="button" className={buttonClass("ghost")} onClick={() => setOpen(true)}>Sign up</button>}
      </div>
      {s.claims.length > 0 && (
        <ul className="mt-1 list-none p-0 text-[0.95rem]">
          {s.claims.map((c) => (
            <li key={c.id}>
              {c.name}{c.qty > 1 ? ` ×${c.qty}` : ""}{c.note ? <span className="text-charcoal/70"> · {c.note}</span> : null}
              {c.mine && <> <button type="button" className={small} disabled={pending} onClick={() => run(() => guestUnclaim(token, c.id))}>Remove</button></>}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[5rem_1fr_auto]">
          {(s.need == null || (left ?? 0) > 1) ? <input type="number" min={1} max={left ?? 100} value={qty} onChange={(e) => setQty(e.target.value)} className={input} aria-label="How many" /> : <span className="hidden sm:block" />}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={input} required={required}
            placeholder={`${prompt} (${required ? "required" : "optional"})`} aria-label={prompt} />
          <div className="flex gap-2">
            <button type="button" className={buttonClass("primary")} disabled={pending || needName || (required && note.trim().length < 2)}
              onClick={() => run(() => guestClaim(token, s.id, name, Number(qty) || 1, note), () => { setOpen(false); setNote(""); })}>
              {pending ? "…" : "Save"}
            </button>
            <button type="button" className={small} onClick={() => setOpen(false)}>Cancel</button>
          </div>
          {needName && <p className="m-0 text-[0.85rem] text-red-700 sm:col-span-3">Type your name at the top first.</p>}
        </div>
      )}
      {s.take_orders && (
        <div className="mt-2 rounded bg-parchment-dark p-3 text-[0.95rem]">
          <b>🍽 {s.orders_open ? `Orders open${s.orders_close_at ? ` until ${atLabel(s.orders_close_at)}` : ""}` : s.orders_open_at && Date.parse(s.orders_open_at) > nowMs() ? `Orders open ${atLabel(s.orders_open_at)}` : "Orders are closed"}</b>
          {s.orders_note && <p className="m-0 mt-1 whitespace-pre-line">{s.orders_note}</p>}
          {s.orders_open ? (
            <div className="mt-2 space-y-2">
              <textarea value={order} onChange={(e) => setOrder(e.target.value)} rows={2} maxLength={1000} className={input} placeholder="Your order" aria-label="Your order" />
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={buttonClass("primary")} disabled={pending || needName || !order.trim()} onClick={() => run(() => guestOrder(token, s.id, name, order))}>
                  {s.my_order ? "Update my order" : "Put in my order"}
                </button>
                {s.my_order && <button type="button" className={small} disabled={pending} onClick={() => run(() => guestOrder(token, s.id, name, ""), () => setOrder(""))}>Cancel my order</button>}
              </div>
              {needName && <p className="m-0 text-[0.85rem] text-red-700">Type your name at the top first.</p>}
            </div>
          ) : s.my_order ? <p className="m-0 mt-1">Your order: {s.my_order.body}</p> : null}
        </div>
      )}
      {msg && (msg.error || msg.message) && <p role="status" className={`m-0 mt-1 text-[0.9rem] ${msg.error ? "text-red-700" : "text-charcoal/80"}`}>{msg.error ?? msg.message}</p>}
    </li>
  );
}
