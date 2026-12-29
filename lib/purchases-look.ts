// Which layout Purchases has on this device: the one Tasks, Calendar and Team Events use, or the one from before.
// The portal layout and PurPage read the cookie on the server, LookButton writes it.
export const PUR_LOOK_COOKIE = "purchases-look";
export type PurLook = "new" | "classic";
export const asPurLook = (v: unknown): PurLook => (v === "classic" ? "classic" : "new");
