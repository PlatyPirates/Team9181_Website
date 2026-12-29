// Photos and videos of one event (server component; event page and wrap-up page).
import { bytesLabel, type EvtContext, type Media } from "@/lib/events";
import { deleteMedia, setMediaShare } from "../actions";
import { Act } from "./Act";
import { Pill, btnSmall, muted } from "./ui";

export function MediaGrid({ media, names, ctx, manages, noConsent }: {
  media: Media[]; names: Record<string, string>; ctx: EvtContext; manages: boolean; noConsent: Set<string>;
}) {
  const name = (uid: string | null) => (uid && names[uid]) || "Someone";
  return (
    <>
      {noConsent.size > 0 && (
        <p className={`mt-2 text-sm ${muted}`}>📷✕ {Array.from(noConsent).map(name).join(", ")} {noConsent.size === 1 ? "has" : "have"} no media consent in Profile. Don&apos;t mark photos of them OK to share.</p>
      )}
      {media.length ? (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {media.map((m) => (
            <li key={m.id} className="portal-surface min-w-0 overflow-hidden rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
              <a href={m.web_link ?? "#"} target="_blank" rel="noreferrer" className="block aspect-square bg-[color:var(--p-hint-bg)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/events/media/${m.id}/thumb`} alt={m.name} loading="lazy" className="size-full object-cover" />
              </a>
              <div className="space-y-1 p-2 text-xs">
                <div className="truncate" title={m.name}>{m.mime.startsWith("video/") ? "🎬 " : ""}{m.name}</div>
                <div className={muted}>{name(m.uploaded_by)} · {bytesLabel(m.size)}</div>
                <div className="flex flex-wrap gap-1.5">
                  {ctx.can("share_media") ? (
                    <Act className={btnSmall} quiet action={setMediaShare.bind(null, m.id, !m.share_ok)}>{m.share_ok ? "✓ OK to share" : "Mark OK to share"}</Act>
                  ) : m.share_ok ? <Pill tone="ok">OK to share</Pill> : null}
                  {(m.uploaded_by === ctx.me.id || manages) && <Act className={btnSmall} action={deleteMedia.bind(null, m.id)} confirm="Remove this file?">Remove</Act>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className={`mt-2 text-sm ${muted}`}>No photos or videos yet.</p>}
    </>
  );
}
