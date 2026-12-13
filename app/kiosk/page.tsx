import type { Metadata } from "next";
import { KioskClient } from "./KioskClient";

// The shop kiosk. Static shell; everything live happens in the browser against
// Supabase (Realtime pings + database functions), so a kiosk left on all day
// costs no Vercel CPU. The screen is not signed in as anyone: it holds a
// device token from pairing (Attendance > Kiosks).
export const metadata: Metadata = { title: "Kiosk · Attendance", robots: { index: false } };

export default function KioskPage() {
  return <KioskClient />;
}
