// Which layout Team Events has on this device: the one Tasks, Calendar and Documentation use, or the one from before.
// The portal layout and EvtPage read the cookie on the server, LookButton writes it.
export const EVT_LOOK_COOKIE = "events-look";
export type EvtLook = "new" | "classic";
export const asEvtLook = (v: unknown): EvtLook => (v === "classic" ? "classic" : "new");
