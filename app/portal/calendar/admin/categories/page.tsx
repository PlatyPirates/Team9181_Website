import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { getCalendarContext } from "@/lib/calendar/server";
import CalendarPage from "../../CalendarPage";
import { createCategoryForm, updateCategoryForm } from "../actions";
import { btnCta, btnSmall, card, inputCls, muted } from "../../styles";

export const metadata: Metadata = { title: "Calendar categories" };

export default async function CategoriesPage() {
  const member = await requireMember("/portal/calendar/admin/categories");
  const ctx = await getCalendarContext(member);
  if (!ctx.perms.includes("manage_categories")) redirect("/portal/calendar");
  return (
    <CalendarPage active="categories" perms={ctx.perms} over="CALENDAR ADMIN" title="Categories"
      sub={<>
        <p className="max-w-2xl">
          Rename categories or change their colors any time; events update everywhere. Archiving hides a category from the picker but keeps it on past events.
          Members can still type a one-off custom label on any event.
        </p>
        <p className="max-w-2xl">
          <strong>Public Events</strong> categories (like Outreach and Competition) appear in the &ldquo;Upcoming Events&rdquo; list under the
          calendar on the public site, about a year ahead. Only events that are also on the Public Calendar show up there.
        </p>
        <p className="max-w-2xl">
          <strong>Who&apos;s coming</strong> categories show who&apos;s coming and who&apos;s out on their events. Turn it off for things nobody attends, like deadlines and holidays.
        </p>
      </>}>
      <ul className="grid gap-2">
        {ctx.categories.map((c) => (
          <li key={c.id} className={`${card} p-3`}>
            <form action={updateCategoryForm} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="id" value={c.id} />
              <input type="color" name="color" defaultValue={c.color} aria-label={`${c.name} color`} className="h-9 w-12 rounded border border-[color:var(--p-border)]" />
              <input name="name" defaultValue={c.name} maxLength={60} className={`${inputCls} max-w-xs`} aria-label="Name" />
              <label className="flex items-center gap-2 text-sm" title="List this category's public events under the calendar on the public site">
                <input type="checkbox" name="public_list" defaultChecked={c.public_list === true} /> Public Events
              </label>
              <label className="flex items-center gap-2 text-sm" title="Events in this category show who's coming and who's out">
                <input type="checkbox" name="ask_coming" defaultChecked={c.ask_coming !== false} /> Who&apos;s coming
              </label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={c.archived} /> Archived</label>
              {c.is_preset && <span className={`text-xs ${muted}`}>starter category</span>}
              <button className={btnSmall}>Save</button>
            </form>
          </li>
        ))}
      </ul>

      <form action={createCategoryForm} className={`${card} mt-6 flex flex-wrap items-center gap-3 p-4`}>
        <input type="color" name="color" defaultValue="#0f766e" aria-label="New category color" className="h-9 w-12 rounded border border-[color:var(--p-border)]" />
        <input name="name" placeholder="New category name" maxLength={60} required className={`${inputCls} max-w-xs`} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="public_list" /> Public Events</label>
        <button className={btnCta}>Add category</button>
      </form>
    </CalendarPage>
  );
}
