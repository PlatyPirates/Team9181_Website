// Which layout the Calendar has on this device: the one Tasks, Inventory and Documentation use, or the one from before.
// The portal layout and CalendarPage read the cookie on the server, LookButton writes it.
export const CAL_LOOK_COOKIE = "calendar-look";
export type CalLook = "new" | "classic";
// The details panel on the right of the calendar on a computer. On unless it was hidden on this device.
export const CAL_PANE_COOKIE = "calendar-pane";
/** How wide it was dragged, in pixels. */
export const CAL_PANE_W_COOKIE = "calendar-pane-w";
export const asCalPaneW = (v: unknown) => { const n = Number(v); return n >= 240 && n <= 2000 ? n : null; };
export const asCalPane = (v: unknown) => v !== "off";
export const asCalLook = (v: unknown): CalLook => (v === "classic" ? "classic" : "new");
