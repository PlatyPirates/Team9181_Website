"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { existingForDates, importBudget, importRows, type ImportRow } from "../actions";
import { indentLabel, parseAmount, parseDate, parseDelimited, seasonForYmd } from "@/lib/finance";
import { btnCta, btnSmall, errorBox, hintBox, inputBase, inputCls, muted } from "@/app/portal/sponsors/_components/ui";

type Kind = "expenses" | "income" | "statement" | "budget";
type Opt = { id: string; label: string; depth: number; path: string };
const NONE = "";

export default function ImportWizard({ outCats, inCats, funds, accounts, funderNames, uncatOut, uncatIn, seasons, startMonth, initialKind, canRecord, canBudget }: {
  outCats: Opt[]; inCats: Opt[]; funds: { id: string; label: string }[]; accounts: { id: string; label: string }[];
  funderNames: string[]; uncatOut: string; uncatIn: string; seasons: string[]; startMonth: number; initialKind: Kind;
  canRecord: boolean; canBudget: boolean;
}) {
  const [kind, setKind] = useState<Kind>(canRecord ? initialKind : "budget");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Record<string, string>>({});
  const [defCat, setDefCat] = useState<string>("");
  const [fundId, setFundId] = useState("");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [outNegative, setOutNegative] = useState(true);
  const [season, setSeason] = useState(seasons[1] ?? seasons[0] ?? "");
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [dupes, setDupes] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const grid = useMemo(() => parseDelimited(text), [text]);
  const header = hasHeader ? grid[0] ?? [] : (grid[0] ?? []).map((_, i) => `Column ${i + 1}`);
  const body = hasHeader ? grid.slice(1) : grid;
  const cols = header.map((h, i) => ({ i: String(i), label: h || `Column ${i + 1}` }));

  // Guess the column mapping from header names.
  const guess = (want: string[]) => cols.find((c) => want.some((w) => c.label.toLowerCase().includes(w)))?.i ?? NONE;
  const col = (k: string, want: string[]) => map[k] ?? guess(want);
  const cDate = col("date", ["date", "posted"]);
  const cDesc = col("desc", ["description", "memo", "item", "what", "details", "name"]);
  const cAmt = col("amount", ["amount", "total", "cost", "price", "budget"]);
  const cDebit = col("debit", ["debit", "withdraw", "payment", "out"]);
  const cCredit = col("credit", ["credit", "deposit", "in"]);
  const cParty = col("party", ["vendor", "payee", "store", "from", "source", "merchant"]);
  const cCat = col("cat", ["category", "type", "account", "line"]);
  const cell = (r: string[], c: string) => (c === NONE ? "" : r[Number(c)] ?? "");

  const allCats = useMemo(() => [...outCats, ...inCats], [outCats, inCats]);
  const matchCat = (name: string, dir: "out" | "in"): string | null => {
    const n = name.trim().toLowerCase();
    if (!n) return null;
    const list = dir === "out" ? outCats : inCats;
    return list.find((c) => c.path.toLowerCase() === n)?.id
      ?? list.find((c) => c.label.toLowerCase() === n)?.id
      ?? list.find((c) => n.endsWith(c.label.toLowerCase()))?.id
      ?? null;
  };
  const isFunder = (s: string) => {
    const t = s.toLowerCase();
    return funderNames.some((f) => f.length > 3 && t.includes(f.toLowerCase()));
  };

  type Prev = { n: number; date: string | null; amount: number | null; desc: string; party: string; kind: "expense" | "income"; cat: string | null; catName: string; note?: string };
  const preview: Prev[] = useMemo(() => {
    if (kind === "budget") return [];
    return body.map((r, n) => {
      const date = parseDate(cell(r, cDate));
      let amount: number | null;
      let k: "expense" | "income" = kind === "income" ? "income" : "expense";
      if (kind === "statement") {
        if (cDebit !== NONE || cCredit !== NONE) {
          const d = parseAmount(cell(r, cDebit)), c = parseAmount(cell(r, cCredit));
          if (c && Math.abs(c) > 0) { amount = Math.abs(c); k = "income"; } else { amount = d != null ? Math.abs(d) : null; k = "expense"; }
        } else {
          const a = parseAmount(cell(r, cAmt));
          amount = a == null ? null : Math.abs(a);
          k = a == null ? "expense" : (a < 0) === outNegative ? "expense" : "income";
        }
      } else {
        const a = parseAmount(cell(r, cAmt));
        amount = a == null ? null : Math.abs(a);
      }
      const catName = cell(r, cCat);
      const dir = k === "income" ? "in" : "out";
      const cat = matchCat(catName, dir) ?? (defCat && allCats.find((c) => c.id === defCat && (dir === "out" ? outCats : inCats).includes(c)) ? defCat : dir === "out" ? uncatOut : uncatIn);
      const desc = cell(r, cDesc) || cell(r, cParty);
      const note = k === "income" && kind === "statement" && isFunder(`${desc} ${cell(r, cParty)}`) ? "Looks like a sponsor or grant payment. Those are counted from Grants & Sponsors, so it's unticked." : undefined;
      return { n, date, amount, desc, party: cell(r, cParty), kind: k, cat, catName, note };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, kind, cDate, cAmt, cDebit, cCredit, cDesc, cParty, cCat, defCat, outNegative]);

  const budgetPreview = useMemo(() => {
    if (kind !== "budget") return [];
    return body.map((r, n) => {
      const name = cell(r, cCat) || cell(r, cDesc);
      const amount = parseAmount(cell(r, cAmt));
      const id = matchCat(name, "out") ?? matchCat(name, "in");
      return { n, name, amount, id };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, kind, cCat, cDesc, cAmt]);

  const autoSkip = useMemo(() => new Set(preview.filter((p) => p.note).map((p) => p.n)), [preview]);
  const skipped = (n: number) => skip.has(n) !== (autoSkip.has(n) || dupes.has(n));
  const valid = (p: Prev) => p.date && p.amount && p.amount > 0 && p.desc;

  const checkDupes = () => start(async () => {
    const existing = await existingForDates(preview.map((p) => p.date).filter(Boolean) as string[]);
    const key = (d: string, a: number, k: string) => `${d}|${a.toFixed(2)}|${k}`;
    const seen = new Map<string, number>();
    for (const e of existing) seen.set(key(e.date, e.amount, e.kind), (seen.get(key(e.date, e.amount, e.kind)) ?? 0) + 1);
    const d = new Set<number>();
    for (const p of preview) {
      if (!p.date || !p.amount) continue;
      const k = key(p.date, p.amount, p.kind);
      const left = seen.get(k) ?? 0;
      if (left > 0) { d.add(p.n); seen.set(k, left - 1); }
    }
    setDupes(d);
    setMsg({ text: d.size ? `${d.size} row${d.size === 1 ? " looks" : "s look"} already imported and ${d.size === 1 ? "was" : "were"} unticked.` : "No duplicates found." });
  });

  const run = () => start(async () => {
    if (kind === "budget") {
      const lines = budgetPreview.filter((b) => b.id && b.amount != null && b.amount >= 0 && !skip.has(b.n)).map((b) => ({ categoryId: b.id!, amount: b.amount! }));
      const r = await importBudget(season, fileName, lines);
      setMsg(r.error ? { text: r.error, bad: true } : { text: `Saved ${lines.length} budget line${lines.length === 1 ? "" : "s"} for ${season.replace("-", "–")}.` });
      if (!r.error) router.refresh();
      return;
    }
    const rows: ImportRow[] = preview.filter((p) => !skipped(p.n) && valid(p)).map((p) => ({
      date: p.date!, amount: p.amount!, description: p.desc, party: p.party || null, categoryId: p.cat!, fundId: fundId || null, kind: p.kind,
    }));
    const r = await importRows(kind, fileName, rows, accountId || null);
    setMsg(r.error ? { text: r.error, bad: true } : { text: r.message ?? "Imported." });
    if (!r.error) { setText(""); setSkip(new Set()); setDupes(new Set()); router.refresh(); }
  });

  const colSelect = (k: string, label: string, value: string, optional = true) => (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-mono uppercase tracking-[0.12em] text-[color:var(--p-accent)]">{label}</span>
      <select className={inputBase} value={value} onChange={(e) => setMap({ ...map, [k]: e.target.value })}>
        {optional && <option value={NONE}>Not in the file</option>}
        {cols.map((c) => <option key={c.i} value={c.i}>{c.label}</option>)}
      </select>
    </label>
  );
  const countOk = kind === "budget" ? budgetPreview.filter((b) => b.id && b.amount != null && !skip.has(b.n)).length : preview.filter((p) => !skipped(p.n) && valid(p)).length;
  const kinds: { k: Kind; label: string; show: boolean }[] = [
    { k: "statement", label: "Bank statement", show: canRecord },
    { k: "expenses", label: "Expenses", show: canRecord },
    { k: "income", label: "Money in", show: canRecord },
    { k: "budget", label: "Budget", show: canBudget },
  ];

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-2" role="tablist">
        {kinds.filter((x) => x.show).map((x) => (
          <button key={x.k} type="button" role="tab" aria-selected={kind === x.k} onClick={() => { setKind(x.k); setMsg(null); setSkip(new Set()); setDupes(new Set()); }}
            className={kind === x.k ? btnCta : btnSmall}>{x.label}</button>
        ))}
      </div>
      <p className={`text-sm ${muted}`}>
        {kind === "statement" && "Download your bank's transactions as CSV and upload them here. Money out becomes expenses, money in becomes income, both marked “Needs a category” unless a category column matches."}
        {kind === "expenses" && "A spreadsheet of past spending: one row per purchase with a date, a description and an amount."}
        {kind === "income" && "Fundraisers, donations and other money in. Leave out grants, sponsorships and fees: those come from their own apps."}
        {kind === "budget" && "A budget spreadsheet: one row per category with an amount. Category names are matched to yours (add missing ones in Settings first)."}
      </p>

      <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-start">
        <label className={`${btnSmall} cursor-pointer text-center`}>
          Choose a CSV file
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="sr-only" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (/\.xlsx?$/i.test(f.name)) { setMsg({ text: "Save the sheet as CSV first (File › Download › CSV, or Save As › CSV), or copy the cells and paste them here.", bad: true }); return; }
            setFileName(f.name); setText(await f.text()); setMap({}); setMsg(null);
          }} />
        </label>
        <textarea rows={4} value={text} onChange={(e) => { setText(e.target.value); setFileName(""); setMap({}); }} className={`${inputCls} font-mono text-xs`}
          placeholder="…or copy cells from Excel or Google Sheets and paste them here" aria-label="Pasted rows" />
      </div>

      {grid.length > 0 && (
        <>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} /> The first row has column names</label>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {kind !== "budget" && colSelect("date", "Date", cDate, false)}
            {kind !== "budget" && colSelect("desc", "Description", cDesc)}
            {kind === "statement" ? (
              <>
                {colSelect("amount", "Amount (one column)", cAmt)}
                {colSelect("debit", "Or: money out column", cDebit)}
                {colSelect("credit", "And: money in column", cCredit)}
              </>
            ) : colSelect("amount", "Amount", cAmt, false)}
            {kind !== "budget" && colSelect("party", kind === "income" ? "From" : "Vendor / payee", cParty)}
            {colSelect("cat", "Category", cCat, kind !== "budget")}
          </div>
          {kind === "statement" && cDebit === NONE && cCredit === NONE && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={outNegative} onChange={(e) => setOutNegative(e.target.checked)} /> Money out shows as a negative number (most banks)</label>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {kind === "budget" ? (
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-mono uppercase tracking-[0.12em] text-[color:var(--p-accent)]">Season</span>
                <select className={inputBase} value={season} onChange={(e) => setSeason(e.target.value)}>{seasons.map((s) => <option key={s} value={s}>{s.replace("-", "–")}</option>)}</select>
              </label>
            ) : (
              <>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-mono uppercase tracking-[0.12em] text-[color:var(--p-accent)]">When the category doesn&apos;t match</span>
                  <select className={inputBase} value={defCat} onChange={(e) => setDefCat(e.target.value)}>
                    <option value="">Needs a category (sort out later)</option>
                    {(kind === "income" ? inCats : outCats).map((c) => <option key={c.id} value={c.id}>{indentLabel(c)}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-mono uppercase tracking-[0.12em] text-[color:var(--p-accent)]">Account</span>
                  <select className={inputBase} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                    <option value="">Not set</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-mono uppercase tracking-[0.12em] text-[color:var(--p-accent)]">Fund</span>
                  <select className={inputBase} value={fundId} onChange={(e) => setFundId(e.target.value)}>
                    <option value="">General fund</option>
                    {funds.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>

          {kind === "statement" && <p className={hintBox}>Bank deposits from sponsors and grants are already counted once they&apos;re marked received in Grants &amp; Sponsors. Untick them here so they aren&apos;t counted twice. Rows that mention a funder&apos;s name are unticked for you.</p>}

          <div className="portal-surface max-h-[480px] overflow-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="sticky top-0 bg-[color:var(--p-surface)]">
                <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                  <th className="px-2 py-1.5">Use</th>
                  {kind === "budget" ? (<><th className="px-2 py-1.5">Category in file</th><th className="px-2 py-1.5">Matches</th><th className="px-2 py-1.5 text-right">Amount</th></>) : (
                    <><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Description</th><th className="px-2 py-1.5">Type</th><th className="px-2 py-1.5">Category</th><th className="px-2 py-1.5 text-right">Amount</th><th className="px-2 py-1.5">Season</th></>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--p-border)]">
                {kind === "budget" ? budgetPreview.map((b) => (
                  <tr key={b.n} className={!b.id || skip.has(b.n) ? "opacity-50" : ""}>
                    <td className="px-2 py-1"><input type="checkbox" checked={!!b.id && !skip.has(b.n)} disabled={!b.id} onChange={() => { const s = new Set(skip); if (s.has(b.n)) s.delete(b.n); else s.add(b.n); setSkip(s); }} aria-label="Use this row" /></td>
                    <td className="px-2 py-1">{b.name}</td>
                    <td className="px-2 py-1">{b.id ? allCats.find((c) => c.id === b.id)?.path : <span className="text-[color:var(--p-error-text)]">No match: add it in Settings</span>}</td>
                    <td className="px-2 py-1 text-right font-mono">{b.amount ?? "?"}</td>
                  </tr>
                )) : preview.map((p) => {
                  const ok = valid(p);
                  const use = ok && !skipped(p.n);
                  return (
                    <tr key={p.n} className={use ? "" : "opacity-50"}>
                      <td className="px-2 py-1"><input type="checkbox" checked={!!use} disabled={!ok} onChange={() => { const s = new Set(skip); if (s.has(p.n)) s.delete(p.n); else s.add(p.n); setSkip(s); }} aria-label="Use this row" /></td>
                      <td className="whitespace-nowrap px-2 py-1 font-mono">{p.date ?? <span className="text-[color:var(--p-error-text)]">bad date</span>}</td>
                      <td className="px-2 py-1">{p.desc || <span className="text-[color:var(--p-error-text)]">empty</span>}{p.note && <span className="block text-[#b45309]">{p.note}</span>}{dupes.has(p.n) && <span className="block text-[#b45309]">Already in the ledger</span>}</td>
                      <td className="px-2 py-1">{p.kind === "income" ? "In" : "Out"}</td>
                      <td className="px-2 py-1">{allCats.find((c) => c.id === p.cat)?.path ?? "–"}</td>
                      <td className="px-2 py-1 text-right font-mono">{p.amount != null ? p.amount.toFixed(2) : <span className="text-[color:var(--p-error-text)]">?</span>}</td>
                      <td className="px-2 py-1 font-mono">{p.date ? seasonForYmd(p.date, startMonth) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {kind !== "budget" && <button type="button" className={btnSmall} disabled={pending} onClick={checkDupes}>Check for rows already imported</button>}
            <button type="button" className={btnCta} disabled={pending || !countOk} onClick={run}>{pending ? "Working…" : kind === "budget" ? `Save ${countOk} budget lines` : `Import ${countOk} rows`}</button>
          </div>
        </>
      )}
      {msg && <p className={msg.bad ? errorBox : `text-sm ${muted}`} role="status">{msg.text}</p>}
    </div>
  );
}
