"use client";
import Link from "next/link";
import { LOOKS, SIZES, titleOf, WIDGETS, type Item, type Size } from "@/lib/dashboard";
import { box } from "@/components/portal/look";
import WidgetIcon from "./Icon";
import { useDash } from "./ctx";
import WidgetBody, { hasGraph, homeOf, useAlarm } from "./views";

/** One widget's card. */
export default function Frame({ item, size, table, onTable, onCopy }: { item: Item; size: Size; table: boolean; onTable: () => void; onCopy?: () => void }) {
  const info = WIDGETS[item.type] ?? WIDGETS.custom, { tv, editing } = useDash(), alarm = useAlarm(item), href = tv ? null : homeOf(item), title = titleOf(item);
  const color = item.type === "custom" ? item.cfg.color ?? info.color : info.color;
  // No title bar: the widget is all countdown. The name stays for screen readers.
  const bare = !editing && !!item.cfg.look?.bare && item.type in LOOKS;
  const small = "grid size-[1.9em] shrink-0 place-items-center rounded text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]";
  return (
    <div className={`${box} flex h-full flex-col overflow-hidden text-[color:var(--p-text)] ${alarm ? "border-2! border-[#dc2626]!" : ""}`} style={{ padding: SIZES[size].pad }}>
      {bare ? <h2 className="sr-only">{title}</h2> : <div className="mb-[0.45em] flex shrink-0 items-center gap-[0.5em]">
        <span className="grid size-[1.7em] shrink-0 place-items-center rounded-md text-white" style={{ background: color }}><WidgetIcon name={info.icon} className="size-[1.1em]" /></span>
        <h2 className="m-0! min-w-0 flex-1 truncate text-[1.05em]! font-bold leading-tight text-[color:var(--p-text)]!">{href ? <Link href={href} prefetch={false} className="text-[color:var(--p-text)]! no-underline hover:underline">{title}</Link> : title}</h2>
        {hasGraph(item) && !tv && <button type="button" className={small} aria-pressed={table} title={table ? "Show the graph" : "Show the numbers"} aria-label={table ? `${title}: show the graph` : `${title}: show the numbers`} onClick={onTable}>
          <svg viewBox="0 0 24 24" className="size-[1.2em]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d={table ? "M4 4v16h16M8 16v-4M12 16V8M16 16v-6" : "M4 6h16M4 12h16M4 18h16M10 6v12"} /></svg></button>}
        {onCopy && <button type="button" className={small} title="Add to my dashboard" aria-label={`Add ${title} to my dashboard`} onClick={onCopy}><span aria-hidden className="text-[1.3em] leading-none">+</span></button>}
      </div>}
      {alarm && <p role="status" className="mb-[0.45em] shrink-0 rounded bg-[#b91c1c] px-[0.6em] py-[0.25em] font-bold text-white">{alarm}</p>}
      <div className="min-h-0 flex-1"><WidgetBody item={item} table={table} /></div>
    </div>
  );
}

