import type { Metadata } from "next";
import { ShiftsPage } from "../_components/Shifts";

export const metadata: Metadata = { title: "Shifts · Competition" };
export default function Page() { return <ShiftsPage />; }
