"use client";
import { useFormStatus } from "react-dom";

/** A submit button that says what it's doing while the form is working. */
export default function PendingButton({ className, busy, children }: { className: string; busy: string; children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending} aria-busy={pending}>{pending ? busy : children}</button>;
}
