import Link from "next/link";
/** Says that this isn't public, and leads back to where it's edited. */
export const PreviewBar = ({ children, back }: { children: string; back: string }) => (
  <div className="theme-fixed flex flex-wrap items-center justify-between gap-x-5 gap-y-1 bg-gold px-6 py-2.5 text-[0.92rem] text-maroon-deep"><span><b>Draft preview.</b> {children}</span><Link href={back} className="font-bold text-maroon-deep hover:text-maroon-deep">Back to editing</Link></div>
);
