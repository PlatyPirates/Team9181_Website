import { appManifest } from "@/lib/site-icon-server";

/**
 * The Calendar as an installed app. It opens /calendar-app, which has only the calendar. Links to the rest of the portal are
 * outside the scope, so the phone opens them with its own way back. The id is where it opened at first: installed apps go by it.
 */
export const GET = () => appManifest("calendar", { id: "/portal/calendar", start_url: "/calendar-app", scope: "/calendar-app", name: "PlatyPirates Calendar", short_name: "Calendar", description: "Meetings, build nights, outreach and competitions for FRC Team 9181." });
