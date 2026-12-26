import Link from "next/link";

/** Under a "Push to my phone" box: phone alerts are set up once, in Settings, for every app. */
export default function PhoneNote({ ready }: { ready: boolean }) {
  return (
    <p className="text-xs text-[color:var(--p-text-muted)]">
      {ready ? "Phone alerts are set up. " : "Phone alerts aren't set up yet. "}
      <Link href="/portal/settings#phone" className="text-[color:var(--p-accent)] underline">{ready ? "Change them in Settings" : "Set them up in Settings"}</Link>
    </p>
  );
}
