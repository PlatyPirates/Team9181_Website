// Small display pieces shared by the Grants & Sponsors pages (portal theme tokens).
import { MobileTabMenu } from "@/components/portal/MobileTabMenu";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import {
  KIND_SHORT, avatarColor, dueTone, initials, money, shortDate, type Kind,
} from "@/lib/funding";

import { inputBase as calInputBase, btnCta as calBtnCta } from "@/app/portal/calendar/styles";

export * from "@/app/portal/calendar/styles";

// The in-data-[app-look=new]: parts only count inside an app's new look (Purchases so far: purchases/_components/shell.tsx),
// where buttons, cards, fields and small headings match Tasks and Calendar.
export const capsNew = "in-data-[app-look=new]:font-[family-name:var(--font-body)] in-data-[app-look=new]:text-xs in-data-[app-look=new]:font-semibold in-data-[app-look=new]:tracking-[0.06em] in-data-[app-look=new]:text-[color:var(--p-text-muted)]";
const cardNew = "in-data-[app-look=new]:rounded-[14px] in-data-[app-look=new]:border-[color:var(--t-line)] in-data-[app-look=new]:shadow-[0_1px_2px_rgba(63,15,26,0.06)]";

// Fields are cream in every heritage spot, so give them the dark-on-cream text
// tokens (.portal-surface) even when they sit on the maroon page, not in a card.
export const inputBase = `portal-surface ${calInputBase} in-data-[app-look=new]:rounded-[10px]`;
export const inputCls = `w-full ${inputBase}`;

// Buttons get a solid fill so they read on Heritage's maroon page, and no
// underline when they're links.
export const btnSmall =
  "portal-surface inline-block rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-2 py-1 text-xs text-[color:var(--p-accent)] no-underline hover:bg-[color:var(--p-cta-bg)] hover:text-[color:var(--p-cta-text)] disabled:opacity-50 in-data-[app-look=new]:rounded-lg in-data-[app-look=new]:font-semibold";
export const btnGhost =
  "portal-surface inline-block rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 text-sm font-semibold text-[color:var(--p-text)] no-underline hover:bg-[color:var(--p-cta-bg)] hover:text-[color:var(--p-cta-text)] disabled:opacity-50 in-data-[app-look=new]:rounded-xl in-data-[app-look=new]:text-[13px]";
export const btnCta = `inline-block no-underline ${calBtnCta} in-data-[app-look=new]:rounded-xl in-data-[app-look=new]:px-3.5 in-data-[app-look=new]:py-[7px] in-data-[app-look=new]:text-[13px]`;

export const sectionTitle = "font-display text-xl font-bold text-[color:var(--p-text)]";
export const card = `portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] ${cardNew}`;
export const panel = `${card} p-4`;
export const faint = "text-[color:var(--p-text-faint)]";
export const linkCls = "text-[color:var(--p-accent)] underline-offset-2 hover:underline";
export const tabular = "tabular-nums";

const KIND_STYLE: Record<Kind, string> = {
  grant: "bg-[#1f4e86]/12 text-[#1f4e86] [[data-portal-theme=dark]_&]:text-[#8fb8ea]",
  sponsorship: "bg-[#c9a24b]/25 text-[color:var(--p-accent)]",
  in_kind: "bg-[#2f6b3a]/12 text-[#2f6b3a] [[data-portal-theme=dark]_&]:text-[#7fc48c]",
  matching: "bg-[#7c3aed]/12 text-[#6d28d9] [[data-portal-theme=dark]_&]:text-[#c4b5fd]",
};

export function KindChip({ kind }: { kind: Kind }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.1em] ${KIND_STYLE[kind]}`}>
      {KIND_SHORT[kind]}
    </span>
  );
}

export function StatusPill({ label, color }: { label: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[color:var(--p-text)]">
      <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}

export function ProgressBar({ pct, manual, done, total, compact }: { pct: number; manual?: boolean; done?: number; total?: number; compact?: boolean }) {
  const full = pct >= 100;
  return (
    <div className="flex min-w-[90px] items-center gap-2" title={manual ? "Set by hand" : total ? `${done} of ${total} steps done` : "No checklist yet"}>
      <div className="h-[7px] flex-1 overflow-hidden rounded-full bg-[color:var(--p-border)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full ${full ? "bg-[#2f6b3a]" : "bg-[color:var(--p-cta-bg)]"}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
      {!compact && (
        <span className="w-[4ch] text-right font-mono text-[0.68rem] tabular-nums text-[color:var(--p-text-muted)]">
          {pct}%{manual ? "*" : ""}
        </span>
      )}
    </div>
  );
}

export function Person({ id, name, size = 24 }: { id: string; name: string; size?: number }) {
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full border-2 border-[color:var(--p-surface)] font-body font-bold text-white"
      style={{ width: size, height: size, background: avatarColor(id), fontSize: size * 0.38 }}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

export function People({ people, max = 4 }: { people: { id: string; name: string }[]; max?: number }) {
  if (!people.length) return <span className={`text-xs ${faint}`}>Nobody yet</span>;
  const shown = people.slice(0, max);
  return (
    <span className="inline-flex items-center">
      {shown.map((p, i) => (
        <span key={p.id} className={i ? "-ml-1.5" : ""}><Person id={p.id} name={p.name} /></span>
      ))}
      {people.length > max && <span className={`ml-1 text-xs ${faint}`}>+{people.length - max}</span>}
    </span>
  );
}

export function Due({ date, today, approx, prefix }: { date: string | null | undefined; today: string; approx?: boolean; prefix?: string }) {
  if (!date) return <span className={`font-mono text-xs ${faint}`}>–</span>;
  const tone = dueTone(date, today);
  const days = Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
  const cls =
    tone === "past" ? "text-[color:var(--p-error-text)] font-semibold"
      : tone === "soon" ? "text-[#b91c1c] [[data-portal-theme=dark]_&]:text-[#f19a9a] font-semibold"
        : tone === "near" ? "text-[#a15c07] [[data-portal-theme=dark]_&]:text-[#e9b35a]"
          : "text-[color:var(--p-text-muted)]";
  const rel = days < 0 ? `${-days}d late` : days === 0 ? "today" : `${days}d`;
  return (
    <span className={`whitespace-nowrap font-mono text-xs ${cls}`}>
      {prefix ? `${prefix} ` : ""}{approx ? "~" : ""}{shortDate(date)}{days > -60 && days < 120 ? ` · ${rel}` : ""}
    </span>
  );
}

export function FunderLogo({ name, url, size = 38 }: { name: string; url: string | null; size?: number }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="shrink-0 rounded-lg border border-[color:var(--p-border)] bg-white object-contain p-0.5" style={{ width: size, height: size }} />;
  }
  return (
    <span
      className="grid shrink-0 place-items-center rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-hint-bg)] font-display font-extrabold text-[color:var(--p-accent)]"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden
    >
      {initials(name).slice(0, 1)}
    </span>
  );
}

export const Money = ({ n }: { n: number | null | undefined }) => <span className="font-mono tabular-nums">{money(n)}</span>;

export function Field({ label, hint, children, wide, lock }: { label: ReactNode; hint?: ReactNode; children: ReactNode; wide?: boolean; lock?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${wide ? "sm:col-span-2" : ""}`}>
      <span className={`flex flex-wrap items-baseline gap-2 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] ${capsNew}`}>
        {label}
        {lock && <span className="rounded bg-[color:var(--p-hint-bg)] px-1.5 text-[0.55rem]">{lock}</span>}
      </span>
      {children}
      {hint && <span className="text-xs text-[color:var(--p-text-faint)]">{hint}</span>}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-[color:var(--p-border-strong)] p-4 text-sm text-[color:var(--p-text-muted)]">{children}</p>;
}

export function SponsorsNav({ active, can, pending }: {
  active: "home" | "items" | "funders" | "answers" | "requests" | "permissions" | "settings";
  can: (p: "view" | "approve" | "manage_permissions" | "settings") => boolean;
  pending?: number;
}) {
  const links: { key: typeof active; href: string; label: string; show: boolean; badge?: number; admin?: boolean }[] = [
    { key: "home", href: "/portal/sponsors", label: "Overview", show: true },
    { key: "items", href: "/portal/sponsors/items", label: "Opportunities", show: true },
    { key: "funders", href: "/portal/sponsors/funders", label: "Funders", show: can("view") },
    { key: "answers", href: "/portal/sponsors/answers", label: "Answer Library", show: true },
    { key: "requests", href: "/portal/sponsors/requests", label: "Requests", show: can("approve"), badge: pending },
    { key: "permissions", href: "/portal/sponsors/admin", label: "Permissions", show: can("manage_permissions"), admin: true },
    { key: "settings", href: "/portal/sponsors/admin/settings", admin: true, label: "Settings", show: can("settings") },
  ];
  const shown = links.filter((l) => l.show);
  return (
    <>
    <MobileTabMenu items={shown} active={active} label="Grants & Sponsors" />
    <nav className="mt-6 hidden flex-wrap gap-1.5 border-b border-[color:var(--p-border)] pb-3 sm:flex" aria-label="Grants & Sponsors">
      {shown.map((l, i) => (
        <Fragment key={l.key}>
        {l.admin && !shown[i - 1]?.admin && <AdminTabsLabel />}
        <Link
          href={l.href}
          aria-current={l.key === active ? "page" : undefined}
          className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs uppercase tracking-[0.12em] ${
            l.key === active
              ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
              : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"
          }`}
        >
          {l.label}
          {!!l.badge && <span className="rounded-full bg-[#b91c1c] px-1.5 text-[0.6rem] text-white">{l.badge}</span>}
        </Link>
        </Fragment>
      ))}
    </nav>
    </>
  );
}

/** Small "Admin" divider that separates admin-only tabs from the rest of an app's nav. */
export function AdminTabsLabel() {
  return (
    <span className="ml-1 inline-flex items-center self-stretch border-l border-[color:var(--p-border)] pl-3 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-[color:var(--p-text-muted)]" aria-hidden>
      Admin
    </span>
  );
}

export function PageHead({ eyebrowText, title, children, actions }: { eyebrowText: string; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">{eyebrowText}</span>
        <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">{title}</h1>
        {children && <div className="mt-2 max-w-2xl text-[color:var(--p-text-muted)]">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
