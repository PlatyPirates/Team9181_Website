import { savePublicCacheForm } from "../actions";
import { btnGhost, card, inputBase, labelCls, muted } from "../styles";
import { PUBLIC_CACHE_CHOICES, publicCacheSeconds } from "@/lib/calendar/public-cache";

function label(s: number) {
  return s < 60 ? `${s} seconds` : s < 3600 ? `${s / 60} minute${s === 60 ? "" : "s"}` : "1 hour";
}

/** Lead-only card: how fast new public events show on the public calendar page. */
export default async function PublicCache() {
  const current = await publicCacheSeconds();
  const choices = PUBLIC_CACHE_CHOICES.includes(current as (typeof PUBLIC_CACHE_CHOICES)[number])
    ? PUBLIC_CACHE_CHOICES : [...PUBLIC_CACHE_CHOICES, current].sort((a, b) => a - b);
  return (
    <section id="public-refresh" className={`${card} p-5 lg:col-span-2`}>
      <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Public calendar refresh</h2>
      <p className={`mt-2 max-w-3xl text-sm ${muted}`}>
        The public calendar page and its Upcoming Events list are served from Vercel&apos;s cache. New or changed public events
        show up within this time. Shorter means faster updates, but the website rebuilds the list more often (more server time).
      </p>
      <form action={savePublicCacheForm} className="mt-4 flex flex-wrap items-end gap-3 text-sm">
        <label className="grid gap-1">
          <span className={labelCls}>Show changes within</span>
          <select name="seconds" defaultValue={current} className={inputBase}>
            {choices.map((s) => <option key={s} value={s}>{label(s)}{s === 300 ? " (default)" : ""}</option>)}
          </select>
        </label>
        <button className={btnGhost}>Save</button>
        <span className={`text-xs ${muted}`}>A change takes effect once the copy already cached runs out (at most the old time).</span>
      </form>
    </section>
  );
}
