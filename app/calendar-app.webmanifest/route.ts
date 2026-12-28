import { appManifest } from "@/lib/site-icon-server";

/** The Calendar as an installed app. Signing in and events' links to other apps stay inside, so the scope is the whole site. */
export const GET = () => appManifest("calendar", { id: "/portal/calendar", scope: "/", name: "PlatyPirates Calendar", short_name: "Calendar", description: "Meetings, build nights, outreach and competitions for FRC Team 9181." });
