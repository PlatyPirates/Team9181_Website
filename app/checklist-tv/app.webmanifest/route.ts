import { appManifest } from "@/lib/site-icon-server";

/** The buildspace's checklists as an installed app. It shares Tasks TV's icon. */
export const GET = () => appManifest("tasks-tv", { id: "/checklist-tv", scope: "/checklist-tv", display: "fullscreen", name: "PlatyPirates Checklists TV", short_name: "Checklists TV", description: "FRC Team 9181's checklists on a big screen." });
