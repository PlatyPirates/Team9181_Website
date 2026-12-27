/** Ask the browser not to clear this screen's pairing when the device runs low on space. */
export function keepPairing() { navigator.storage?.persist?.().catch(() => {}); }

/** On a pairing form. An iPad keeps separate data for Safari and for the icon, so the code has to go into the icon. */
export default function InstallHint() {
  return (
    <p className="mb-0 mt-5 border-t border-[color:var(--p-border)] pt-4 text-sm text-[color:var(--p-text-muted)] [@media(display-mode:fullscreen)]:hidden [@media(display-mode:standalone)]:hidden">
      <b>Want it as an app?</b> Add this page to the Home Screen first, open it from the new icon, and type the code there. After that it opens by itself, with no code.
    </p>
  );
}
