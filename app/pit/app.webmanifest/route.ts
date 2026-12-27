import { appManifest } from "@/lib/site-icon-server";

/** The pit screen as an installed app. Its sign-in link stays inside, so the scope is the whole site. */
export const GET = () => appManifest("pit", { id: "/pit", scope: "/", display: "fullscreen", name: "PlatyPirates Pit", short_name: "Pit", description: "FRC Team 9181's matches, queue times and batteries." });
