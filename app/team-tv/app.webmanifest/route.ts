import { appManifest } from "@/lib/site-icon-server";

/** The Team Dashboard TV as an installed app. Its sign-in link stays inside, so the scope is the whole site. */
export const GET = () => appManifest("team-tv", { id: "/team-tv", scope: "/", display: "fullscreen", name: "PlatyPirates Dashboard TV", short_name: "Dashboard TV", description: "FRC Team 9181's Team Dashboard on a big screen." });
