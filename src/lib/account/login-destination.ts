import { accountNext } from "./contracts";
import { profileRpc, profileSchema } from "./profile";

export function loginDestination(
  next: string | null | undefined,
  profile: unknown,
) {
  const verified = profileSchema.safeParse(profile);
  return verified.success && verified.data.role === "admin"
    ? "/admin"
    : accountNext(next);
}

export async function resolveLoginDestination(next: string | null | undefined) {
  try {
    const profile = await profileRpc(
      "my_profile",
      undefined,
      AbortSignal.timeout(8000),
    );
    return loginDestination(next, profile);
  } catch {
    // Optional profile/setup failures must not break ordinary account login.
    // Admin data and actions still independently enforce database permissions.
    return accountNext(next);
  }
}
