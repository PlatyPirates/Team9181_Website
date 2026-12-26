import "server-only";

/** A hard-to-guess ntfy topic for someone who hasn't set up phone alerts. */
export const suggestTopic = (username: string) => `platypirates-${username.replace(/[^a-z0-9_-]/gi, "").slice(0, 40)}-${crypto.randomUUID().slice(0, 8)}`;

/** Where the shared team alerts go (set on the server, not in the portal). */
export const teamInboxAddress = () => (process.env.RECRUITING_ALERT_EMAIL || "").split(",").map((e) => e.trim()).filter(Boolean).join(", ");
