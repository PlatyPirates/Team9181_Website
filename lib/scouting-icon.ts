// The Home Screen icon for /scout: what a Lead can pick, and drawing it. Shared by the setting and the server.
export const SCOUT_ICON_TAG = "scout-icon";
export interface ScoutIcon { version: number; choice: string; background: string }
export const ICON_FILES = ["icon-180", "icon-192", "icon-512", "maskable-512"] as const;
export type IconFile = (typeof ICON_FILES)[number];
export const isIconFile = (s: string): s is IconFile => (ICON_FILES as readonly string[]).includes(s);
export const iconUrl = (i: ScoutIcon, f: IconFile) => `/scout/icon/${i.version}/${f}.png`;

/** `area` is the part of the picture to show, as fractions; it fills the icon. Without it the whole picture fits inside. */
export interface IconChoice { key: string; label: string; src: string; area?: [x: number, y: number, w: number, h: number] }
export const ICON_CHOICES: IconChoice[] = [
  { key: "platypus", label: "Platypus", src: "/platypus_9181.svg" },
  { key: "face", label: "Platypus up close", src: "/platypus_9181.svg", area: [0.26, -0.05, 0.7, 0.79] },
  { key: "patty", label: "Patty", src: "/patty.svg" },
  { key: "badge", label: "91 badge", src: "/favicon.svg" },
  { key: "badge81", label: "81 badge", src: "/badge-81.svg" },
  { key: "calendar", label: "Calendar", src: "/icon-calendar.svg" },
  { key: "attendance", label: "Clock", src: "/icon-attendance.svg" },
  { key: "pit", label: "Battery", src: "/icon-pit.svg" },
  { key: "crew", label: "Wrench", src: "/icon-crew.svg" },
  { key: "tasks-tv", label: "Task list", src: "/icon-tasks-tv.svg" },
  { key: "team-tv", label: "Chart", src: "/icon-team-tv.svg" },
];
export const ICON_BACKGROUNDS: [hex: string, label: string][] = [["#f1e6cf", "Parchment"], ["#fffdf8", "White"], ["#c9a24b", "Gold"], ["#6b1e2a", "Maroon"], ["#0f0d0c", "Black"]];

export function loadPicture(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file isn't a picture this browser can open. Use a PNG, JPG, WebP or SVG.")); i.src = src; });
}

/** For a browser tab, where the tab itself shows through. */
export const NO_BACKGROUND = "none";

/** `edge` lets the picture reach the sides. `safe` keeps the picture inside the circle Android may cut the icon to. */
export function drawIcon(img: HTMLImageElement, size: number, background: string, opt: { area?: IconChoice["area"]; fill?: boolean; safe?: boolean; edge?: boolean }): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  if (background !== NO_BACKGROUND) { g.fillStyle = background; g.fillRect(0, 0, size, size); }
  g.imageSmoothingQuality = "high";
  // An SVG can have no size of its own.
  const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
  const cover = opt.fill || !!opt.area;
  const [ax, ay, aw, ah] = opt.area ?? [0, 0, 1, 1];
  const room = opt.area ? size * (opt.safe ? 0.88 : 1) : cover ? size : size * (opt.edge ? 1 : opt.safe ? 0.68 : 0.86);
  const k = (cover ? Math.max : Math.min)(room / (aw * w), room / (ah * h));
  g.drawImage(img, size / 2 - (ax + aw / 2) * w * k, size / 2 - (ay + ah / 2) * h * k, w * k, h * k);
  return c;
}
