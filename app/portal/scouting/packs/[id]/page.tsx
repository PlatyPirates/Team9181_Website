import type { Metadata } from "next";
import { PackEditor } from "../../_components/PackEditor";

export const metadata: Metadata = { title: "Season pack · Competition" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <PackEditor id={(await params).id} />; }
