export default function NeedsMigration() {
  return (
    <p role="alert" className="mb-4 rounded-lg border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-4 py-3 text-sm text-[color:var(--p-error-text)]">
      Settings can&apos;t see what you can change yet. A Lead needs to run migration 0085_settings.sql in Supabase.
    </p>
  );
}
