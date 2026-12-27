import { appManifest } from "@/lib/site-icon-server";

/** Pit Crew as an installed app. Its sign-in link stays inside, so the scope is the whole site. */
export const GET = () => appManifest("crew", { id: "/pit-crew", scope: "/", name: "PlatyPirates Pit Crew", short_name: "Pit Crew", description: "Robot problems, the before-match checklist and batteries for FRC Team 9181's pit crew." });
