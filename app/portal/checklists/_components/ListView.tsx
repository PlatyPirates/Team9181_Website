"use client";
// One list: its rounds, its sections, and the details of one item beside it (a sheet on a phone).
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { aboutText, binOf, countOf, dates, dayOf, isOpen, linkKey, linksOf, stateOf, type Item, type List, type Section } from "@/lib/checklists";
import { rpc, useData } from "@/lib/checklists-client";
import { overlay } from "@/lib/checklists-store";
import { deleteList } from "../actions";
import { Bar, Confirm, Due, Empty, Faces, Loading, Sheet, TeamChip, box, chipBtn, lateText, lineBtn, quiet, solidBtn, stuckText, toast, useNames, useWide } from "./bits";
import { FinishSheet } from "./Finish";
import { ItemPanel } from "./ItemPanel";
import { ItemSheet } from "./ItemForm";
import { ChkPage, ErrorBox, useChk } from "./shell";
import { ItemRow, useTicker, type Ticker } from "./ticks";

const BACK = { href: "/portal/checklists", label: "All lists" };
type Show = "all" | "left" | "stuck" | "mine";

export default function ListView({ id }: { id: string }) {
  const { uid, version } = useChk();
  const load = useCallback(() => rpc<List | null>("chk_list", { p_list: id }), [id]);
  const { data, error, fresh, asOf } = useData<List | null>(uid, `list:${id}`, load, version);
  if (!data) return <ChkPage back={BACK} title={fresh || error ? "Checklist" : undefined}>{error ? <ErrorBox>{error}</ErrorBox> : fresh ? <ErrorBox>That list is gone, or you can&apos;t see it.</ErrorBox> : <Loading />}</ChkPage>;
  return <View key={id} raw={data} asOf={asOf} />;
}

function View({ raw, asOf }: { raw: List; asOf: number }) {
  const { uid, ops, can } = useChk();
  const names = useNames();
  const wide = useWide();
  const asked = useSearchParams().get("item");
  const l = { ...raw, items: overlay(raw.items, ops.ops, asOf, uid) };
  const first = asked ? l.rounds.find((r) => l.items.find((i) => i.id === asked)?.marks[r.id]?.stuck)?.id : undefined;
  const [pick, setRound] = useState<string | null>(first ?? null);
  const round = pick && l.rounds.some((r) => r.id === pick) ? pick : l.cur;
  const [show, setShow] = useState<Show>("all");
  const [open, setOpen] = useState<string | null>(asked);
  const [finish, setFinish] = useState(false);
  const t = useTicker({ rounds: l.rounds, round, runs: l.runs, assigned_only: l.assigned_only, ticks: l.ticks, bosses: l.bosses });
  useEffect(() => { if (asked) document.getElementById(`i-${asked}`)?.scrollIntoView({ block: "center" }); }, [asked]);

  const r = l.rounds.find((x) => x.id === round)!, c = countOf(l.items, round, l.rounds), left = c.total - c.done;
  const mine = (i: Item) => i.whose === "direct" || i.whose === "team";
  const at = (i: Item) => stateOf(i, round, l.rounds);
  const pass = (i: Item) => show === "all" || (show === "left" ? isOpen(at(i)) : show === "stuck" ? at(i) === "stuck" : mine(i));
  const nMine = l.items.filter((i) => mine(i) && isOpen(at(i))).length;
  const item = l.items.find((i) => i.id === open);
  const close = () => setOpen(null);
  const links = linksOf(l);
  const sub = <>{links.length ? <>For {links.slice(0, 3).map((k, n) => <Fragment key={linkKey(k)}>{n > 0 && "; "}{k.kind === "event" && k.opens ? <Link href={`/portal/events/${k.id}`} className="text-[color:var(--t-muted)]! underline">{k.title}</Link> : k.title}, {dates(k.start, k.end)}</Fragment>)}{links.length > 3 && `; and ${links.length - 3} more`}</> : "Just a list"}{l.bosses.length > 0 && <> · Run by {names(l.bosses)}</>}{l.staff_only && " · Mentors and Leads only"}{l.people_only && !l.staff_only && " · Only people on it can see it"}</>;
  return (
    <ChkPage back={BACK} title={l.title} sub={sub} actions={<Actions l={l} round={round} onFinish={() => setFinish(true)} />}>
      {l.finished_at && <p role="status" className={`${box} !mb-4 !mt-0 max-w-3xl p-3 text-sm`}><b>Finished {dayOf(l.finished_at)}{l.finished_by ? ` by ${names([l.finished_by])}` : ""}.</b>{l.finish_reason && <span className="block">Finished with things open: {l.finish_reason}</span>}{l.next_note && <span className="block">For next time: {l.next_note}</span>}</p>}
      {l.rounds.length > 1 && (
        <div role="group" aria-label="Round" className="portal-surface mb-3 flex w-full overflow-hidden rounded-[11px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] md:w-fit">
          {l.rounds.map((x) => { const n = countOf(l.items, x.id, l.rounds); return <button key={x.id} type="button" aria-pressed={x.id === round} onClick={() => setRound(x.id)} className={`min-h-11 min-w-0 flex-1 border-r border-[color:var(--t-band-line)] px-2 text-[13px] font-semibold leading-tight last:border-r-0 md:flex-none md:whitespace-nowrap md:px-4 ${x.id === round ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-accent)]"}`}>{x.name}<span className="font-normal opacity-85 max-md:block"><span className="max-md:hidden"> · </span>{n.done} of {n.total}</span></button>; })}
        </div>
      )}
      <Bar done={c.done} stuck={c.stuck} total={c.total} className="h-2.5" label={`${l.title}, ${r.name}`} />
      <div className="mb-3 mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="!m-0 flex flex-wrap gap-x-3 text-[13.5px]"><b>{c.done} of {c.total} done</b>{c.stuck > 0 && <b className={stuckText}>{c.stuck} stuck</b>}<span className={quiet}>{left ? `${left} left${c.optional ? `, ${c.optional} of them optional` : ""}` : c.total ? "All done" : ""}{r.due && !l.finished_at && <> · <Due r={r} left={c.must > 0} /></>}</span></p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          {([["all", "Everything"], ["left", `Left ${left}`], ["stuck", `Stuck ${c.stuck}`], ["mine", `Mine ${nMine}`]] as [Show, string][]).map(([k, n]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={`${chipBtn(show === k)} min-h-9`}>{n}</button>)}
        </div>
      </div>
      {l.sections.length > 3 && show === "all" && (
        <nav aria-label="Sections" className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1 md:hidden">{l.sections.map((s) => <button key={s.id} type="button" onClick={() => document.getElementById(`s-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })} className={`${chipBtn(false)} min-h-9`}>{s.name}</button>)}</nav>
      )}
      <div className={wide && item ? "grid grid-cols-[minmax(0,1fr)_370px] items-start gap-5" : ""}>
        <div className="min-w-0">
          {/* Starts over on another round, so what's finished there folds up. */}
          <Sections key={round} l={l} t={t} pass={pass} force={show !== "all"} keep={asked} open={open} onOpen={(i) => setOpen(open === i ? null : i)} />
        </div>
        {item && (wide ? <aside aria-label={item.title} className={`${box} sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto p-4`}><ItemPanel key={item.id} i={item} l={l} t={t} onClose={close} /></aside>
          : <Sheet title={item.title} onClose={close}><ItemPanel key={item.id} i={item} l={l} t={t} onClose={close} sheet /></Sheet>)}
      </div>
      {t.sheet}
      {finish && <FinishSheet l={l} onClose={() => setFinish(false)} />}
      {!l.items.length && <Empty>Nothing on this list yet.{l.runs && " Use Edit list to add things."}</Empty>}
      {!can("tick") && <p className={`text-sm ${quiet}`}>You can look at this list but not check things off.</p>}
    </ChkPage>
  );
}

function Sections({ l, t, pass, force, keep, open, onOpen }: { l: List; t: Ticker; pass: (i: Item) => boolean; force: boolean; keep: string | null; open: string | null; onOpen: (id: string) => void }) {
  const { round } = t.rules;
  const of = (s: Section) => l.items.filter((i) => i.section === s.id);
  const [shut, setShut] = useState<string[]>(() => l.sections.filter((s) => { const x = of(s), c = countOf(x, round, l.rounds); return x.length > 0 && c.done === c.total && !x.some((i) => i.id === keep); }).map((s) => s.id));
  const [add, setAdd] = useState<Section | null>(null);
  const any = l.items.some(pass);
  return (
    <div className="grid gap-3.5">
      {force && !any && <Empty>Nothing here.</Empty>}
      {l.sections.map((s) => {
        const items = of(s), list = items.filter(pass), c = countOf(items, round, l.rounds), off = !force && shut.includes(s.id);
        if (force && !list.length) return null;
        return (
          <section key={s.id} id={`s-${s.id}`} className={`${box} scroll-mt-4 overflow-hidden`}>
            <h2 className={`!m-0 bg-[color:var(--t-note)] ${off ? "" : "border-b border-[color:var(--t-row-line)]"}`}>
              <button type="button" aria-expanded={!off} onClick={() => setShut((x) => (x.includes(s.id) ? x.filter((y) => y !== s.id) : [...x, s.id]))} className="flex min-h-12 w-full flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2 text-left">
                <span aria-hidden className={`w-3 text-xs ${quiet}`}>{off ? "▸" : "▾"}</span>
                <span className="min-w-0 break-words font-display text-[17px] font-bold text-[color:var(--t-title)]">{s.name}</span><TeamChip name={s.subteam} />
                {s.who.length > 0 && <Faces ids={s.who} size={24} />}
                <span className="ml-auto flex items-center gap-2.5 font-body text-[13px] font-semibold">{c.stuck > 0 && <span className={stuckText}>{c.stuck} stuck</span>}<span className={c.done === c.total && c.total ? "text-[color:var(--p-text)]" : quiet}>{c.done} of {c.total}</span><span className="hidden w-24 sm:block"><Bar done={c.done} stuck={c.stuck} total={c.total} label={s.name} /></span></span>
              </button>
            </h2>
            {!off && <ul className="!m-0 list-none !p-0">{list.map((i) => <ItemRow key={i.id} i={i} t={t} on={open === i.id} onOpen={() => onOpen(i.id)} />)}
              {l.runs && !l.finished_at && !force && <li><button type="button" onClick={() => setAdd(s)} className={`min-h-11 w-full px-4 text-left text-[13px] font-semibold ${quiet} hover:bg-[color:var(--p-hint-bg)]`}>+ Add an item</button></li>}</ul>}
          </section>
        );
      })}
      {add && <ItemSheet list={l} section={add.id} onClose={() => setAdd(null)} />}
    </div>
  );
}

function Actions({ l, round, onFinish }: { l: List; round: string; onFinish: () => void }) {
  const { can, run } = useChk();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [ask, setAsk] = useState<"delete" | "over" | null>(null);
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", out); window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); window.removeEventListener("keydown", esc); };
  }, [menu]);
  const more: { label: string; href?: string; go?: () => void; bad?: boolean }[] = [
    { label: "Show on the projector", href: `/checklist-tv?list=${l.id}` },
    { label: "Print", go: () => printList(l, round) },
    ...(l.runs && can("templates") ? [{ label: "Save as a new template", go: async () => { const id = await run<string>("chk_to_template", { p_list: l.id, p_over: false, p_name: l.title }); if (id) router.push(`/portal/checklists/templates/${id}`); } }] : []),
    ...(l.runs && l.from?.edits ? [{ label: `Update the template “${l.from.name}”`, go: () => setAsk("over") }] : []),
    ...(l.runs && can("delete_lists") ? [{ label: "Delete this list", go: () => setAsk("delete"), bad: true }] : []),
  ];
  const cls = (bad?: boolean) => `block w-full min-h-11 px-4 py-2.5 text-left text-sm font-semibold no-underline hover:bg-[color:var(--p-hint-bg)] ${bad ? lateText : "text-[color:var(--p-text)]!"}`;
  return (
    <div className="flex w-full flex-wrap gap-2 sm:w-auto">
      {l.runs && !l.finished_at && <Link href={`/portal/checklists/l/${l.id}/edit`} className={`${lineBtn} flex-1 sm:flex-none`}>Edit list</Link>}
      {l.runs && (l.finished_at ? <button type="button" onClick={() => run("chk_reopen", { p_list: l.id }, "Reopened.")} className={`${lineBtn} flex-1 sm:flex-none`}>Reopen</button>
        : <button type="button" onClick={onFinish} className={`${solidBtn} min-h-10 flex-1 sm:flex-none`}>Finish</button>)}
      <div ref={wrap} className="relative">
        <button type="button" aria-label="More" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={`${lineBtn} w-11 !px-0`}>⋯</button>
        {menu && <div role="menu" className="portal-surface absolute right-0 top-full z-30 mt-1 w-64 overflow-hidden rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
          {more.map((m) => m.href ? <a key={m.label} role="menuitem" href={m.href} target="_blank" rel="noreferrer" onClick={() => setMenu(false)} className={cls()}>{m.label}</a>
            : <button key={m.label} type="button" role="menuitem" onClick={() => { setMenu(false); m.go!(); }} className={cls(m.bad)}>{m.label}</button>)}
        </div>}
      </div>
      {ask === "delete" && <Confirm title={`Delete ${l.title}?`} busy={busy} onCancel={() => setAsk(null)} onConfirm={async () => {
        setBusy(true);
        const r = await deleteList(l.id).catch(() => ({ error: "No connection. Nothing was deleted." }));
        setBusy(false);
        if (r.error) toast({ text: r.error, bad: true }); else router.push("/portal/checklists");
      }}>The list, its ticks and its photos go for good. To keep a record of it, use Finish instead.</Confirm>}
      {ask === "over" && <Confirm title={`Update “${l.from!.name}”?`} confirmLabel="Update it" onCancel={() => setAsk(null)} onConfirm={async () => { setAsk(null); await run("chk_to_template", { p_list: l.id, p_over: true, p_name: null }, "Template updated."); }}>The template gets this list&apos;s sections and items, and the next list starts from those. Its due times stay as they are. Names aren&apos;t copied.</Confirm>}
    </div>
  );
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** On paper, with a box for each round, for somewhere with no signal at all. */
function printList(l: List, round: string) {
  const w = window.open("", "_blank", "width=820,height=900");
  if (!w) { toast({ text: "Your browser blocked the print window.", bad: true }); return; }
  const rs = l.rounds.length > 1 ? l.rounds : l.rounds.filter((r) => r.id === round);
  w.document.write(`<!doctype html><title>${esc(l.title)}</title><style>@page{margin:.5in}body{margin:0;font:12px system-ui,sans-serif;color:#000}h1{font-size:22px;margin:0}h2{font-size:14px;margin:14px 0 2px;break-after:avoid}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #bbb;padding:4px;text-align:left;vertical-align:top}th{font-size:10px}.b{width:${rs.length > 1 ? 74 : 30}px}.b i{display:inline-block;width:14px;height:14px;border:1.5px solid #000;border-radius:3px;text-align:center;line-height:13px;font-style:normal}tr{break-inside:avoid}small{color:#444}</style>
<h1>${esc(l.title)}</h1><p>${esc(aboutText(l) ?? "")}</p>${l.sections.map((s) => `<h2>${esc(s.name)}</h2><table>${rs.length > 1 ? `<tr>${rs.map((r) => `<th class="b">${esc(r.name)}</th>`).join("")}<th></th></tr>` : ""}${l.items.filter((i) => i.section === s.id).map((i) => `<tr>${rs.map((r) => `<td class="b"><i>${isOpen(stateOf(i, r.id, l.rounds)) ? "" : "✓"}</i></td>`).join("")}<td>${i.count > 1 ? `<b>${i.count} ×</b> ` : ""}${esc(i.title)}${i.optional ? " <small>(optional)</small>" : ""}${binOf(i) ? ` <small>Bin ${esc(binOf(i)!)}</small>` : ""}${i.note ? `<br><small>${esc(i.note)}</small>` : ""}</td></tr>`).join("")}</table>`).join("")}`);
  w.document.close(); w.focus();
  setTimeout(() => w.print(), 200);
}
