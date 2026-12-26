// Layouts in the page editor: sections side by side or stacked. A section can be split again.
import { Node, mergeAttributes, type Editor } from "@tiptap/react";
import { Fragment, type Node as PMNode, type Schema } from "@tiptap/pm/model";
import { NodeSelection, TextSelection, type EditorState } from "@tiptap/pm/state";
import { MAX_CELLS, MAX_LAYERS, cellShare, layDir, shapeLayers, type LayDir, type Shape } from "@/lib/page-layout";

export const Layout = Node.create({
  name: "layout", group: "block", content: "cell+", isolating: true, selectable: false,
  addAttributes: () => ({ dir: { default: "row", parseHTML: (e: HTMLElement) => layDir(e.dataset.lay), renderHTML: (a: Record<string, unknown>) => ({ "data-lay": layDir(a.dir) }) } }),
  parseHTML: () => [{ tag: "div[data-lay]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes), 0],
});

const blank = (n: PMNode | null | undefined) => n?.type.name === "paragraph" && !n.content.size;

export const Cell = Node.create({
  name: "cell", content: "block+", isolating: true, selectable: false,
  addAttributes: () => ({ g: { default: 2, parseHTML: (e: HTMLElement) => cellShare(Number(e.dataset.g)), renderHTML: (a: Record<string, unknown>) => ({ "data-g": cellShare(a.g) }) } }),
  parseHTML: () => [{ tag: "div[data-cell]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes({ "data-cell": "" }, HTMLAttributes), 0],
  // An empty section offers a photo or video. The page listens for "cell-add".
  addNodeView: () => ({ node, editor, getPos }) => {
    const dom = document.createElement("div"), contentDOM = document.createElement("div"), bar = document.createElement("div");
    dom.dataset.cell = ""; contentDOM.className = "cell-body"; bar.className = "cell-add"; bar.contentEditable = "false";
    for (const [kind, text] of [["file", "Photo or video"], ["media", "From Media"]] as const) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = text;
      b.addEventListener("click", () => {
        const pos = getPos();
        if (pos === undefined) return;
        editor.commands.setTextSelection(pos + 2);
        dom.dispatchEvent(new CustomEvent("cell-add", { bubbles: true, detail: kind }));
      });
      bar.append(b);
    }
    dom.append(contentDOM, bar);
    const show = (n: PMNode) => { dom.style.setProperty("--g", String(cellShare(n.attrs.g))); bar.hidden = !(n.childCount === 1 && blank(n.firstChild)); };
    show(node);
    return {
      dom, contentDOM,
      update: (n) => { if (n.type.name !== "cell") return false; show(n); return true; },
      stopEvent: (e) => bar.contains(e.target as globalThis.Node | null),
      ignoreMutation: (m) => m.type !== "selection" && !contentDOM.contains(m.target),
    };
  },
});

/** The section around a place in the page, the layout it's in, and the whole layout that one is part of. */
function find(state: EditorState, at?: number) {
  const $p = at === undefined ? state.selection.$from : state.doc.resolve(Math.min(at, state.doc.content.size));
  let d = $p.depth;
  while (d > 0 && $p.node(d).type.name !== "cell") d--;
  if (!d) return null;
  let layers = 0;
  for (let i = d; i > 0; i--) if ($p.node(i).type.name === "layout") layers++;
  let top = 1;
  while ($p.node(top).type.name !== "layout") top++;
  return { cell: $p.node(d), pos: $p.before(d), at: $p.index(d - 1), layout: $p.node(d - 1), layPos: $p.before(d - 1), layers, whole: $p.node(top), wholePos: $p.before(top) };
}

export interface CellInfo { at: number; of: number; dir: LayDir; g: number; /** How many more layouts deep it can be split. */ room: number; canAdd: boolean }
export function cellInfo(state: EditorState, at?: number): CellInfo | null {
  const f = find(state, at);
  return f && { at: f.at, of: f.layout.childCount, dir: layDir(f.layout.attrs.dir), g: cellShare(f.cell.attrs.g), room: MAX_LAYERS - f.layers, canAdd: f.layout.childCount < MAX_CELLS };
}

const cellOf = (s: Schema, content?: Fragment) => s.nodes.cell!.create(null, content ?? s.nodes.paragraph!.create());
const go = (e: Editor, tr: EditorState["tr"], at: number) => { e.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)))).scrollIntoView()); e.view.focus(); };

function build(s: Schema, shape: Shape, first?: Fragment): PMNode {
  return s.nodes.layout!.create({ dir: shape.dir }, shape.parts.map((p, i) => {
    const inside = i ? undefined : first;
    return s.nodes.cell!.create({ g: p.g }, p.in ? build(s, p.in, inside) : inside ?? s.nodes.paragraph!.create());
  }));
}

/** Adds a layout at the cursor. Inside a section, it splits that section, and what was there goes in the first part. */
export function putLayout(e: Editor, shape: Shape) {
  const { state } = e, { schema, selection, tr } = state, f = find(state);
  let at: number, lay: PMNode, skip = false;
  if (f) {
    if (f.layers + shapeLayers(shape) > MAX_LAYERS) return;
    skip = !(f.cell.childCount === 1 && blank(f.cell.firstChild));
    lay = build(schema, shape, f.cell.content); at = f.pos + 1;
    tr.replaceWith(at, at + f.cell.content.size, lay);
  } else {
    const { $from } = selection, own = $from.depth ? $from.node(1) : null, start = own ? $from.before(1) : selection.to;
    lay = build(schema, shape);
    if (own && blank(own)) { at = start; tr.replaceWith(start, start + own.nodeSize, lay); }
    else { at = own ? start + own.nodeSize : start; tr.insert(at, lay); }
  }
  // The cursor goes in the first empty section.
  let to = at;
  lay.descendants((n, pos) => { if (to === at && n.type.name === "cell" && n.childCount === 1 && blank(n.firstChild)) to = at + 1 + pos + 2; });
  go(e, tr, skip && to === at ? at + 3 : to);
}

export function addCell(e: Editor) {
  const f = find(e.state);
  if (!f || f.layout.childCount >= MAX_CELLS) return;
  const at = f.pos + f.cell.nodeSize;
  go(e, e.state.tr.insert(at, cellOf(e.state.schema)), at + 2);
}

export function setShare(e: Editor, by: number) {
  const f = find(e.state);
  if (f) e.view.dispatch(e.state.tr.setNodeAttribute(f.pos, "g", cellShare(cellShare(f.cell.attrs.g) + by)));
}

/** What's in these sections, without the empty lines, ready to go where the layout was. */
function loose(s: Schema, cells: PMNode[]) {
  const all: PMNode[] = [];
  cells.forEach((c) => c.forEach((n) => { if (!blank(n)) all.push(n); }));
  return all.length ? all : [s.nodes.paragraph!.create()];
}

/** Deletes the section. A layout with one section left isn't a layout, so what's in that one goes back in the page. */
export function removeCell(e: Editor) {
  const f = find(e.state);
  if (!f) return;
  const { tr, schema } = e.state;
  if (f.layout.childCount > 2) { go(e, tr.delete(f.pos, f.pos + f.cell.nodeSize), f.pos); return; }
  const rest: PMNode[] = [];
  f.layout.forEach((c, _o, i) => { if (i !== f.at) rest.push(c); });
  go(e, tr.replaceWith(f.layPos, f.layPos + f.layout.nodeSize, loose(schema, rest)), f.layPos + 1);
}

/** Removes the whole layout and leaves what was in its sections, in order. */
export function unpackLayout(e: Editor) {
  const f = find(e.state);
  if (!f) return;
  const all: PMNode[] = [], walk = (l: PMNode) => l.forEach((c) => c.forEach((n) => { if (n.type.name === "layout") walk(n); else if (!blank(n)) all.push(n); }));
  walk(f.whole);
  go(e, e.state.tr.replaceWith(f.wholePos, f.wholePos + f.whole.nodeSize, all.length ? all : e.state.schema.nodes.paragraph!.create()), f.wholePos + 1);
}

/** Moves the whole layout past what's above or below it. */
export function moveLayout(e: Editor, up: boolean) {
  const f = find(e.state);
  if (!f) return;
  const { doc, tr, selection } = e.state, end = f.wholePos + f.whole.nodeSize, other = up ? doc.resolve(f.wholePos).nodeBefore : doc.resolve(end).nodeAfter;
  if (!other) return;
  const by = up ? -other.nodeSize : other.nodeSize;
  tr.delete(f.wholePos, end).insert(f.wholePos + by, f.whole);
  const at = selection.from + by;
  e.view.dispatch(tr.setSelection(selection instanceof NodeSelection ? NodeSelection.create(tr.doc, at) : TextSelection.near(tr.doc.resolve(at))).scrollIntoView());
  e.view.focus();
}
