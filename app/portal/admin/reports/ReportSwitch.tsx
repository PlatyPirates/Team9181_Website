"use client";
import Link from "next/link";
import { box } from "@/components/portal/look-classes";
import { Mark, Switch, useSaved } from "@/app/portal/settings/_components/bits";
import { savePublicReports } from "./actions";

/** Lead setting: may visitors send reports, or only people who are signed in? */
export default function ReportSwitch({ on }: { on: boolean }) {
  const { value, put, msg } = useSaved(on, savePublicReports);
  return (
    <div className={`${box} p-5 text-sm`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="min-w-0 flex-[1_1_14rem]">
          <b className="block">Let people who aren&apos;t signed in send reports</b>
          <span className="text-[color:var(--t-muted)]">Off: visitors don&apos;t see the Report button on the public website or the sign-in page. Signed-in people always do.</span>
        </span>
        <span className="flex items-center gap-3"><Mark msg={msg} /><Switch on={value} onChange={put} label="Let people who aren't signed in send reports" /></span>
      </div>
      <p className="!mb-0 mt-3 text-[color:var(--t-muted)]">
        Reports land on the <Link href="/portal/tasks/b/website-feedback" className="font-semibold">Website feedback board</Link> in Tasks. The people picked to run that board are told about each one.
      </p>
    </div>
  );
}
