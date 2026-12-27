import { appManifest } from "@/lib/site-icon-server";

/** The public website as an installed app. */
export const GET = () => appManifest("site", { id: "/", name: "PlatyPirates | FRC Team 9181", short_name: "PlatyPirates", description: "FRC Team 9181, an all-girls FIRST Robotics Competition team." });
