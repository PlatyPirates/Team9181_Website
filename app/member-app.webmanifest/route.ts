import { appManifest } from "@/lib/site-icon-server";

/** The member portal as an installed app. */
export const GET = () => appManifest("site", { id: "/portal", name: "PlatyPirates Portal", short_name: "Platy Portal", description: "The FRC Team 9181 member portal." });
