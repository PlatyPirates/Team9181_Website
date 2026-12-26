// The public season pages, drawn from data. The same views draw the previews in the portal, with `preview` on.
import Link from "next/link";
import type { ReactNode } from "react";
import { DocWords } from "@/components/docs/DocWords";
import { ButtonLink, Eyebrow, PhotoPlaceholder, RopeDivider, Section, Wrap, externalLink } from "@/components/ui";
import { badgeOf, youtube } from "@/lib/docs";
import { SECTIONS_ON_PAGE, caption, dayLabel, docHrefPublic, heroSrc, isDay, isOn, logHref, longDay, mediaSrc, web, type Listed, type MediaMap, type PageSection, type SeasonCard, type SeasonData, type SeasonDraft, type SiteItem, type SitePage, type Stop } from "@/lib/site-seasons";
import { AnchorBar, LogCards, LogReader, ProgressBar, Shots, SiteVideo, Tag, type Shot } from "./client";

const muted = "opacity-75", mono = "font-mono text-[0.76rem] text-burgundy", box = "rounded border border-maroon-deep/12 bg-cream shadow-card";
const lnk = "font-semibold";
const seasonHref = (y: number, preview?: boolean, view?: "log" | "photos") => (preview ? `/seasons/preview?year=${y}${view ? `&view=${view}` : ""}` : `/seasons/${y}${view ? `/${view}` : ""}`);
const pagePreview = (i: SiteItem) => `/seasons/preview?page=${i.code}`;
const entryHref = (y: number, i: SiteItem, preview?: boolean) => (preview ? pagePreview(i) : logHref(y, i));
const Out = ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => (href.startsWith("/") && !href.startsWith("/api/") ? <Link href={href} className={className}>{children}</Link> : <a href={href} className={className} {...externalLink}>{children}</a>);
/** Words people typed, with their line breaks. */
const Para = ({ text, className = "" }: { text?: string | null; className?: string }) => (text?.trim() ? <p className={`whitespace-pre-line ${className}`}>{text.trim()}</p> : null);
const nameOf = (y: number, p: SeasonDraft) => p.robot?.trim() || p.game?.trim() || `${y} season`;
const linksOf = (p: SeasonDraft) => (p.links ?? []).filter((l) => l.label?.trim() && web(l.url));

function Crumbs({ y, more = [], preview }: { y: number; more?: { label: string; href?: string }[]; preview?: boolean }) {
  return (
    <nav aria-label="Breadcrumb" className="font-mono text-[0.76rem] text-burgundy [&_a]:no-underline [&_a:hover]:underline">
      <Link href="/seasons">Seasons</Link> / {more.length ? <Link href={seasonHref(y, preview)}>{y}</Link> : y}{more.map((m) => <span key={m.label}> / {m.href ? <Link href={m.href}>{m.label}</Link> : m.label}</span>)}
    </nav>
  );
}

// ---------------------------------------------------------------- a page's words
const publicLink = (h: unknown) => (typeof h === "string" && /^(https?:|mailto:)/i.test(h) ? h : null);  // links into the portal are only words here
export function SiteBody({ page, preview }: { page: SitePage; preview?: boolean }) {
  if (!page.body) return null;
  const picture = (a: Record<string, unknown>, alt: string) => {
    if (a.link) return youtube(a.link) ? <SiteVideo link={a.link} name={alt || "video"} /> : null;
    const id = typeof a.file === "string" ? a.file : typeof a.media === "string" ? a.media : null, m = id ? page.media[id] : undefined;
    if (!id || !m) return null;  // not approved, or taken back
    if (m.video) return <SiteVideo drive={m.play} still={mediaSrc(id, m)} name={alt || "video"} note={preview ? "It plays here once the season is published and its copy for visitors is ready." : undefined} />;
    // eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already
    return <img src={mediaSrc(id, m)} alt={alt || "Team photo"} loading="lazy" />;
  };
  return <div className="doc-prose site-prose"><DocWords doc={page.body} picture={picture} link={publicLink} /></div>;
}

// ---------------------------------------------------------------- all seasons
export function SeasonsView({ seasons }: { seasons: SeasonCard[] }) {
  const first = seasons.at(-1)?.year;
  return (
    <>
      <section className="pb-7 pt-[60px] max-[600px]:pt-8"><Wrap><Eyebrow>{first ? `Every voyage since ${first}` : "Our voyages"}</Eyebrow><h1 className="mt-1">Seasons</h1><p className="max-w-[40ch] text-[1.1rem]">{seasons.length ? "One robot, one game and one crew each year." : "Our season pages are being written. Come back soon."}</p></Wrap></section>
      <RopeDivider />
      {seasons.length > 0 && <Section className="!py-12"><div className={`grid gap-5 ${seasons.length > 3 ? "grid-cols-4 max-[1000px]:grid-cols-2" : "grid-cols-3 max-[900px]:grid-cols-2"} max-[600px]:grid-cols-1`}>
        {seasons.map(({ year, page: p, media }) => {
          const src = heroSrc(p, media, true);
          return (
            <Link key={year} href={`/seasons/${year}`} className={`${box} flex flex-col overflow-hidden text-charcoal no-underline transition-transform hover:-translate-y-1 hover:text-charcoal max-[600px]:grid max-[600px]:grid-cols-[112px_minmax(0,1fr)]`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
              <span className="bg-stripes relative block h-[200px] max-[600px]:h-full">{src && <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}</span>
              <span className="block px-5 py-[18px] max-[600px]:px-3.5 max-[600px]:py-3">
                <span className="flex items-center justify-between gap-2"><span className="font-display text-[2rem] font-black leading-none text-maroon-deep max-[600px]:text-[1.5rem]">{year}</span>{p.tag && <Tag>{p.tag}</Tag>}</span>
                <span className="mb-1.5 mt-1.5 block font-mono text-[0.76rem] font-semibold uppercase tracking-[0.12em] text-burgundy">{p.game}</span>
                {p.robot && <strong className="block font-display text-[1.25rem] leading-tight text-maroon-deep">{p.robot}</strong>}
                {p.card && <span className={`mt-1.5 block text-[0.92rem] leading-normal ${muted}`}>{p.card}</span>}
              </span>
            </Link>
          );
        })}
      </div></Section>}
    </>
  );
}

// ---------------------------------------------------------------- one season
function Voyage({ stops, name }: { stops: Stop[]; name: string }) {
  const n = stops.length, x = (i: number) => ((i + 0.5) / n) * 1000, y = (i: number) => (i % 2 ? 43 : 61);
  const path = stops.map((_, i) => (i ? `C${x(i - 1) + 330 / n} ${y(i - 1) + (i % 2 ? 26 : -26)} ${x(i) - 330 / n} ${y(i) + (i % 2 ? -26 : 26)} ${x(i)} ${y(i)}` : `M${x(0)} ${y(0)}`)).join(" ");
  const mark = "theme-fixed bg-wax-seal grid place-items-center rounded-full font-display font-extrabold text-gold-light";
  return (
    <>
      <Eyebrow>The voyage</Eyebrow><h2 className="mb-6 mt-1">Where {name} sailed</h2>
      <ol className="relative grid pt-2 max-[760px]:hidden" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        <svg aria-hidden viewBox="0 0 1000 80" preserveAspectRatio="none" className="absolute left-0 top-0 h-20 w-full text-burgundy"><path d={path} fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 9" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
        {stops.map((s, i) => (
          <li key={i} className={`relative px-2 text-center ${i % 2 ? "pt-[12px]" : "pt-[30px]"}`}>
            <span className={`${mark} mx-auto mb-3 size-[46px] text-[1.06rem] shadow-[inset_0_0_0_2px_rgba(201,162,75,.6)] outline-6 outline-parchment`}>{i + 1}</span>
            <h3 className="mb-1 text-[1.08rem]">{s.name}</h3><p className={`m-0 text-[0.85rem] leading-snug ${muted}`}>{s.when}</p><p className="m-0 text-[0.85rem] font-bold leading-snug">{s.note}</p>
          </li>
        ))}
      </ol>
      <ol className="ml-2 hidden border-l-[2.5px] border-dashed border-burgundy pl-6 max-[760px]:grid max-[760px]:gap-4">
        {stops.map((s, i) => <li key={i} className="relative leading-snug"><span className={`${mark} absolute -left-[37px] -top-0.5 size-6 text-xs`}>{i + 1}</span><b>{s.name}</b> <span className={muted}>{s.when}</span>{s.note && <span className="block text-[0.92rem]">{s.note}</span>}</li>)}
      </ol>
    </>
  );
}

const Rows = ({ list }: { list: Listed[] }) => <ul className="m-0 grid gap-x-8 gap-y-4 min-[760px]:grid-cols-2">{list.map((l, i) => <li key={i} className="border-l-[3px] border-gold pl-3.5"><b>{l.name}</b>{l.when && <span className={muted}> · {l.when}</span>}{l.note && <span className={`block text-[0.95rem] ${muted}`}>{l.note}</span>}</li>)}</ul>;

function DocList({ y, docs, preview }: { y: number; docs: SiteItem[]; preview?: boolean }) {
  return (
    <ul className="m-0 grid gap-3 min-[760px]:grid-cols-2">{docs.map((d) => {
      const b = badgeOf(d.kind === "drive" && d.mime?.startsWith("application/vnd.google-apps.") ? { ...d, mime: d.mime } : d), href = preview && d.kind !== "link" ? (d.kind === "page" ? pagePreview(d) : `/portal/documentation/d/${d.code}`) : docHrefPublic(y, d);
      return href && <li key={d.id}><Out href={href} className={`${box} flex h-full items-center gap-3.5 px-4 py-3 text-charcoal no-underline hover:border-gold hover:text-charcoal`}><span className="theme-fixed grid h-[34px] w-[52px] shrink-0 place-items-center rounded font-mono text-[0.66rem] font-semibold text-white" style={{ background: b.color }}>{b.text}</span><span className="min-w-0"><b className="block leading-snug">{d.title}</b>{d.summary && <span className={`line-clamp-2 block text-[0.86rem] leading-snug ${muted}`}>{d.summary}</span>}</span></Out></li>;
    })}</ul>
  );
}

const shotsOf = (photos: SiteItem[], media: MediaMap): Shot[] => photos.flatMap((p) => { const m = media[p.id]; return m ? [{ id: p.id, src: mediaSrc(p.id, m, true), big: mediaSrc(p.id, m), name: caption(p), video: m.video, play: m.play }] : []; });
const Head = ({ over, title }: { over: string; title: string }) => <div><Eyebrow>{over}</Eyebrow><h2 className="mb-0 mt-1">{title}</h2></div>;

export function SeasonView({ s, preview }: { s: SeasonData; preview?: boolean }) {
  const { year: y, page: p } = s, name = nameOf(y, p), hero = heroSrc(p, s.media), stops = (p.stops ?? []).filter((x) => x.name?.trim()), links = linksOf(p), shots = shotsOf(s.photos, s.media);
  const part = (k: "outreach" | "offseason") => ({ list: (p[k] ?? []).filter((l) => l.name?.trim()), docs: s.docs.filter((d) => d.section === k), text: p[`${k}_text`] });
  const outreach = part("outreach"), offseason = part("offseason"), docs = s.docs.filter((d) => d.section !== "outreach" && d.section !== "offseason");
  const has: Record<PageSection, boolean> = { voyage: stops.length > 1, game: !!(p.game_text?.trim() || youtube(p.game_video)), log: s.log.length > 0, photos: shots.length > 0,
    outreach: !!(outreach.text?.trim() || outreach.list.length || outreach.docs.length), offseason: !!(offseason.text?.trim() || offseason.list.length || offseason.docs.length), docs: !!(p.docs_text?.trim() || docs.length) };
  const on = (Object.keys(SECTIONS_ON_PAGE) as PageSection[]).filter((k) => has[k] && isOn(p, k)), show = (k: PageSection) => on.includes(k);
  const newest = [...s.log].reverse(), prev = s.others.filter((o) => o.year < y).at(-1), next = s.others.find((o) => o.year > y);
  const at = "scroll-mt-40";
  return (
    <>
      <Wrap className={`grid items-center gap-11 pb-10 pt-11 max-[900px]:grid-cols-1 max-[900px]:gap-7 max-[900px]:pt-6 ${hero || preview ? "grid-cols-[minmax(0,1fr)_470px]" : ""}`}>
        <div className="min-w-0">
          <Crumbs y={y} />
          <div className="mt-4"><Eyebrow>{[y, p.game].filter(Boolean).join(" · ")}</Eyebrow></div>
          <h1 className="mb-3 mt-1.5 break-words">{name}</h1>
          <Para text={p.blurb} className="max-w-[56ch] text-[1.12rem]" />
          {!!p.stats?.length && <dl className="my-6 flex flex-wrap gap-x-7 gap-y-4">{p.stats.filter((x) => x.n).map((x, i) => <div key={i} className="flex flex-col-reverse"><dt className={`text-[0.82rem] ${muted}`}>{x.label}</dt><dd className="m-0 font-display text-[1.8rem] font-extrabold leading-tight text-maroon-deep">{x.n}</dd></div>)}</dl>}
          {!!p.awards?.length && <><h2 className="mb-2.5 font-mono! text-[0.78rem]! font-semibold! uppercase tracking-[0.14em] text-burgundy">Treasure haul</h2><ul className="mb-6 grid w-fit grid-cols-2 gap-x-7 gap-y-2 max-[520px]:grid-cols-1">{p.awards.map((a, i) => <li key={i} className="border-l-[3px] border-gold pl-2.5 text-[0.95rem]">{a}</li>)}</ul></>}
          <div className="flex flex-wrap gap-3">
            {show("log") && <ButtonLink href={seasonHref(y, preview, "log")} className="!px-[18px] !py-2.5">Read the log</ButtonLink>}
            {links.map((l, i) => <ButtonLink key={i} href={l.url} variant="ghost" className="!px-[18px] !py-2.5" {...externalLink}>{l.label}</ButtonLink>)}
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, sized already */}
        {hero ? <img src={hero} alt={`${name}, our ${y} robot`} className={`${box} aspect-[47/43] w-full object-cover max-[900px]:order-first max-[900px]:aspect-[16/11]`} /> : preview && <PhotoPlaceholder wide label="Robot photo to add" />}
      </Wrap>
      <RopeDivider />
      {on.length > 1 && <AnchorBar items={on.map((k) => ({ id: k, label: SECTIONS_ON_PAGE[k] }))} />}
      {show("voyage") && <Section className="!py-12"><div id="voyage" className={at}><Voyage stops={stops} name={name} /></div></Section>}
      {show("game") && <Wrap className={show("voyage") ? "pb-14" : "py-14"}><div id="game" className={`${at} grid items-center gap-11 max-[900px]:grid-cols-1 max-[900px]:gap-5 ${youtube(p.game_video) && p.game_text?.trim() ? "grid-cols-[minmax(0,1fr)_minmax(0,560px)]" : ""}`}>
        <div><Eyebrow>The game</Eyebrow><h2 className="mb-3 mt-1">How {p.game?.trim() || "it"} worked</h2><Para text={p.game_text} className="max-w-[62ch]" /></div>
        {youtube(p.game_video) && <SiteVideo link={p.game_video} name={`the ${p.game} game video`} />}
      </div></Wrap>}
      {show("log") && <Section alt className="!py-12"><div id="log" className={at}>
        <LogCards entries={newest.map((e) => ({ code: e.code, href: entryHref(y, e, preview), day: dayLabel(p, e.day), subteam: e.subteam, title: e.title, summary: e.summary, pic: e.pic && s.media[e.pic] ? mediaSrc(e.pic, s.media[e.pic]!, true) : null }))}
          head={<Head over="Captain's Log" title={`How we built ${name}`} />} more={<div className="mt-5"><ButtonLink href={seasonHref(y, preview, "log")}>Read from Day 1</ButtonLink></div>} />
      </div></Section>}
      {show("photos") && <Section className="!py-12"><div id="photos" className={at}>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><Head over="Photos and video" title="From the pit and the field" />{shots.length > 5 && <Link href={seasonHref(y, preview, "photos")} className={lnk}>See all {shots.length} →</Link>}</div>
        <Shots shots={shots} mosaic />
      </div></Section>}
      {([["outreach", "Off the field", outreach], ["offseason", "Between seasons", offseason]] as const).map(([k, title, x]) => show(k) && (
        <Section key={k} alt className="!py-12"><div id={k} className={at}><Head over={SECTIONS_ON_PAGE[k]} title={title} /><Para text={x.text} className="mt-4 max-w-[70ch]" />{x.list.length > 0 && <div className="mt-5"><Rows list={x.list} /></div>}{x.docs.length > 0 && <div className="mt-6"><DocList y={y} docs={x.docs} preview={preview} /></div>}</div></Section>
      ))}
      {show("docs") && <Section className="!py-12"><div id="docs" className={at}><Head over="Docs and notebook" title="Take what you need" /><Para text={p.docs_text} className="mt-4 max-w-[70ch]" />{docs.length > 0 && <div className="mt-6"><DocList y={y} docs={docs} preview={preview} /></div>}</div></Section>}
      {(prev || next) && <Wrap className="flex flex-wrap justify-between gap-3 border-t border-maroon-deep/15 py-7">{prev ? <Link href={`/seasons/${prev.year}`} className={lnk}>← {prev.year} {prev.game}</Link> : <span />}{next && <Link href={`/seasons/${next.year}`} className={lnk}>{next.year} {next.game} →</Link>}</Wrap>}
    </>
  );
}

// ---------------------------------------------------------------- the log
const crew = (t: string | null) => (t ? `Written by the ${t.toLowerCase()} crew` : null);
const LinkCard = ({ over, title, items }: { over: string; title?: string; items: { label: string; href: string }[] }) => items.length > 0 && <div className={`${box} mt-[18px] px-[22px] py-[18px]`}><Eyebrow>{over}</Eyebrow>{title && <h3 className="mb-2 mt-1.5 text-[1.2rem]">{title}</h3>}<ul className="m-0 mt-2 grid gap-2">{items.map((l) => <li key={l.href + l.label}><Out href={l.href} className={lnk}>{l.label}</Out></li>)}</ul></div>;

export function LogView({ s, pages, preview }: { s: SeasonData; pages: SitePage[]; preview?: boolean }) {
  const { year: y, page: p } = s, name = nameOf(y, p), last = pages.at(-1);
  const side = <LinkCard over="Season links" items={[{ label: "Season page", href: seasonHref(y, preview) }, ...linksOf(p).map((l) => ({ label: l.label, href: l.url }))]} />;
  return (
    <>
      <Wrap className="pb-6 pt-9"><Crumbs y={y} more={[{ label: "Captain's Log" }]} preview={preview} /><h1 className="mb-2.5 mt-3 text-[clamp(2.2rem,5vw,3.2rem)]">The log of {name}</h1>
        <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-2"><span className={muted}>{pages.length} {pages.length === 1 ? "entry" : "entries, oldest first"}</span>{pages.length > 2 && <a href={`#${last!.code}`} className={lnk}>Jump to latest</a>}</p></Wrap>
      <RopeDivider />
      <Wrap className="py-10 max-[960px]:pb-24">
        <LogReader stops={(p.stops ?? []).filter((x) => isDay(x.date))} side={side} entries={pages.map((e) => ({ code: e.code, day: e.day!, label: dayLabel(p, e.day), subteam: e.subteam, node: (
          <article>
            <header className={`${box} mb-[18px] border-l-[5px] border-l-gold px-[22px] py-4`}><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-[0.78rem] font-semibold uppercase tracking-[0.1em] text-burgundy">{dayTitle(p, e.day)}</span>{e.subteam && <Tag>{e.subteam}</Tag>}</div>
              <h2 className="mb-0 mt-1.5 text-[1.75rem]"><Link href={entryHref(y, e, preview)} className="text-maroon-deep no-underline hover:underline">{e.title}</Link></h2></header>
            <Para text={e.summary} className="text-[1.08rem]" />
            <SiteBody page={e} preview={preview} />
          </article>) }))} />
      </Wrap>
    </>
  );
}
const dayTitle = (p: SeasonDraft, d: string | null) => { const l = dayLabel(p, d); return !isDay(d) ? "" : l.startsWith("Day") ? `${l} · ${longDay(d)}` : longDay(d); };

/** One log entry, or any other page that was approved for the site. */
export function PageView({ s, page: e, preview }: { s: SeasonData; page: SitePage; preview?: boolean }) {
  const { year: y, page: p } = s, log = e.type === "log", n = s.log.findIndex((x) => x.id === e.id), prev = n > 0 ? s.log[n - 1] : null, next = n >= 0 ? s.log[n + 1] ?? null : null, name = nameOf(y, p);
  return (
    <Wrap className={`grid gap-[52px] pb-12 pt-10 max-[960px]:grid-cols-1 max-[960px]:gap-4 ${log ? "grid-cols-[minmax(0,680px)_minmax(0,1fr)] max-[960px]:pb-28" : "grid-cols-[minmax(0,760px)]"}`}>
      <article className="min-w-0">
        <Crumbs y={y} preview={preview} more={[log ? { label: "Captain's Log", href: seasonHref(y, preview, "log") } : { label: "Docs and notebook", href: `${seasonHref(y, preview)}#docs` }]} />
        <div className="mb-2.5 mt-5 flex flex-wrap items-center gap-2">{e.day && <Tag on>{dayLabel(p, e.day)}</Tag>}{e.subteam && <Tag>{e.subteam}</Tag>}<span className={`text-[0.85rem] ${muted}`}>{[isDay(e.day) ? longDay(e.day) : null, crew(e.subteam)].filter(Boolean).join(" · ")}</span></div>
        <h1 className="mb-4 text-[clamp(2.1rem,5vw,3.1rem)] break-words">{e.title}</h1>
        <Para text={e.summary} className="text-[1.15rem]" />
        <SiteBody page={e} preview={preview} />
        {(prev || next) && <div className="mt-9 flex flex-wrap justify-between gap-3 border-t border-maroon-deep/15 pt-5">{prev ? <Link href={entryHref(y, prev, preview)} className={lnk}>← {dayLabel(p, prev.day)}: {prev.title}</Link> : <span />}{next && <Link href={entryHref(y, next, preview)} className={lnk}>{dayLabel(p, next.day)}: {next.title} →</Link>}</div>}
      </article>
      {log && <aside className="pt-6 max-[960px]:pt-0">
        <LinkCard over="On this robot" title={`${name}, ${y}`} items={[{ label: "Season page", href: seasonHref(y, preview) }, ...linksOf(p).map((l) => ({ label: l.label, href: l.url }))]} />
        {s.log.length > 1 && <div className={`${box} mt-[18px] px-5 py-[18px]`}><Eyebrow>{y} log</Eyebrow><ul className="m-0 mt-2 max-h-[420px] overflow-y-auto">{s.log.map((x) => <li key={x.id}><Link href={entryHref(y, x, preview)} aria-current={x.id === e.id ? "page" : undefined} className="grid grid-cols-[62px_minmax(0,1fr)] rounded px-2 py-2 text-[0.88rem] leading-snug text-charcoal no-underline hover:bg-gold/15 aria-[current=page]:bg-gold/30 aria-[current=page]:font-semibold"><span className={`pt-px ${mono}`}>{dayLabel(p, x.day)}</span>{x.title}</Link></li>)}</ul></div>}
      </aside>}
      {log && n >= 0 && s.log.length > 1 && <ProgressBar n={n} total={s.log.length} next={next ? { href: entryHref(y, next, preview), label: `Next: ${next.title}` } : null} />}
    </Wrap>
  );
}

export function PhotosView({ s, preview }: { s: SeasonData; preview?: boolean }) {
  const { year: y, page: p } = s, groups = new Map<string, SiteItem[]>();
  for (const x of s.photos) groups.set(x.event ?? "", [...(groups.get(x.event ?? "") ?? []), x]);
  const list = [...groups].sort(([a], [b]) => Number(!a) - Number(!b));
  return (
    <>
      <Wrap className="pb-6 pt-9"><Crumbs y={y} more={[{ label: "Photos and video" }]} preview={preview} /><h1 className="mb-1 mt-3 text-[clamp(2.2rem,5vw,3.2rem)]">{nameOf(y, p)} in pictures</h1></Wrap>
      <RopeDivider />
      <Wrap className="py-10">{list.map(([name, photos]) => <section key={name} className="mb-11">{list.length > 1 && <h2 className="mb-4 text-[1.6rem]">{name || "More from the season"}</h2>}<Shots shots={shotsOf(photos, s.media)} /></section>)}</Wrap>
    </>
  );
}
