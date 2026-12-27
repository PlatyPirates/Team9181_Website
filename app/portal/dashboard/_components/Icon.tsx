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
  flag: "M5 21V4M5 4h13l-3 4.5 3 4.5H5",
  battery: "M3 8h15v8H3zM21 11v2M6.5 11v2M10 11v2",
  poll: "M4 6h12M4 12h16M4 18h8",
  heart: "M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19",
  trophy: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8",
} as const;
export default function WidgetIcon({ name, className }: { name: WidgetInfo["icon"]; className?: string }) {
  if (!(name in PATHS)) return <PortalIcon name={name as Parameters<typeof PortalIcon>[0]["name"]} className={className} />;
  return <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name as keyof typeof PATHS]} /></svg>;
}
