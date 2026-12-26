export default function NeedsMigration({ file = "0085_settings.sql", what = "Settings can't see what you can change yet." }: { file?: string; what?: string }) {
  return (
    <p role="alert" className="mb-4 rounded-lg border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-4 py-3 text-sm text-[color:var(--p-error-text)]">
      {what} A Lead needs to run migration {file} in Supabase.
    </p>
  );
}
