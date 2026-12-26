import Link from "next/link";

/** From an app's own Settings page to the same settings in the Settings app, beside every other app's. */
export default function AllSettingsLink({ app }: { app: string }) {
  return (
    <Link href={`/portal/settings/apps?app=${app}`}
      className="portal-surface inline-block whitespace-nowrap rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-2 text-sm font-semibold text-[color:var(--p-text)] no-underline hover:bg-[color:var(--p-cta-bg)] hover:text-[color:var(--p-cta-text)]">
      All my settings →
    </Link>
  );
}
