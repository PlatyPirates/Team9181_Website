// Portal pages to Markdown and back, for the export button, the copies in Google Drive, and importing a .md file.
// Runs in the browser and on the server.
import { safeHref, type Rich } from "@/lib/docs";
import { MAX_CELLS, MAX_LAYERS, cellShare, layDir, pictureBox } from "@/lib/page-layout";

export const TONES = { note: "Note", tip: "Tip", warning: "Safety" } as const;
export type Tone = keyof typeof TONES;
const ALERT: Record<Tone, string> = { note: "NOTE", tip: "TIP", warning: "WARNING" };

/** Where a picture ends up in the Markdown: a file name or an address. */
export type PicName = (attrs: Record<string, unknown>) => string | null;

const esc = (s: string) => s.replace(/([\\`*_[\]<>])/g, "\\$1").replace(/^(\s*)([#+-])(\s)/, "$1\\$2$3").replace(/^(\s*\d+)([.)])(\s)/, "$1\\$2$3");

function inline(nodes: Rich[] | undefined): string {
  return (nodes ?? []).map((n) => {
    if (n.type === "hardBreak") return "\\\n";
    if (n.type !== "text" || !n.text) return "";
    const marks = n.marks ?? [], has = (t: string) => marks.some((m) => m.type === t);
    // Spaces have to sit outside the stars, or Markdown doesn't see them.
    const [, lead = "", mid = "", tail = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(n.text) ?? [];
    if (!mid) return n.text;
    let t = has("code") ? `\`${mid}\`` : esc(mid);
    if (has("bold")) t = `**${t}**`;
    if (has("italic")) t = `*${t}*`;
    if (has("strike")) t = `~~${t}~~`;
    const href = safeHref(marks.find((m) => m.type === "link")?.attrs?.href);
    if (href) t = `[${t}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
    return lead + t + tail;
  }).join("");
}

const indent = (s: string, pad: string) => s.split("\n").map((l, i) => (i && l ? pad + l : l)).join("\n");

/** `cell`: in a section of a layout, where a picture fills the width unless it has its own size. */
function block(n: Rich, pic: PicName, cell = false): string {
  const kids = () => (n.content ?? []).map((c) => block(c, pic, cell)).filter(Boolean);
  switch (n.type) {
    case "paragraph": return inline(n.content);
    case "heading": return `${"#".repeat(Number(n.attrs?.level) === 3 ? 3 : 2)} ${inline(n.content)}`;
    case "bulletList": return (n.content ?? []).map((li) => `- ${indent((li.content ?? []).map((c) => block(c, pic, cell)).join("\n\n"), "  ")}`).join("\n");
    case "orderedList": {
      const start = typeof n.attrs?.start === "number" ? n.attrs.start : 1;
      return (n.content ?? []).map((li, i) => `${start + i}. ${indent((li.content ?? []).map((c) => block(c, pic, cell)).join("\n\n"), "   ")}`).join("\n");
    }
    case "blockquote": return kids().join("\n\n").split("\n").map((l) => `> ${l}`.trimEnd()).join("\n");
    case "callout": return [`> [!${ALERT[(n.attrs?.tone as Tone) in ALERT ? (n.attrs!.tone as Tone) : "note"]}]`, ...kids().join("\n\n").split("\n").map((l) => `> ${l}`.trimEnd())].join("\n");
    case "codeBlock": return `\`\`\`${typeof n.attrs?.language === "string" ? n.attrs.language.replace(/[^\w+-]/g, "") : ""}\n${(n.content ?? []).map((c) => c.text ?? "").join("")}\n\`\`\``;
    // Markdown has no columns, but it may hold HTML, which most programs that show Markdown draw as it is. The blank
    // lines make the words inside a section count as Markdown again. fromMarkdown() reads these exact lines back.
    case "layout": {
      const cells = n.content ?? [], all = cells.reduce((s, c) => s + cellShare(c.attrs?.g), 0) || 1, row = layDir(n.attrs?.dir) === "row";
      const parts = cells.map((c) => { const g = cellShare(c.attrs?.g); return `${row ? `<td data-share="${g}" width="${Math.round((g * 100) / all)}%" valign="top">` : `<div data-share="${g}">`}\n\n${block(c, pic, true)}\n\n${row ? "</td>" : "</div>"}`; });
      return row ? `<table data-layout="row"><tr>\n${parts.join("\n")}\n</tr></table>` : `<div data-layout="col">\n${parts.join("\n")}\n</div>`;
    }
    case "cell": return kids().filter((s) => s.trim()).join("\n\n");
    case "horizontalRule": return "---";
    case "picture": {
      const src = safeHref(n.attrs?.link) ?? pic(n.attrs ?? {}), alt = String(n.attrs?.alt ?? "").replace(/[[\]\n]/g, " ");
      if (n.attrs?.video) return src ? `[Video: ${alt || "watch"}](${src.replace(/[()\s]/g, encodeURIComponent)})` : `*[Video${alt ? `: ${esc(alt)}` : ""}]*`;
      const { size: own, side } = pictureBox(n.attrs ?? {}), size = own ?? (cell && !side ? 100 : null);
      if (src && (size || side)) {
        const img = `<img src="${h(src.replace(/\s/g, encodeURIComponent))}" alt="${h(alt)}"${size ? ` width="${size}%"` : ""}${side === "left" || side === "right" ? ` align="${side}"` : ""}>`;
        return side === "center" ? `<p align="center">${img}</p>` : img;
      }
      return src ? `![${alt}](${src.replace(/[()\s]/g, encodeURIComponent)})` : alt ? `*[Picture: ${esc(alt)}]*` : "*[Picture]*";
    }
    default: return "";
  }
}

export function toMarkdown(doc: Rich, pic: PicName = () => null): string {
  return `${(doc.content ?? []).map((n) => block(n, pic)).filter((s) => s.trim()).join("\n\n")}\n`;
}

/** Labels at the top of a copy, in the form other programs read ("front matter"). */
export function frontMatter(fields: Record<string, string | number | string[] | null | undefined>): string {
  const v = (x: string | number | string[]) => (Array.isArray(x) ? `[${x.map((y) => JSON.stringify(y)).join(", ")}]` : typeof x === "number" ? x : JSON.stringify(x));
  return `---\n${Object.entries(fields).filter(([, x]) => x != null && x !== "" && !(Array.isArray(x) && !x.length)).map(([k, x]) => `${k}: ${v(x!)}`).join("\n")}\n---\n\n`;
}

// ---------------------------------------------------------------- reading Markdown
type Mark = NonNullable<Rich["marks"]>[number];
const INLINE = /(\\[\\`*_[\]<>#+\-.!)(~|])|(`+)([\s\S]*?[^`])\2(?!`)|!\[([^\]]*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)|\[((?:\\.|[^\]\\])+)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)|(\*\*|__)(?=\S)([\s\S]*?\S)\8(?!\*)|~~(?=\S)([\s\S]*?\S)~~|(\*|\b_)(?=\S)([\s\S]*?\S)\11(?![\w*])|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>)]+[^\s<>).,;:!?'"])/;

function spans(s: string, marks: Mark[], out: { nodes: Rich[]; pics: number }): void {
  let rest = s;
  const put = (text: string, m = marks) => { if (text) out.nodes.push({ type: "text", text, ...(m.length ? { marks: m } : {}) }); };
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { put(rest); return; }
    put(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
    if (m[1]) put(m[1].slice(1));
    else if (m[2]) put(m[3]!.trim() || m[3]!, [...marks.filter((x) => x.type === "link"), { type: "code" }]);
    else if (m[5] !== undefined) { out.pics++; put(m[4] ? `[Picture: ${m[4]}]` : "[Picture]", [...marks, { type: "italic" }]); }
    else if (m[6]) { const href = safeHref(m[7]); spans(m[6], href ? [...marks.filter((x) => x.type !== "link"), { type: "link", attrs: { href } }] : marks, out); }
    else if (m[8]) spans(m[9]!, [...marks, { type: "bold" }], out);
    else if (m[10]) spans(m[10], [...marks, { type: "strike" }], out);
    else if (m[11]) spans(m[12]!, [...marks, { type: "italic" }], out);
    else { const u = m[13] ?? m[14]!; put(u, marks.some((x) => x.type === "link") ? marks : [...marks, { type: "link", attrs: { href: u } }]); }
  }
}

const LIST = /^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
const LAYOUT = /^<(?:table|div) data-layout="(row|col)">(?:<tr>)?$/, CELL = /^<(?:td|div) data-share="(\d+)"[^>]*>$/, CLOSE = /^(?:<\/td>|<\/div>|<\/tr><\/table>)$/;
const IMG = /^(?:<p align="center">)?<img\s[^>]*>(?:<\/p>)?$/;

/** The layout that starts on line `at`: its sections' lines, and the line it ends on. Null if it isn't whole. */
function layoutAt(lines: string[], at: number): { cells: { g: number; lines: string[] }[]; end: number } | null {
  const cells: { g: number; lines: string[] }[] = [];
  let depth = 1, fence = "";
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i]!, t = l.trim(), f = /^(```+|~~~+)/.exec(t)?.[1];
    if (f && (!fence || t.startsWith(fence))) fence = fence ? "" : f;
    else if (!fence) {
      const cell = CELL.exec(t);
      if (cell || LAYOUT.test(t)) { depth++; if (cell && depth === 2) { cells.push({ g: cellShare(Number(cell[1])), lines: [] }); continue; } }
      else if (CLOSE.test(t)) { depth--; if (!depth) return cells.length ? { cells, end: i } : null; if (depth === 1) continue; }
    }
    if (depth > 1) cells.at(-1)?.lines.push(l);
  }
  return null;
}
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;

function blocks(lines: string[], count: { pics: number }, layer = 0): Rich[] {
  const out: Rich[] = [];
  let para: string[] = [];
  const text = (s: string): Rich[] => {
    const o = { nodes: [] as Rich[], pics: 0 };
    s.split(/(?:\\| {2,})\n/).forEach((part, i) => { if (i) o.nodes.push({ type: "hardBreak" }); spans(part.replace(/\s*\n\s*/g, " "), [], o); });
    count.pics += o.pics;
    return o.nodes;
  };
  const flush = () => { if (para.length) { const c = text(para.join("\n").trim()); out.push({ type: "paragraph", ...(c.length ? { content: c } : {}) }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const fence = /^\s{0,3}(```+|~~~+)\s*([\w+-]*)/.exec(l);
    if (fence) {
      flush();
      const body: string[] = [];
      while (++i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) body.push(lines[i]!);
      out.push({ type: "codeBlock", attrs: { language: fence[2] || null }, ...(body.join("\n") ? { content: [{ type: "text", text: body.join("\n") }] } : {}) });
      continue;
    }
    if (!l.trim()) { flush(); continue; }
    const lay = LAYOUT.exec(l.trim()), found = lay && layoutAt(lines, i);
    if (lay && found) {
      flush();
      const cells = found.cells.map((c) => ({ g: c.g, content: blocks(c.lines, count, layer + 1) }));
      // Someone may have changed the file by hand. Past what a page can hold, the words are kept and the sections aren't.
      if (cells.length > 1 && cells.length <= MAX_CELLS && layer < MAX_LAYERS) out.push({ type: "layout", attrs: { dir: lay[1] }, content: cells.map((c) => ({ type: "cell", attrs: { g: c.g }, content: c.content.length ? c.content : [{ type: "paragraph" }] })) });
      else out.push(...cells.flatMap((c) => c.content));
      i = found.end;
      continue;
    }
    if (IMG.test(l.trim())) {
      flush(); count.pics++;
      const alt = /\salt="([^"]*)"/.exec(l)?.[1]?.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      out.push({ type: "paragraph", content: [{ type: "text", text: alt ? `[Picture: ${alt}]` : "[Picture]", marks: [{ type: "italic" }] }] });
      continue;
    }
    const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) { flush(); const c = text(h[2]!); if (c.length) out.push({ type: "heading", attrs: { level: h[1]!.length > 2 ? 3 : 2 }, content: c }); continue; }
    if (HR.test(l)) { flush(); out.push({ type: "horizontalRule" }); continue; }
    if (/^\s{0,3}>/.test(l)) {
      flush();
      const q: string[] = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i]!); i++) q.push(lines[i]!.replace(/^\s{0,3}>\s?/, ""));
      i--;
      const a = /^\[!(\w+)\]\s*$/.exec(q[0] ?? "")?.[1]?.toUpperCase();
      const kids = blocks(a ? q.slice(1) : q, count), content = kids.length ? kids : [{ type: "paragraph" }];
      out.push(a ? { type: "callout", attrs: { tone: a === "TIP" ? "tip" : a === "NOTE" || a === "IMPORTANT" ? "note" : "warning" }, content } : { type: "blockquote", content });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      // The page editor has no tables, so one stays readable as plain, lined-up text.
      flush();
      const rows: string[] = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]!); i++) rows.push(lines[i]!.trim());
      i--;
      out.push({ type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: rows.join("\n") }] });
      continue;
    }
    const li = LIST.exec(l);
    if (li && (!para.length || li[2] || li[3] === "1")) {
      flush();
      const ordered = !!li[3], base = li[1]!.length, items: string[][] = [];
      for (; i < lines.length; i++) {
        const x = lines[i]!, m = LIST.exec(x), lead = /^\s*/.exec(x)![0].length;
        if (m && lead <= base + 1 && !HR.test(x)) { if (!!m[3] !== ordered) break; items.push([m[4]!]); continue; }
        if (!x.trim()) { const next = lines.slice(i + 1).find((y) => y.trim()); if (next === undefined || (/^\s*/.exec(next)![0].length <= base && !LIST.test(next))) break; items.at(-1)!.push(""); continue; }
        if (lead > base) items.at(-1)!.push(x.slice(Math.min(lead, base + (ordered ? 3 : 2))));
        else if (items.at(-1)!.at(-1) && !/^\s{0,3}(#{1,6}\s|>|```|~~~)/.test(x)) items.at(-1)!.push(x);
        else break;
      }
      i--;
      out.push({ type: ordered ? "orderedList" : "bulletList", ...(ordered ? { attrs: { start: Number(li[3]) } } : {}),
        content: items.map((it) => { const c = blocks(it, count); return { type: "listItem", content: c[0]?.type === "paragraph" ? c : [{ type: "paragraph" }, ...c] }; }) });
      continue;
    }
    para.push(l);
  }
  flush();
  return out;
}

/** Reads a .md file: its title, the page, and how many pictures it pointed to (those can't come along). */
export function fromMarkdown(md: string): { title: string | null; summary: string | null; doc: Rich; pics: number } {
  let s = md.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), title: string | null = null, summary: string | null = null;
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(s);
  if (fm) {
    s = s.slice(fm[0].length);
    const field = (k: string) => { const v = new RegExp(`^${k}:\\s*(.+)$`, "m").exec(fm[1]!)?.[1]?.trim(); if (!v) return null; try { const j: unknown = JSON.parse(v); return typeof j === "string" ? j : v; } catch { return v.replace(/^'|'$/g, ""); } };
    title = field("title"); summary = field("summary");
  }
  s = s.replace(/<!--[\s\S]*?-->/g, "").trim();
  const h1 = /^#\s+(.+)\n?/.exec(s);
  if (h1 && (!title || h1[1]!.replace(/\\/g, "").trim() === title)) { title ??= h1[1]!.replace(/\\(.)/g, "$1").trim(); s = s.slice(h1[0].length); }
  if (summary && s.trimStart().startsWith(`*${esc(summary)}*`)) s = s.trimStart().slice(esc(summary).length + 2);
  const count = { pics: 0 }, content = blocks(s.split("\n"), count);
  return { title, summary, doc: { type: "doc", content: content.length ? content : [{ type: "paragraph" }] }, pics: count.pics };
}

// ---------------------------------------------------------------- HTML, for "Save as a Google Doc"
const h = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** `room`: how many pixels wide the space for it is. */
export function toHtml(n: Rich, pic: PicName = () => null, room = 624): string {
  const kids = () => (n.content ?? []).map((c) => toHtml(c, pic, room)).join("");
  switch (n.type) {
    case "doc": return kids();
    case "text": return (n.marks ?? []).reduce((t, m) => {
      const tag = { bold: "b", italic: "i", underline: "u", strike: "s", code: "code" }[m.type], href = m.type === "link" ? safeHref(m.attrs?.href) : null;
      return tag ? `<${tag}>${t}</${tag}>` : href ? `<a href="${h(href)}">${t}</a>` : t;
    }, h(n.text ?? ""));
    case "paragraph": return `<p>${kids()}</p>`;
    case "heading": return Number(n.attrs?.level) === 3 ? `<h3>${kids()}</h3>` : `<h2>${kids()}</h2>`;
    case "hardBreak": return "<br>";
    case "bulletList": return `<ul>${kids()}</ul>`;
    case "orderedList": return `<ol start="${Number(n.attrs?.start) || 1}">${kids()}</ol>`;
    case "listItem": return `<li>${kids()}</li>`;
    case "blockquote": return `<blockquote>${kids()}</blockquote>`;
    case "callout": return `<p><b>${TONES[(n.attrs?.tone as Tone) in TONES ? (n.attrs!.tone as Tone) : "note"]}:</b></p>${kids()}`;
    case "codeBlock": return `<pre>${kids()}</pre>`;
    case "cell": return kids();
    case "layout": {
      if (layDir(n.attrs?.dir) === "col") return kids();
      const all = (n.content ?? []).reduce((s, c) => s + cellShare(c.attrs?.g), 0) || 1;
      return `<table border="0" width="${room}"><tr>${(n.content ?? []).map((c) => { const w = Math.round((room * cellShare(c.attrs?.g)) / all); return `<td width="${w}" valign="top">${toHtml(c, pic, w - 16)}</td>`; }).join("")}</tr></table>`;
    }
    case "horizontalRule": return "<hr>";
    case "picture": { const src = safeHref(n.attrs?.link) ?? pic(n.attrs ?? {}), alt = String(n.attrs?.alt ?? ""); if (n.attrs?.video) return src ? `<p><a href="${h(src)}">Video: ${h(alt || "watch it in the portal")}</a></p>` : ""; const { size, side } = pictureBox(n.attrs ?? {}); return src ? `<p${side ? ` style="text-align:${side}"` : ""}><img src="${h(src)}" alt="${h(alt)}"${size ? ` width="${Math.round((size * room) / 100)}"` : ""}></p>` : ""; }
    default: return "";
  }
}

export function picturesIn(n: Rich): Record<string, unknown>[] {
  return [...(n.type === "picture" && n.attrs ? [n.attrs] : []), ...(n.content ?? []).flatMap(picturesIn)];
}
