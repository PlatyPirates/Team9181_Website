import { appManifest } from "@/lib/site-icon-server";

/** The build space's task boards as an installed app. */
export const GET = () => appManifest("tasks-tv", { id: "/tv", scope: "/tv", display: "fullscreen", name: "PlatyPirates Tasks TV", short_name: "Tasks TV", description: "FRC Team 9181's task boards on a big screen." });
