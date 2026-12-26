"use client";
import { SHAPES, shapeLayers, type Shape } from "@/lib/page-layout";

function Drawing({ s }: { s: Shape }) {
  return (
    <span className={`flex min-h-0 min-w-0 flex-1 gap-[3px] ${s.dir === "col" ? "flex-col" : ""}`}>
      {s.parts.map((p, i) => <span key={i} className="flex min-h-0 min-w-0" style={{ flex: `${s.dir === "row" ? p.g : 1} 1 0` }}>{p.in ? <Drawing s={p.in} /> : <span className="flex-1 rounded-[2px] bg-[color:var(--p-accent)] opacity-35 group-hover:opacity-80" />}</span>)}
    </span>
  );
}

/** Small drawings of the ready-made structures to choose from. `room`: how many more layouts deep there's space for. */
export default function LayoutPick({ title, room, onPick, onClose }: { title: string; room: number; onPick: (s: Shape) => void; onClose?: () => void }) {
  return (
    <div role="group" aria-label={title} className="portal-surface w-full max-w-[31rem] rounded-xl border-2 border-dashed border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-3 shadow-lg">
      <div className="mb-2 flex items-center justify-between gap-2"><span className="text-sm font-semibold text-[color:var(--p-text)]">{title}</span>
        {onClose && <button type="button" aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]">✕</button>}</div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {SHAPES.filter((x) => shapeLayers(x.shape) <= room).map(({ name, shape }) => (
          <button key={name} type="button" aria-label={name} title={name} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(shape)} className="group flex h-12 min-w-0 rounded-lg border border-[color:var(--p-border)] p-1 hover:border-[color:var(--p-accent)]"><Drawing s={shape} /></button>
        ))}
      </div>
    </div>
  );
}
