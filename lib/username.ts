// Username rules, shared by signup and the Profile "Change username" form.
export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._-]{1,30})[a-z0-9]$/;
export const USERNAME_PATTERN = "[a-zA-Z0-9][a-zA-Z0-9._\\-]{1,30}[a-zA-Z0-9]";
export const USERNAME_HINT = "3 to 32 characters: letters, numbers, dots, dashes or underscores.";

export function cleanUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, "");
}
