import { profileRpc, profileSchema } from "./profile";
import { nicknameSchema } from "@/lib/room/contracts";

// A real-room name comes from the current authenticated profile, never the
// device-wide demo nickname left by another login. SQL remains authoritative.
export async function accountRoomName(
  accountFallback: string,
): Promise<string> {
  try {
    const profile = profileSchema.safeParse(
      await profileRpc("my_profile", undefined, AbortSignal.timeout(8000)),
    );
    if (profile.success)
      return Array.from(profile.data.displayName).slice(0, 20).join("");
  } catch {
    /* A temporary profile failure must not prevent room entry. */
  }
  const fallback = nicknameSchema.safeParse(accountFallback);
  return fallback.success ? fallback.data : "สมาชิก";
}
