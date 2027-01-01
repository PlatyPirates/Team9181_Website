// Picks the useful parts out of the lines read from a receipt. Plain rules, no outside service.
// Anything unsure stays empty: a missing value is easier to spot than a wrong one.
import { addsUp, type ReceiptFields, type ReceiptItem } from "@/lib/receipts";

/** Stores the team is likely to use. Logos often can't be read, but the name or web address is usually printed again somewhere. */
const STORES: [string, RegExp][] = [
  ["Home Depot", /home ?depot/], ["Lowe's", /\blowe'?s\b/], ["Harbor Freight", /harbor ?freight/], ["Ace Hardware", /\bace ?hardware/], ["Menards", /\bmenards/],
  ["Walmart", /wal[- ]?mart/], ["Target", /\btarget\.com|^target$/], ["Costco", /\bcostco/], ["Sam's Club", /sam'?s ?club/], ["Amazon", /\bamazon(\.com)?\b/],
  ["AndyMark", /andy ?mark/], ["REV Robotics", /rev ?robotics/], ["West Coast Products", /west ?coast ?products|wcproducts/], ["CTR Electronics", /ctr[- ]?electronics|cross the road elec/],
  ["VEX Robotics", /vex ?robotics|vexpro/], ["Swerve Drive Specialties", /swerve ?drive ?specialties/], ["The Thrifty Bot", /thrifty ?bot/], ["Redux Robotics", /redux ?robotics/],
  ["McMaster-Carr", /mcmaster/], ["Grainger", /\bgrainger/], ["Fastenal", /\bfastenal/], ["SendCutSend", /send ?cut ?send/], ["DigiKey", /digi[- ]?key/], ["Mouser", /\bmouser\b/],
  ["Bambu Lab", /bambu ?lab/], ["Adafruit", /\badafruit/], ["SparkFun", /\bsparkfun/], ["SWYFT Robotics", /swy(f|t|ft|tt) ?robotics/], ["Micro Center", /micro ?center/], ["Best Buy", /\bbest ?buy/], ["Newegg", /\bnewegg/], ["Staples", /\bstaples\b/],
  ["Office Depot", /office ?depot|officemax/], ["Michaels", /\bmichaels\b/], ["Hobby Lobby", /hobby ?lobby/], ["JOANN", /\bjoann\b/], ["Dollar Tree", /dollar ?tree/], ["Dollar General", /dollar ?general/],
  ["Walgreens", /\bwalgreens/], ["CVS", /\bcvs ?(pharmacy|\.com)|cvs\/pharmacy/], ["H-E-B", /\bh-e-b\b|\bheb\.com/], ["Kroger", /\bkroger/], ["Safeway", /\bsafeway/], ["ALDI", /\baldi\b/], ["Trader Joe's", /trader ?joe/],
  ["O'Reilly Auto Parts", /o'?reilly/], ["AutoZone", /auto ?zone/], ["Tractor Supply", /tractor ?supply/], ["FedEx Office", /fedex ?office/], ["The UPS Store", /ups ?store/], ["USPS", /\busps\b/],
];

const MONEY = String.raw`-?\s?\(?\$?\s?(?:\d{1,3}(?:[,. ]\d{3})+|\d+)?[.,]\s?\d{2}\)?-?`;
/** An amount at the end of a line. Stores put a tax letter or two after it. */
const LAST = new RegExp(String.raw`(?:^|\s|:|\$|=)(${MONEY})\s*(?:[A-Z]{1,2}|\*)?$`);

/** A price and then a quantity, at the end of what comes before the line's total. */
const COLUMNS = new RegExp(String.raw`\s(${MONEY})\s*(?:ea\.?|each)?\s*[x@]?\s+([1-9]\d{0,3})(?:[.,]0+)?(?:\s?(?:ea|pcs?))?$`, "i");

const cents = (x: number) => Math.round(x * 100) / 100;
const near = (a: number, b: number) => Math.abs(a - b) < 0.015;

function value(s: string): number {
  const digits = s.replace(/\D/g, "");
  const n = Number(digits) / 100;
  return /-|\(/.test(s) ? -n : n;
}

interface Line { raw: string; key: string; label: string; amount: number | null }

/** The reader mixes up 1 and l, and 0 and O. In words, take the letter; in prices, the digit. */
function tidy(raw: string): Line {
  const s = raw.replace(/(?<=[\d.,$])[Oo](?=[\d.,]|\b)|\b[Oo](?=[.,]\d)/g, "0").replace(/(?<=\d)[.,]\s(?=\d{2}(?:\s|$))/g, ".").trim();
  const m = LAST.exec(s);
  const label = m ? s.slice(0, m.index + m[0].indexOf(m[1])).replace(/[\s:$=]+$/, "") : s;
  const key = s.toLowerCase().replace(/(?<=[a-z])1|1(?=[a-z]{2})/g, "l").replace(/(?<=[a-z])0|0(?=[a-z]{2})/g, "o");
  return { raw: s, key, label, amount: m ? value(m[1]) : null };
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

function dateIn(s: string): string | null {
  let y = 0, m = 0, d = 0, x: RegExpExecArray | null;
  s = s.replace(/^.*\d(?=(?:0\d|1[0-2])\/\d{2}\/20\d{2})/, ""); // run together with the number before it
  if ((x = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /(?<!\d)(\d{1,2})\s?([-/.])\s?(\d{1,2})\s?\2\s?(20\d{2}|\d{2}(?!\d))/.exec(s))) {
    [y, m, d] = [+x[4], +x[1], +x[3]];
    if (m > 12) [m, d] = [d, m];
  } else if ((x = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s?(\d{1,2})(?:st|nd|rd|th)?[\s,.']+(20\d{2}|\d{2}(?!\d))/i.exec(s))) [y, m, d] = [+x[3], MONTHS.indexOf(x[1].toLowerCase()) + 1, +x[2]];
  else if ((x = /(?<!\d)(\d{1,2})[\s-]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,.'-]+(20\d{2}|\d{2}(?!\d))/i.exec(s))) [y, m, d] = [+x[3], MONTHS.indexOf(x[2].toLowerCase()) + 1, +x[1]];
  else return null;
  if (y < 100) y += 2000;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  // Must be a real day, and not in the future (a day of slack for time zones).
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso || t > Date.now() + 864e5 ? null : iso;
}

const ADDRESS = /\b[a-z]{2},?\s?\d{5}\b|\(?\d{3}\)?[-. ]\s?\d{3}[-. ]\d{4}|^\d+\s+\w+.*\b(st|street|rd|road|ave|avenue|blvd|dr|drive|hwy|highway|ln|pkwy|parkway|way|suite)\b/;
const NOT_STORE = /welcome|receipt|invoice|customer|copy|store\s?#|order|sale\b|cashier|server|table|open\b|hours|\d{1,2}:\d{2}|https?:|^\W*\d|date|page|thank|:\s|www\.|tel\b|phone|terminal|\bno\b/;
const PAID = /\b(visa|master\s?card|mastercard|amex|american express|discover|debit|credit|cash|check tender|tender|card|payment|paid|paypal|apple pay|google pay|gift ?card|auth|approved|change|refund|especes)\b/;
const NOT_TOTAL = /sub|items|number|qty|saving|saved|discount|before|excl|point|weight|ship|tip\b|gratuity|payments|tax(?!.*incl)|h\.?t\.?\b|net\s?total/;
const TAX = /\b(\w*tax|taxes|t\.?v\.?a|vat|gst|hst|pst)\b|tax\s?[\dl]\b/;
const NOT_TAX = /taxable|tax\s?(id|exempt|invoice|recovery|free)|before|excl|total/;
const SUBTOTAL = /^mdse|sub[-\s]?total|net\s?total|merchandise\s?(total|sub)/;
const SHIPPING = /\b(shipping|freight|delivery|postage|handling|s&h)\b/;
const DISCOUNT = /\b(discount|coupon|promo|promotion|savings|you saved|markdown)\b/;
const NOT_ITEM = /balance|amount|total|tender|return value|\btip\b|gratuity|rounding|remaining|points|deposit due|fee\b.*\bcard|bottom of basket/;
/** $0.00 lines that are a service or a charge that wasn't made, not something that came for free. */
const NOT_FREE_ITEM = /\b(fees?|insurance|warranty|protection|gift ?wrap\w*|surcharges?|dut(y|ies)|customs|pick-?up|installation|donations?|adjustments?|due|owed|returns?|pay)\b/;

const CUSTOMER = /^(invoiced?|billed?|billing|ship(ped)?|shipping|sold|deliver(ed)?)\s?(to|address)\b/;

function storeName(lines: Line[], known: string[]): string | null {
  const all = lines.map((l) => l.key);
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const top = all.slice(0, 12).join("\n");
  for (const text of [top, all.join("\n")]) {
    for (const [name, re] of STORES) if (new RegExp(re.source, "m").test(text)) return name;
    // A name from the team's own vendor list, when it stands on a line by itself or in a web address.
    if (text === top) for (const k of known) if (plain(k).length >= 5 && all.slice(0, 12).some((l) => plain(l).includes(plain(k)))) return k;
  }
  for (const l of lines.slice(0, 8)) {
    if (CUSTOMER.test(l.key)) break; // what follows is our own name and address
    if (ADDRESS.test(l.key) || l.amount != null) break; // names come above the address
    if (NOT_STORE.test(l.key) || (l.raw.match(/[a-z]/gi)?.length ?? 0) < 2) continue;
    return l.raw.replace(/\s{2,}/g, " ").replace(/^[^\w]+|[^\w.!)']+$/g, "").slice(0, 120) || null;
  }
  return null;
}

function orderNumber(lines: Line[]): string | null {
  const kinds = [/\border\s?(?:number|no|num|id|#)?/, /\b(?:receipt|ticket|check|transaction|trans?)\s?(?:number|no|num|id|#)/];
  for (const kind of kinds) {
    for (const l of lines) {
      const m = new RegExp(kind.source + String.raw`[\s.:#]*([a-z0-9][a-z0-9-]{2,24})\b`, "i").exec(l.raw);
      if (m && (m[1].match(/\d/g)?.length ?? 0) >= 3 && !dateIn(m[1])) return m[1];
    }
  }
  return null;
}

/** "Invoice no. 10245", "#INV-SR719717", or "INVOICE" with "#1024" on one of the next lines. */
function invoiceNumber(lines: Line[]): string | null {
  const good = (s?: string) => (s && (s.match(/\d/g)?.length ?? 0) >= 3 && !dateIn(s) ? s : null);
  for (const l of lines) {
    const m = /\binvoice\s?(?:number|num|no|id|#)?[\s.:#]*([a-z0-9][a-z0-9-]{2,24})\b(?![/.]\d)/i.exec(l.raw) ?? /(?:^|[\s#])(inv[-#\s]?[a-z0-9-]*\d{3}[a-z0-9-]*)/i.exec(l.raw);
    if (good(m?.[1])) return m![1];
  }
  for (let i = 0; i < lines.length; i++) {
    if (!/\binvoice\s?(?:number|num|no|#)?[.:]?$/i.test(lines[i].raw)) continue;
    for (const l of lines.slice(i + 1, i + 3)) {
      const m = /#\s?([a-z0-9][a-z0-9-]{2,24})\b/i.exec(l.raw);
      if (good(m?.[1])) return m![1];
    }
  }
  return null;
}

/** One priced line, split into its parts: "2 AM-1234 Wheel  5.00  10.00". */
function item(label: string, amount: number): ReceiptItem {
  let s = label.replace(/\s{2,}/g, "  ").trim(), qty = 1, unit: number | null = null, part: string | null = null;
  // A table with Price, Qty and Total columns: "Wheel  $5.00  2  $10.00". Only when they multiply, since a name can end in numbers too.
  const cols = COLUMNS.exec(s);
  if (cols && /[a-z]{2}/i.test(s.slice(0, cols.index)) && near(value(cols[1]) * +cols[2], amount)) {
    return { ...item(s.slice(0, cols.index), amount), qty: +cols[2], unit_price: value(cols[1]) };
  }
  const price = LAST.exec(s);
  if (price && /[a-z]{2}/i.test(s.slice(0, price.index))) { unit = value(price[1]); s = s.slice(0, price.index).replace(/[\s$@x]+$/i, ""); }
  let m: RegExpExecArray | null;
  // Amazon: "2 of: Zip ties  $4.99" is the price for one.
  if ((m = /^(\d{1,3}) of:?\s+/i.exec(s))) return { ...item(s.slice(m[0].length), amount), qty: +m[1] || 1, unit_price: amount, amount: cents(amount * (+m[1] || 1)) };
  // Any quantity fits a price of $0.00, so there it must stand in its own column: "Zip ties 100" is a name.
  if (unit != null && (m = (unit ? /\s(\d{1,4})(?:\s?(?:ea|pcs?|x))?$/i : /\s{2}(\d{1,4})(?:\s?(?:ea|pcs?|x))?$/i).exec(s)) && near(unit * +m[1], amount)) { qty = +m[1]; s = s.slice(0, m.index); }
  else if ((m = /^(\d{1,3})[.\s]*(?:x|ea|@)?\s+(?=\S*[a-z])/i.exec(s)) || (m = /^(\d{1,2})(?=[A-Z][A-Za-z]{2})/.exec(s))) { qty = +m[1] || 1; s = s.slice(m[0].length); }
  if ((m = /^(?=\S*\d{3})([A-Z0-9][A-Z0-9-]{4,19})\s+(?=\S*[A-Za-z]{2})/i.exec(s)) || (m = /^(\d{6,14})(?=[A-Za-z])/.exec(s))) { part = m[1]; s = s.slice(m[0].length); }
  else if ((m = /\s(\d{6,14}|[A-Z]{1,5}-\d{2,6}\w?)\s*[A-Z]?$/i.exec(s))) { part = m[1]; s = s.slice(0, m.index); }
  if (unit != null && qty === 1 && unit > 0 && !near(unit, amount) && Number.isInteger(cents(amount / unit))) qty = cents(amount / unit);
  return { name: s.replace(/\*/g, " ").replace(/\s+/g, " ").replace(/^[^\w(]+|[\s,;:.*-]+$/g, "").slice(0, 200), part_no: part, qty, unit_price: unit, amount };
}

function readItems(lines: Line[]): ReceiptItem[] {
  const items: ReceiptItem[] = [];
  let waiting: string | null = null; // a name whose price is on the next line
  for (const l of lines) {
    // "2 @ 9.00": how many of the item above, or below.
    const each = /^\s*(\d{1,3})?\s*(?:ea\.?|pcs?)?\s*@\s*\$?(\d+[.,]\d{2})/i.exec(l.raw);
    if (each) {
      const unit = value(each[2]);
      if (waiting && l.amount != null) { // name, then "2 @ 1.38   2.76"
        items.push({ ...item(waiting, l.amount), qty: (unit ? Math.round(l.amount / unit) : +each[1]) || 1, unit_price: unit });
        waiting = null;
        continue;
      }
      const last = items[items.length - 1], qty = each[1] ? +each[1] : last?.amount ? last.amount / unit : 1;
      if (last?.amount != null && near(last.amount, unit * qty)) { last.qty = Math.round(qty) || 1; last.unit_price = unit; }
      continue;
    }
    const skip = PAID.test(l.key) || TAX.test(l.key) || SHIPPING.test(l.key) || DISCOUNT.test(l.key) || SUBTOTAL.test(l.key) || NOT_ITEM.test(l.key);
    const words = /[a-z]{2}/i.test(l.label.replace(/\b\d+\s?[oO0][zZ2]\b/g, ""));
    if (l.amount == null) { waiting = !skip && words && !ADDRESS.test(l.key) && !dateIn(l.raw) ? l.raw : waiting && !words ? waiting : null; continue; }
    if (skip || (l.amount === 0 && NOT_FREE_ITEM.test(l.key))) { waiting = null; continue; }
    if (words) items.push(item(l.label, l.amount));
    else if (waiting) {
      const it = item(waiting, l.amount), code = /\d{5,14}/.exec(l.label);
      items.push({ ...it, part_no: it.part_no ?? code?.[0] ?? null });
    }
    waiting = null;
  }
  return items.filter((i) => (i.name.match(/[a-z]/gi)?.length ?? 0) >= 2).slice(0, 200);
}

/** A Bambu Lab order page (website or app). Their name isn't on it, so go by how it's worded. */
const isBambu = (lines: Line[]) => lines.some((l) => /^payment details$/.test(l.key)) && lines.some((l) => /^net payment\b/.test(l.key));

/** Its items: a name, "Silver (10102) / Refill / 1kg  x1", maybe a sale, then "$11.24 $14.99": what the whole line costs now, and before. */
function bambuItems(lines: Line[]): ReceiptItem[] {
  const items: ReceiptItem[] = [];
  let name: string[] = [], qty = 1;
  for (const l of lines.slice(lines.findIndex((x) => /^payment details$/.test(x.key)) + 1)) {
    if (SUBTOTAL.test(l.key)) break;
    const price = /^(?:\$\s?([\d,]+[.,]\d{2})|free)(?:\s+\$\s?[\d,]+[.,]\d{2})?\W*$/i.exec(l.raw);
    if (price) {
      const full = name.join(" ").replace(/(?<=[a-z])0(?=[a-z])/g, "o").replace(/\s*\/\s*/g, " / ").replace(/\s+/g, " ").trim();
      const code = /\s?\((\d{5})\)/.exec(full); // the filament's color code
      const amount = price[1] ? value(price[1]) : 0;
      if (full) items.push({ name: (code ? full.replace(code[0], "") : full).slice(0, 200), part_no: code?.[1] ?? null, qty, unit_price: qty === 1 ? amount : null, amount });
      name = []; qty = 1;
      continue;
    }
    if (/-\s?\$/.test(l.raw)) continue; // "Bulk Sale -$3.75" is already taken off
    const many = /(?:^|\s)x\s?(\d{1,3})$/i.exec(l.raw);
    if (many) qty = +many[1] || 1;
    const text = (many ? l.raw.slice(0, many.index) : l.raw).replace(/^\S\s{2,}/, ""); // a speck of the picture read as a letter
    if (/[a-z]{2}/i.test(text)) name.push(text.trim());
  }
  return items;
}

/** `known`: names of the team's vendors, tried before guessing from the top line. */
export function parseReceipt(text: string[], known: string[] = []): ReceiptFields {
  const lines = text.map(tidy).filter((l) => l.raw);
  // An amount printed on its own line right under its label belongs to that label.
  const amountAt = (i: number) => lines[i].amount ?? (/^\W*$/.test(lines[i + 1]?.label ?? "x") && lines[i + 1]?.amount != null ? lines[i + 1].amount : null);
  const pick = (yes: RegExp, no?: RegExp) => lines.flatMap((l, i) => { const v = yes.test(l.key) && !no?.test(l.key) ? amountAt(i) : null; return v == null ? [] : [{ i, v: Math.abs(v) }]; });

  const subtotal = pick(SUBTOTAL)[0] ?? null;
  const taxes = pick(TAX, NOT_TAX).filter((t) => !subtotal || t.i > subtotal.i - 3);
  const shipping = pick(SHIPPING, /total|address|date|method/)[0]?.v ?? null;
  const discount = pick(DISCOUNT, /could|total savings/)[0]?.v ?? null;

  const totals = [
    ...pick(/(grand|order|invoice)\s?total|total\s?(due|charged|paid|usd)|amount\s?due/, /sub|before|saving/).map((t) => ({ ...t, w: 3 })),
    ...pick(/total/, NOT_TOTAL).map((t) => ({ ...t, w: 2 })),
    ...pick(/\bbalance\b|\bamount\b/, /remaining|previous|tip|gratuity|change/).map((t) => ({ ...t, w: 1 })),
  ].filter((t) => t.v > 0);
  const paid = pick(PAID, /change|refund|remaining|saving|total/).filter((t) => t.v > 0);
  const extra = (shipping ?? 0) - (discount ?? 0);
  const taxSum = cents(taxes.reduce((s, t) => s + t.v, 0));
  const fits = (v: number) => (subtotal && [taxSum, taxes[0]?.v ?? 0].some((t) => near(subtotal.v + t, v) || near(subtotal.v + t + extra, v)) ? 2 : 0) + (paid.some((p) => near(p.v, v)) ? 1 : 0);
  const best = [...totals].sort((a, b) => fits(b.v) - fits(a.v) || b.w - a.w || a.i - b.i)[0] ?? paid[0] ?? null;
  const total = best?.v ?? null;

  // Several tax lines are added up, unless one of them is already the sum.
  let tax: number | null = null;
  if (taxes.length) {
    const want = subtotal && total != null ? cents(total - subtotal.v - extra) : null;
    tax = want != null ? [taxSum, ...taxes.map((t) => t.v)].find((t) => near(t, want)) ?? taxes[0].v : new Set(taxes.map((t) => t.v)).size === taxes.length ? taxSum : taxes[0].v;
    if (total != null && tax > total * 0.35) tax = null;
  }

  // Items sit above the subtotal, or else above the first total or tax line.
  const ends = subtotal ? [subtotal.i] : [...totals.map((t) => t.i), ...taxes.map((t) => t.i), ...paid.map((t) => t.i)];
  const bambu = isBambu(lines);
  const items = bambu ? bambuItems(lines) : readItems(lines.slice(0, ends.length ? Math.min(...ends) : lines.length));

  // A date can run over: "December 29," with "2026" at the end of the next line.
  const wrapped = lines.flatMap((l, i) => {
    const a = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},$/i.exec(l.raw), y = a && /(?:^|\s)(20\d{2})$/.exec(lines[i + 1]?.raw ?? "");
    return y ? [dateIn(`${a[0]} ${y[1]}`)] : [];
  }).find(Boolean) ?? null;

  // Printed web pages carry the day they were printed in the corner.
  const dated = lines.filter((l) => dateIn(l.raw) && !/return|expire|refund|deliver|arriv|survey|valid|\bby\b/.test(l.key));
  const real = dated.filter((l) => !/^\d{1,2}\/\d{1,2}\/\d{2,4}, \d{1,2}:\d{2}/.test(l.raw));
  const day = real.find((l) => /date|placed|ordered|sold/.test(l.key)) ?? real[0] ?? dated[0];

  const fields: ReceiptFields = {
    store: bambu ? "Bambu Lab" : storeName(lines, known), bought_on: day ? dateIn(day.raw) : wrapped, order_no: orderNumber(lines), invoice_no: invoiceNumber(lines),
    subtotal: subtotal?.v ?? null, shipping, discount: discount || null, tax, total, items,
  };
  // Some receipts have no line called "total". Only trust the items' sum when tax makes it match a payment.
  if (fields.total == null && addsUp({ ...fields, total: paid[0]?.v ?? null })) fields.total = paid[0].v;
  return fields;
}
