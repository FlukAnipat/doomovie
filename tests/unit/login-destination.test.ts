import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/account/profile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/account/profile")>()),
  profileRpc: vi.fn(),
}));
import { profileRpc } from "@/lib/account/profile";
import {
  loginDestination,
  resolveLoginDestination,
} from "@/lib/account/login-destination";

const member = {
  username: "admin",
  displayName: "Member",
  avatarPath: null,
  role: "member",
  avatarUpload: true,
  announcement: "",
};
describe("permission-based login destinations", () => {
  it("sends any verified administrator directly to the dedicated admin page", () => {
    expect(
      loginDestination("/lobby", {
        ...member,
        username: "another_user",
        role: "admin",
      }),
    ).toBe("/admin");
    expect(
      loginDestination("/room/ABCDEFG2/youtube", { ...member, role: "admin" }),
    ).toBe("/admin");
  });
  it("does not infer administrator privileges from the username or editable metadata", () => {
    expect(loginDestination(null, member)).toBe("/lobby");
    expect(
      loginDestination(null, { ...member, user_metadata: { role: "admin" } }),
    ).toBe("/lobby");
    expect(loginDestination("/room/ABCDEFG2/youtube", member)).toBe(
      "/room/ABCDEFG2/youtube",
    );
  });
  it("rejects malformed profiles and unsafe destinations", () => {
    expect(loginDestination(null, { role: "admin" })).toBe("/lobby");
    expect(loginDestination("https://attacker.test/admin", member)).toBe(
      "/lobby",
    );
  });
  it("reads the signed-in profile with a bounded request and safely falls back if unavailable", async () => {
    vi.mocked(profileRpc).mockResolvedValueOnce({ ...member, role: "admin" });
    await expect(resolveLoginDestination("/lobby")).resolves.toBe("/admin");
    expect(profileRpc).toHaveBeenCalledWith(
      "my_profile",
      undefined,
      expect.any(AbortSignal),
    );
    vi.mocked(profileRpc).mockRejectedValueOnce(
      new Error("private diagnostic"),
    );
    await expect(resolveLoginDestination("/room/ABCDEFG2")).resolves.toBe(
      "/room/ABCDEFG2",
    );
  });
});
