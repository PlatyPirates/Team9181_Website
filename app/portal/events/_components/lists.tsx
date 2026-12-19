"use client";
// Sign-up lists on the event page (claim slots, food orders) and the organizer editor.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NOTE_PROMPT, atLabel, fromWall, listOpen, ordersOpen, wallParts, type EvtClaim, type EvtList, type EvtOrder, type EvtSlot } from "@/lib/events";
import {
  claimSlot, deleteList, deleteOrder, guestLink, placeOrder, saveList, setOrderWindow, unclaimSlot, type ListIn,
} from "../list-actions";
import type { ActionState } from "../actions";
import { SavedNote } from "./forms";
import { Field, btnCta, btnGhost, btnSmall, inputCls, muted, panel } from "./ui";

const okText = "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]";

function useRun() {
  const [msg, setMsg] = useState<ActionState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (f: () => Promise<ActionState>, after?: (r: ActionState) => void) => start(async () => {
    const r = await f();
    setMsg(r);
    after?.(r);
    router.refresh();
  });
  return { msg, pending, run, setMsg };
}

function Msg({ m }: { m: ActionState | null }) {
  if (!m || (!m.error && !m.message)) return null;
  return <p role="status" className={`text-xs ${m.error ? "text-[color:var(--p-error-text)]" : muted}`}>{m.error ?? m.message}</p>;
}

// ---------------------------------------------------------------------------
// Event page
// ---------------------------------------------------------------------------
export interface ListsViewProps {
  eventId: string; meId: string; manages: boolean; canClaim: boolean; now: number;
  lists: EvtList[]; slots: EvtSlot[]; claims: EvtClaim[]; orders: EvtOrder[]; names: Record<string, string>;
}

export function ListsView(p: ListsViewProps) {
  if (!p.lists.length) return null;
  return (
    <div className="space-y-4">
      {p.lists.map((l) => (
        <div key={l.id} className={panel}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[color:var(--p-text)]">{l.title}</h3>
            {l.guests && <span className={`text-xs ${muted}`}>Guests can sign up too</span>}
          </div>
          {l.about && <p className={`mt-1 whitespace-pre-line text-sm ${muted}`}>{l.about}</p>}
          {(l.opens_at || l.closes_at) && (
            <p className={`mt-1 text-xs ${listOpen(l, p.now) ? muted : "font-semibold text-[color:var(--p-error-text)]"}`}>
              {l.opens_at && Date.parse(l.opens_at) > p.now ? `Opens ${atLabel(l.opens_at)}` : l.closes_at && Date.parse(l.closes_at) <= p.now ? "Sign-ups for this list are closed" : l.closes_at ? `Open until ${atLabel(l.closes_at)}` : "Open"}
              {l.opens_at && Date.parse(l.opens_at) > p.now && l.closes_at ? `, closes ${atLabel(l.closes_at)}` : ""}
            </p>
          )}
          <ul className="mt-3 divide-y divide-[color:var(--p-border)]">
            {p.slots.filter((s) => s.list_id === l.id).map((s) => <SlotRow key={s.id} slot={s} list={l} {...p} canClaim={p.canClaim && (p.manages || listOpen(l, p.now))} />)}
          </ul>
        </div>
      ))}
    </div>
  );
}

function SlotRow({ slot: s, list, eventId, meId, manages, canClaim, now, claims, orders, names }: ListsViewProps & { slot: EvtSlot; list: EvtList }) {
  const prompt = list.note_prompt || NOTE_PROMPT;
  const mine = claims.filter((c) => c.slot_id === s.id);
  const taken = mine.reduce((a, c) => a + c.qty, 0);
  const myClaim = mine.find((c) => c.member_id === meId);
  const left = s.need == null ? null : Math.max(0, s.need - taken);
  const [qty, setQty] = useState("1");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const { msg, pending, run } = useRun();
  const who = (c: EvtClaim) => c.member_id ? names[c.member_id] ?? "Someone" : `${c.guest_name} (guest)`;
  const owner = manages || !!myClaim;

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{s.label}</div>
          {s.about && <div className={`text-xs ${muted}`}>{s.about}</div>}
          <div className={`text-xs ${left === 0 ? okText : muted}`}>
            {s.need != null ? (left === 0 ? "✓ All covered" : `${taken} of ${s.need} · ${left} still needed`) : taken ? `${taken} signed up` : "Nobody yet"}
          </div>
        </div>
        {canClaim && !myClaim && left !== 0 && !open && (
          <button type="button" className={btnSmall} onClick={() => setOpen(true)}>I&apos;ll do it</button>
        )}
      </div>
      {mine.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-sm">
          {mine.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-2">
              <span>{who(c)}{c.qty > 1 ? ` ×${c.qty}` : ""}</span>
              {c.note && <span className={`text-xs ${muted}`}>· {c.note}</span>}
              {(c.member_id === meId || manages) && (
                <button type="button" className="text-xs underline" disabled={pending}
                  onClick={() => { if (c.member_id === meId || window.confirm(`Remove ${who(c)}?`)) run(() => unclaimSlot(eventId, c.id)); }}>
                  {c.member_id === meId ? "Remove me" : "Remove"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[6rem_1fr_auto]">
          {(s.need == null || (left ?? 0) > 1) ? (
            <input type="number" min={1} max={left ?? 100} value={qty} onChange={(e) => setQty(e.target.value)} className={inputCls} aria-label="How many" />
          ) : <span className="hidden sm:block" />}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={inputCls} required={list.note_required}
            placeholder={list.note_required ? `${prompt} (required)` : `${prompt} (optional)`} aria-label={prompt} />
          <div className="flex gap-2">
            <button type="button" className={btnCta} disabled={pending} onClick={() => list.note_required && note.trim().length < 2 ? run(async () => ({ error: `Fill in: ${prompt}` })) : run(() => claimSlot(eventId, s.id, Number(qty) || 1, note), (r) => { if (r.ok) { setOpen(false); setNote(""); } })}>Sign up</button>
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
      <Msg m={msg} />
      {s.take_orders && <Orders slot={s} eventId={eventId} meId={meId} owner={owner} now={now} orders={orders.filter((o) => o.slot_id === s.id)} names={names}
        runners={mine.filter((c) => c.member_id).map((c) => names[c.member_id!] ?? "Someone")} canOrder={canClaim} />}
    </li>
  );
}

function Orders({ slot: s, eventId, meId, owner, now, orders, names, runners, canOrder }: {
  slot: EvtSlot; eventId: string; meId: string; owner: boolean; now: number; orders: EvtOrder[]; names: Record<string, string>; runners: string[]; canOrder: boolean;
}) {
  const isOpen = ordersOpen(s, now);
  const mineOrder = orders.find((o) => o.member_id === meId);
  const [body, setBody] = useState(mineOrder?.body ?? "");
  const [edit, setEdit] = useState(false);
  const { msg, pending, run } = useRun();
  const name = (o: EvtOrder) => (o.member_id ? names[o.member_id] ?? "Someone" : `${o.guest_name} (guest)`);
  const all = orders.filter((o) => owner || o.member_id === meId);
  const copy = () => {
    const text = all.map((o) => `${name(o)}: ${o.body}`).join("\n");
    void navigator.clipboard?.writeText(text);
  };
  const status = isOpen
    ? `Orders open${s.orders_close_at ? ` until ${atLabel(s.orders_close_at)}` : ""}`
    : s.orders_open_at && Date.parse(s.orders_open_at) > now
      ? `Orders open ${atLabel(s.orders_open_at)}`
      : s.orders_open_at ? "Orders are closed" : "Orders aren't open yet";

  return (
    <div className="mt-2 rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className={isOpen ? okText : ""}>🍽 {status}</b>
        {owner && <button type="button" className="text-xs underline" onClick={() => setEdit(!edit)}>{edit ? "Close" : "Set order times"}</button>}
      </div>
      {s.orders_note && <p className="mt-1 whitespace-pre-line">{s.orders_note}</p>}
      {owner && edit && <OrderWindow slot={s} eventId={eventId} onDone={() => setEdit(false)} />}

      {canOrder && isOpen && (
        <div className="mt-2 space-y-2">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={1000} className={inputCls}
            placeholder="Your order, e.g. 8-ct nuggets, no pickles, lemonade" aria-label="Your order" />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btnCta} disabled={pending || !body.trim()} onClick={() => run(() => placeOrder(eventId, s.id, body))}>{mineOrder ? "Update my order" : "Put in my order"}</button>
            {mineOrder && <button type="button" className={btnGhost} disabled={pending} onClick={() => run(() => deleteOrder(eventId, mineOrder.id), () => setBody(""))}>Cancel my order</button>}
          </div>
        </div>
      )}
      {!isOpen && mineOrder && <p className="mt-1">Your order: {mineOrder.body}</p>}
      {!isOpen && canOrder && !mineOrder && s.orders_open_at && Date.parse(s.orders_open_at) <= now && (
        <p className={`mt-1 ${muted}`}>Missed it? Talk to {runners.length ? runners.join(" or ") : "an organizer"}.</p>
      )}
      <Msg m={msg} />

      {owner && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>{all.length} order{all.length === 1 ? "" : "s"}</b>
            {all.length > 0 && <button type="button" className="text-xs underline" onClick={copy}>Copy the list</button>}
          </div>
          {all.length > 0 && (
            <ul className="mt-1 space-y-1">
              {all.map((o) => (
                <li key={o.id} className="flex flex-wrap gap-x-2">
                  <span className="font-semibold">{name(o)}:</span><span className="min-w-0 whitespace-pre-line">{o.body}</span>
                  <button type="button" className="text-xs underline" disabled={pending} onClick={() => { if (window.confirm(`Remove ${name(o)}'s order?`)) run(() => deleteOrder(eventId, o.id)); }}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function OrderWindow({ slot: s, eventId, onDone }: { slot: EvtSlot; eventId: string; onDone: () => void }) {
  const o = wallParts(s.orders_open_at);
  const c = wallParts(s.orders_close_at);
  const [od, setOd] = useState(o.date);
  const [ot, setOt] = useState(o.time);
  const [cd, setCd] = useState(c.date);
  const [ct, setCt] = useState(c.time);
  const [note, setNote] = useState(s.orders_note ?? "");
  const { msg, pending, run } = useRun();
  const save = (open: string | null, close: string | null) => run(() => setOrderWindow(eventId, s.id, open, close, note), (r) => { if (r.ok) onDone(); });
  return (
    <div className="mt-2 space-y-2 rounded border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label="Opens"><input type="date" value={od} onChange={(e) => setOd(e.target.value)} className={inputCls} /></Field>
        <Field label="at"><input type="time" value={ot} onChange={(e) => setOt(e.target.value)} className={inputCls} /></Field>
        <Field label="Closes"><input type="date" value={cd} onChange={(e) => setCd(e.target.value)} className={inputCls} /></Field>
        <Field label="at"><input type="time" value={ct} onChange={(e) => setCt(e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="Note for everyone (where from, menu link, cost)">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={inputCls} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnCta} disabled={pending || !od} onClick={() => save(fromWall(od, ot || "00:00"), cd ? fromWall(cd, ct || "23:59") : null)}>Save times</button>
        <button type="button" className={btnGhost} disabled={pending} onClick={() => save(new Date().toISOString(), cd ? fromWall(cd, ct || "23:59") : null)}>Open now</button>
        {s.orders_open_at && <button type="button" className={btnGhost} disabled={pending} onClick={() => save(s.orders_open_at, new Date().toISOString())}>Close now</button>}
      </div>
      <p className={`text-xs ${muted}`}>Times are Central. When orders open, everyone going gets a heads-up and it shows on their portal home screen until they order.</p>
      <Msg m={msg} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edit page: organizer setup
// ---------------------------------------------------------------------------
const PRESETS: { label: string; list: ListIn }[] = [
  { label: "Potluck", list: { title: "Food", about: "", guests: false, opens_at: null, closes_at: null, note_required: true, note_prompt: "What dish are you bringing?", slots: [
    { label: "Main dish", about: "", need: "3", take_orders: false },
    { label: "Side dish", about: "", need: "4", take_orders: false },
    { label: "Dessert", about: "", need: "3", take_orders: false },
    { label: "Drinks", about: "", need: "2", take_orders: false },
    { label: "Plates, cups and napkins", about: "", need: "1", take_orders: false },
  ] } },
  { label: "Games", list: { title: "Games", about: "", guests: false, opens_at: null, closes_at: null, note_required: true, note_prompt: "Which game are you bringing?", slots: [
    { label: "Board or card game", about: "", need: "4", take_orders: false },
    { label: "Video game setup", about: "", need: "1", take_orders: false },
  ] } },
  { label: "Competition food", list: { title: "Competition food", about: "", guests: false, opens_at: null, closes_at: null, note_required: false, note_prompt: "", slots: [
    { label: "Friday lunch orders", about: "Collect everyone's order and pick it up", need: "1", take_orders: true },
    { label: "Saturday lunch orders", about: "Collect everyone's order and pick it up", need: "1", take_orders: true },
    { label: "Snacks and water for the pit", about: "", need: "2", take_orders: false },
  ] } },
  { label: "Blank", list: { title: "", about: "", guests: false, opens_at: null, closes_at: null, note_required: false, note_prompt: "", slots: [{ label: "", about: "", need: "", take_orders: false }] } },
];

export function ListsEditor({ eventId, lists, slots, claims, guestToken }: {
  eventId: string; lists: EvtList[]; slots: EvtSlot[]; claims: EvtClaim[]; guestToken: string | null;
}) {
  const [adding, setAdding] = useState<ListIn | null>(null);
  const anyGuests = lists.some((l) => l.guests);
  return (
    <div id="lists" className={`${panel} scroll-mt-20 space-y-4`}>
      <div>
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Sign-up lists <span className={`text-sm font-normal ${muted}`}>(optional)</span></h2>
        <p className={`text-sm ${muted}`}>Like SignUpGenius: who brings what, games, rides, or someone to run the food orders. Skip it if the event doesn&apos;t need one.</p>
      </div>
      {lists.map((l) => (
        <ListForm key={l.id} eventId={eventId} initial={{
          id: l.id, title: l.title, about: l.about ?? "", guests: l.guests, opens_at: l.opens_at, closes_at: l.closes_at,
          note_required: l.note_required, note_prompt: l.note_prompt ?? "",
          slots: slots.filter((s) => s.list_id === l.id).map((s) => ({ id: s.id, label: s.label, about: s.about ?? "", need: s.need?.toString() ?? "", take_orders: s.take_orders })),
        }} claimed={new Set(claims.map((c) => c.slot_id))} />
      ))}
      {adding ? (
        <ListForm eventId={eventId} initial={adding} claimed={new Set()} onDone={() => setAdding(null)} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">+ Add a list:</span>
          {PRESETS.map((p) => <button key={p.label} type="button" className={btnSmall} onClick={() => setAdding(structuredClone(p.list))}>{p.label}</button>)}
        </div>
      )}
      {anyGuests && <GuestLinkBox eventId={eventId} token={guestToken} />}
    </div>
  );
}

function ListForm({ eventId, initial, claimed, onDone }: { eventId: string; initial: ListIn; claimed: Set<string>; onDone?: () => void }) {
  const [l, setL] = useState(initial);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  const up = (i: number, p: Partial<ListIn["slots"][number]>) => setL((x) => ({ ...x, slots: x.slots.map((s, k) => (k === i ? { ...s, ...p } : s)) }));
  return (
    <div className="space-y-3 rounded-lg border border-[color:var(--p-border)] p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="List name"><input value={l.title} onChange={(e) => setL({ ...l, title: e.target.value })} maxLength={100} className={inputCls} placeholder="Food" /></Field>
        <Field label="Instructions (optional)"><input value={l.about} onChange={(e) => setL({ ...l, about: e.target.value })} maxLength={1000} className={inputCls} placeholder="Label your dish with allergens" /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={l.guests} onChange={(e) => setL({ ...l, guests: e.target.checked })} className="mt-1" />
        <span>People without a portal account can sign up with the guest link (they just type their name)</span>
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_auto] sm:items-end">
        <Field label="Comment box on each sign-up">
          <input value={l.note_prompt} onChange={(e) => setL({ ...l, note_prompt: e.target.value })} maxLength={120} className={inputCls} placeholder={NOTE_PROMPT} />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={l.note_required} onChange={(e) => setL({ ...l, note_required: e.target.checked })} /> Required
        </label>
      </div>
      <ListWindow opens={l.opens_at} closes={l.closes_at} onChange={(opens_at, closes_at) => setL({ ...l, opens_at, closes_at })} />
      <div className="space-y-2">
        {l.slots.map((s, i) => (
          <div key={s.id ?? `n${i}`} className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_2fr_0.8fr_auto_auto]">
            <Field label="Slot"><input value={s.label} onChange={(e) => up(i, { label: e.target.value })} maxLength={120} className={inputCls} placeholder="Side dish" /></Field>
            <Field label="Details"><input value={s.about} onChange={(e) => up(i, { about: e.target.value })} maxLength={500} className={inputCls} placeholder="Optional" /></Field>
            <Field label="How many"><input type="number" min={1} value={s.need} onChange={(e) => up(i, { need: e.target.value })} className={inputCls} placeholder="Any" /></Field>
            <label className="flex items-end gap-1.5 pb-2 text-xs" title="Whoever signs up for this slot opens and closes an order window; everyone going puts in their order in the app.">
              <input type="checkbox" checked={s.take_orders} onChange={(e) => up(i, { take_orders: e.target.checked })} /> Takes food orders
            </label>
            <div className="flex items-end">
              <button type="button" className={btnSmall} onClick={() => {
                if (s.id && claimed.has(s.id) && !window.confirm("People signed up for this. Remove it anyway?")) return;
                setL({ ...l, slots: l.slots.filter((_, k) => k !== i) });
              }}>Remove</button>
            </div>
          </div>
        ))}
        <button type="button" className={btnSmall} onClick={() => setL({ ...l, slots: [...l.slots, { label: "", about: "", need: "", take_orders: false }] })}>+ Add a slot</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnCta} disabled={pending}
          onClick={() => start(async () => { const r = await saveList(eventId, l); setState(r); if (r.ok) { if (!l.id && r.id) setL({ ...l, id: r.id }); onDone?.(); router.refresh(); } })}>
          {pending ? "Saving…" : "Save list"}
        </button>
        {l.id ? (
          <button type="button" className={btnGhost} disabled={pending}
            onClick={() => { if (window.confirm(`Remove the "${l.title}" list and everyone's sign-ups on it?`)) start(async () => { const r = await deleteList(eventId, l.id!); setState(r); router.refresh(); }); }}>
            Remove list
          </button>
        ) : onDone && <button type="button" className={btnGhost} onClick={onDone}>Cancel</button>}
        <SavedNote state={state} />
      </div>
    </div>
  );
}

function GuestLinkBox({ eventId, token: t0 }: { eventId: string; token: string | null }) {
  const [token, setToken] = useState(t0);
  const [copied, setCopied] = useState(false);
  const { msg, pending, run } = useRun();
  const url = token && typeof window !== "undefined" ? `${window.location.origin}/e/${token}` : "";
  return (
    <div className="space-y-2 rounded-lg border border-dashed border-[color:var(--p-border-strong)] p-3">
      <h3 className="font-semibold text-[color:var(--p-text)]">Guest link</h3>
      <p className={`text-sm ${muted}`}>Send this to family or friends without a portal account. They see only the lists marked for guests, and sign up by typing their name. It works while the event is open for sign-up.</p>
      {token ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input readOnly value={url} className={`${inputCls} font-mono text-xs`} onFocus={(e) => e.target.select()} aria-label="Guest link" />
          <button type="button" className={btnCta} onClick={() => { void navigator.clipboard?.writeText(url); setCopied(true); }}>{copied ? "✓ Copied" : "Copy"}</button>
          <button type="button" className={btnGhost} disabled={pending}
            onClick={() => { if (window.confirm("Make a new link? The old one stops working.")) run(() => guestLink(eventId, true), (r) => { if ("token" in r && r.token) setToken(r.token as string); setCopied(false); }); }}>New link</button>
        </div>
      ) : (
        <button type="button" className={btnCta} disabled={pending} onClick={() => run(() => guestLink(eventId), (r) => { if ("token" in r && r.token) setToken(r.token as string); })}>Make the guest link</button>
      )}
      <Msg m={msg} />
    </div>
  );
}

/** Optional start and end for taking sign-ups (Central time). */
function ListWindow({ opens, closes, onChange }: { opens: string | null; closes: string | null; onChange: (o: string | null, c: string | null) => void }) {
  const o = wallParts(opens);
  const c = wallParts(closes);
  const [od, setOd] = useState(o.date);
  const [ot, setOt] = useState(o.time);
  const [cd, setCd] = useState(c.date);
  const [ct, setCt] = useState(c.time);
  const push = (a: string, b: string, x: string, y: string) => onChange(a ? fromWall(a, b || "00:00") : null, x ? fromWall(x, y || "23:59") : null);
  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label="Sign-ups open"><input type="date" value={od} onChange={(e) => { setOd(e.target.value); push(e.target.value, ot, cd, ct); }} className={inputCls} /></Field>
        <Field label="at"><input type="time" value={ot} onChange={(e) => { setOt(e.target.value); push(od, e.target.value, cd, ct); }} className={inputCls} /></Field>
        <Field label="Sign-ups close"><input type="date" value={cd} onChange={(e) => { setCd(e.target.value); push(od, ot, e.target.value, ct); }} className={inputCls} /></Field>
        <Field label="at"><input type="time" value={ct} onChange={(e) => { setCt(e.target.value); push(od, ot, cd, e.target.value); }} className={inputCls} /></Field>
      </div>
      <p className={`mt-1 text-xs ${muted}`}>Optional, Central time. Empty = open now / until the event. Outside these times the guest link shows a &ldquo;not open&rdquo; page.</p>
    </div>
  );
}
