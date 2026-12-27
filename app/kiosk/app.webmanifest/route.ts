import { appManifest } from "@/lib/site-icon-server";

/** The attendance kiosk as an installed app. */
export const GET = () => appManifest("kiosk", { id: "/kiosk", scope: "/kiosk", display: "fullscreen", name: "PlatyPirates Attendance", short_name: "Attendance", description: "Check in and out at FRC Team 9181." });
