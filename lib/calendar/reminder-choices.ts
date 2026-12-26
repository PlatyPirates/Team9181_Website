// Shared by the browser (Calendar settings, Settings) and the server.
export const REMINDER_CHOICES = [
  { minutes: 15, label: "15 minutes before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 1440, label: "1 day before" },
] as const;
