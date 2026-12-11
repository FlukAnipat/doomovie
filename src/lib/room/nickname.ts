import { nicknameSchema } from "./contracts";

const key = "doomovie.nickname";
export function readNickname(): string {
  try {
    const parsed = nicknameSchema.safeParse(localStorage.getItem(key));
    return parsed.success ? parsed.data : "";
  } catch {
    return "";
  }
}
export function saveNickname(name: string): void {
  try {
    localStorage.setItem(key, nicknameSchema.parse(name));
  } catch {
    /* Storage may be unavailable in private mode. */
  }
}
