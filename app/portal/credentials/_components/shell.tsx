"use client";
// Tabs and heading for Team Credentials, laid out like Tasks and Documentation (components/portal/look).
import Link from "next/link";
import type { ReactNode } from "react";
import { Seg, bandCls, h1Cls, tabCls } from "@/components/portal/look";

const TABS = [{ key: "accounts", label: "Accounts", href: "/portal/credentials" }, { key: "history", label: "History", href: "/portal/credentials/history" }];

export function CredsShell({ active, history, title, sub, actions, children }: { active: string; /** They can see the history, so there are two tabs. */ history: boolean; title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div>
      {history && (
        <nav className={bandCls} aria-label="Team Credentials">
          {TABS.map((t) => <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={tabCls(t.key === active)}>{t.label}</Link>)}
        </nav>
      )}
      <main className="min-w-0 max-w-[1100px] px-4 py-5 pb-32 text-[color:var(--p-text)] md:px-7 md:py-[22px] md:pb-12">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-[1_1_18rem]"><h1 className={h1Cls}>{title}</h1>{sub && <p className="max-w-3xl text-[13.5px] text-[color:var(--t-muted)]">{sub}</p>}</div>
          {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {history && <div className="mb-4 flex md:hidden"><Seg label="Team Credentials" active={active} items={TABS} /></div>}
        {children}
      </main>
    </div>
  );
}
