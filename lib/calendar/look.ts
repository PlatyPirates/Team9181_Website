// Which layout the Calendar has on this device: the one Tasks, Inventory and Documentation use, or the one from before.
// The portal layout and CalendarPage read the cookie on the server, LookButton writes it.
export const CAL_LOOK_COOKIE = "calendar-look";
export type CalLook = "new" | "classic";
export const asCalLook = (v: unknown): CalLook => (v === "classic" ? "classic" : "new");
