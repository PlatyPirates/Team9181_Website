import "server-only";
import { markStaleLinksDirty, syncDirtyLinks } from "@/lib/calendar/google-sync";
import { sendDueReminders } from "@/lib/calendar/reminders";
import { runTrainingJobs } from "@/lib/training-notify";
import { runAttendanceJobs } from "@/lib/attendance-notify";
import { runEventJobs } from "@/lib/events-notify";
import { runInventoryAlerts } from "@/lib/inventory-notify";
import { runTaskAlerts } from "@/lib/tasks-notify";
import { runChecklistJobs } from "@/lib/checklists-notify";
import { sendDashboardAlerts } from "@/lib/dashboard-notify";
import { runDocJobs } from "@/lib/docs-drive";
import { runDocAlerts } from "@/lib/docs-notify";
import { checkShipments } from "@/lib/tracking-carriers";
import { runSubscriptionAlerts } from "@/lib/finance-subscriptions-notify";

/**
 * The website's background job: calendar reminders, Google pushes, Training
 * alerts, Attendance's nightly auto-close and Inventory's low-stock digest and
 * Finances' subscription renewal reminders, package tracking for Purchases, Tasks' due and late reminders, Checklists' repeating lists and reminders, the dashboards' countdown and number alerts, and Documentation's alerts and its look at Google Drive. Run
 * by /api/calendar/cron on the Lead's schedule, or by a Lead's "Run it now" button. Never throws.
 */
export async function runBackgroundJobs(tickMinutes = 30, google: { push?: boolean; pull?: boolean } = {}): Promise<Record<string, unknown>> {
  const started = Date.now();
  const result: Record<string, unknown> = {};
  try {
    result.reminders = await sendDueReminders(20_000, tickMinutes);
  } catch (e) {
    result.remindersError = e instanceof Error ? e.message : String(e);
  }
  try {
    await markStaleLinksDirty();
    result.google = await syncDirtyLinks(Math.max(5_000, 50_000 - (Date.now() - started)), google);
  } catch (e) {
    result.googleError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.training = await runTrainingJobs();
  } catch (e) {
    result.trainingError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.attendance = await runAttendanceJobs();
  } catch (e) {
    result.attendanceError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.events = await runEventJobs();
  } catch (e) {
    result.eventsError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.inventory = await runInventoryAlerts();
  } catch (e) {
    result.inventoryError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.subscriptions = await runSubscriptionAlerts();
  } catch (e) {
    result.subscriptionsError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.tracking = await checkShipments({ budgetMs: 6000 });
  } catch (e) {
    result.trackingError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.tasks = await runTaskAlerts();
  } catch (e) {
    result.tasksError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.checklists = await runChecklistJobs();
  } catch (e) {
    result.checklistsError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.dashboard = await sendDashboardAlerts(true);
  } catch (e) {
    result.dashboardError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.docAlerts = await runDocAlerts();
  } catch (e) {
    result.docAlertsError = e instanceof Error ? e.message : String(e);
  }
  try {
    result.docs = await runDocJobs(52_000 - (Date.now() - started));
  } catch (e) {
    result.docsError = e instanceof Error ? e.message : String(e);
  }
  result.ms = Date.now() - started;
  return result;
}
