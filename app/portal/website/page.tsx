import type { Metadata } from "next";
import { requireLead } from "@/lib/auth";

export const metadata: Metadata = { title: "Website" };

// Placeholder. The design and mockups are in design_Docs/Website App Design.md.
export default async function Page() {
  await requireLead("/portal/website");
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <span className="font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">COMING SOON</span>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Website</h1>
      <p className="mt-3 max-w-xl text-[color:var(--p-text-muted)]">
        Edit the public pages from here: change words, photos and names, preview them, and publish. For Leads and the people they pick.
      </p>
      <p className="mt-3 max-w-xl text-[color:var(--p-text-muted)]">
        The design is ready and waiting for the go-ahead to build it.{" "}
        <a href="https://claude.ai/artifact/SJLjo3d33WANC8Scdu5a2p" target="_blank" rel="noopener">Open the design doc</a>, or find it in the
        repo under <span className="break-words">design_Docs/Website App Design.md</span>.
      </p>
    </main>
  );
}
