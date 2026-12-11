/** Pure format check; no env reads and no accidental Supabase credentials. */
export function parseYoutubeKey(value: unknown): string | null {
  return typeof value === "string" && /^AIza[A-Za-z0-9_-]{35}$/.test(value)
    ? value
    : null;
}
