/** "✓ Saved" (or the error) shown beside an admin Save button after it finishes. */
export default function SavedMark({ error, show }: { error?: string; show: boolean }) {
  if (error) return <span className="text-xs text-[color:var(--p-error-text)]" role="alert">{error}</span>;
  if (!show) return null;
  return (
    <span className="text-xs font-semibold text-[color:var(--p-accent)]" role="status">
      <span aria-hidden="true">✓</span> Saved
    </span>
  );
}
