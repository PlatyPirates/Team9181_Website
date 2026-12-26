import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import type { Counts } from "@/lib/tasks";
import { card, muted } from "./styles";

/** Open tasks, on your own profile. Hidden for people who can't open Tasks. */
export default async function TasksCard() {
  const { data } = await (await createClient()).rpc("tsk_my_counts");
  const c = data as Counts | null;
  if (!c) return null;
  return (
    <section className={card}>
      <h2 className="font-display text-lg font-bold">Tasks</h2>
      <p className="mt-1 text-sm">{c.open ? <><b>{c.open} open</b>{c.overdue ? `, ${c.overdue} late` : ""}</> : "Nothing on your list."}</p>
      {c.next && <p className={`mt-1 text-sm ${muted}`}>Next: {c.next.title}</p>}
      <Link href="/portal/tasks" className="mt-2 inline-block text-sm">My tasks →</Link>
    </section>
  );
}
