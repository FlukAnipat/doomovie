import { describe, expect, it, vi, beforeEach } from "vitest";
vi.mock("@/lib/account/profile", async (original) => ({
  ...(await original<typeof import("@/lib/account/profile")>()),
  profileRpc: vi.fn(),
}));
import { profileRpc } from "@/lib/account/profile";
import { accountRoomName } from "@/lib/account/room-identity";
describe("account room identity", () => {
  beforeEach(() => vi.clearAllMocks());
  it("uses the protected current display name, not the old device nickname", async () => {
    vi.mocked(profileRpc).mockResolvedValue({
      username: "fluk",
      displayName: "Fluk",
      role: "user",
      avatarPath: null,
      avatarUpload: true,
      announcement: "",
    });
    expect(await accountRoomName("fluk")).toBe("Fluk");
    expect(profileRpc).toHaveBeenCalledWith(
      "my_profile",
      undefined,
      expect.any(AbortSignal),
    );
  });
  it("falls back only to the current account name on lookup failure", async () => {
    vi.mocked(profileRpc).mockRejectedValue(new Error("offline"));
    expect(await accountRoomName("second_user")).toBe("second_user");
    expect(await accountRoomName("")).toBe("สมาชิก");
  });
  it("keeps legacy RPC input within twenty codepoints without splitting emoji", async () => {
    vi.mocked(profileRpc).mockResolvedValue({
      username: "fluk",
      displayName: "😀".repeat(20),
      role: "user",
      avatarPath: null,
      avatarUpload: true,
      announcement: "",
    });
    expect(Array.from(await accountRoomName("fluk"))).toHaveLength(20);
  });
});
