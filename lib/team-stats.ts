// Shared bits for the member-count stats (Crew Roster tiles + home page).
export const TEAM_STAT_KEYS = ["students", "mentors"] as const;
export type TeamStatKey = (typeof TEAM_STAT_KEYS)[number];

export const TEAM_STATS_TAG = "team-stats";

export const TEAM_STAT_INFO: Record<TeamStatKey, { title: string; publicLabel: string; counts: string }> = {
  students: { title: "Students", publicLabel: "Members", counts: "Active students" },
  mentors: { title: "Mentors", publicLabel: "Mentors", counts: "Active mentors and Leads" },
};

export interface TeamStatRow {
  key: TeamStatKey;
  override: number | null;
  show_public: boolean;
  updated_at: string | null;
}

export const isTeamStatKey = (k: string): k is TeamStatKey => (TEAM_STAT_KEYS as readonly string[]).includes(k);
