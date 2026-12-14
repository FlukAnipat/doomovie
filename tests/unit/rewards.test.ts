import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("@/lib/supabase/browser", () => ({ getBrowserClient: vi.fn() }));
import { getBrowserClient } from "@/lib/supabase/browser";
import { rewardRpc, rewardsSchema } from "@/lib/account/rewards";

describe("reward trust boundary", () => {
  beforeEach(() => vi.clearAllMocks());
  it("rejects client-supplied balances and invalid item codes before transport", async () => {
    await expect(
      rewardRpc("claim_daily_reward", { coins: 10000 }),
    ).rejects.toThrow("ตรวจข้อมูล");
    await expect(
      rewardRpc("buy_cosmetic", { p_code: "../admin", p_revision: 0 }),
    ).rejects.toThrow("ตรวจข้อมูล");
    await expect(
      rewardRpc("save_reward_settings", {
        p_revision: 0,
        p_daily_xp: -1,
        p_daily_coins: 0,
        p_level_base: 100,
        p_level_step: 50,
      }),
    ).rejects.toThrow("ตรวจข้อมูล");
    expect(getBrowserClient).not.toHaveBeenCalled();
  });
  it("does not leak database details and bounds request duration", async () => {
    const abortSignal = vi
      .fn()
      .mockResolvedValue({
        error: { code: "22023", message: "private balance detail" },
      });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc: vi.fn(() => ({ abortSignal })),
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(rewardRpc("claim_daily_reward")).rejects.toThrow("เงื่อนไข");
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  });
  it("rejects incomplete and forged balance snapshots", () => {
    expect(
      rewardsSchema.safeParse({ coins: -1, xp: 1, level: 1 }).success,
    ).toBe(false);
    expect(rewardsSchema.safeParse({ coins: Infinity }).success).toBe(false);
  });
});
