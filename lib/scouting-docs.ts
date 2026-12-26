// Match plans and the picklist are changed on several devices, some with no signal. When two people changed the same
// one, both sets of changes are kept: part by part, whoever changed it wins, and drawings from both stay.
type Json = unknown;
const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
const plain = (v: Json): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);
const things = (v: Json): v is object[] => Array.isArray(v) && v.length > 0 && v.every((x) => !!x && typeof x === "object");

/** `base` is what `mine` was changed from, and `theirs` is what the portal has now. */
export function merge<T extends Json>(base: Json, mine: T, theirs: Json): T {
  if (same(mine, base) || same(mine, theirs)) return theirs as T;
  if (same(theirs, base) || theirs === undefined || theirs === null) return mine;
  if (plain(mine) && plain(theirs)) {
    const b = plain(base) ? base : {}, out: Record<string, Json> = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = merge(b[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; }
    return out as T;
  }
  // Drawings: theirs, without what I erased, plus what I added.
  if (things(theirs) && (things(mine) || (Array.isArray(mine) && !mine.length))) {
    const key = (x: Json) => JSON.stringify(x), was = new Set(Array.isArray(base) ? base.map(key) : []), now = new Set(mine.map(key)), there = new Set(theirs.map(key));
    return [...theirs.filter((x) => !(was.has(key(x)) && !now.has(key(x)))), ...mine.filter((x) => !was.has(key(x)) && !there.has(key(x)))] as T;
  }
  return mine;
}
