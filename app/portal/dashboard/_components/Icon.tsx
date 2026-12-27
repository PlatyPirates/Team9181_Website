import PortalIcon from "@/components/PortalIcon";
import type { WidgetInfo } from "@/lib/dashboard";

const PATHS = {
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2zM10 21h4",
  note: "M5 4h14v11l-5 5H5zM14 20v-5h5",
  link: "M4 8h16v8H4zM8 12h5m3 0h.01",
  star: "M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17l-5.6 3.2 1.2-6.2L3 9.6l6.3-.8z",
  mega: "M4 10v4h3l9 5V5l-9 5zM19 9.5a4 4 0 0 1 0 5",
  chart: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6",
} as const;
export default function WidgetIcon({ name, className }: { name: WidgetInfo["icon"]; className?: string }) {
  if (!(name in PATHS)) return <PortalIcon name={name as Parameters<typeof PortalIcon>[0]["name"]} className={className} />;
  return <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name as keyof typeof PATHS]} /></svg>;
}
