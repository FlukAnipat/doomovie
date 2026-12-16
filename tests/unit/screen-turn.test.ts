import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { screenTurnConfig } from "@/lib/screen/turn";
import { screenIceConfigSchema } from "@/lib/screen/ice";

afterEach(() => vi.unstubAllEnvs());
it("retains direct ICE when no relay has been provisioned", () => {
  vi.stubEnv("SCREEN_TURN_URLS", "");
  vi.stubEnv("SCREEN_TURN_SECRET", "");
  expect(screenTurnConfig().relayConfigured).toBe(false);
});
it("issues bounded anonymous coturn credentials without disclosing the shared secret", () => {
  vi.stubEnv(
    "SCREEN_TURN_URLS",
    "turn:relay.example.com:3478?transport=udp,turns:relay.example.com:443?transport=tcp",
  );
  vi.stubEnv("SCREEN_TURN_SECRET", "test-shared-secret");
  const result = screenIceConfigSchema.parse(screenTurnConfig(1000000));
  const turn = result.iceServers[1]!;
  expect(result.relayConfigured).toBe(true);
  expect(turn.username).toMatch(/^4600:/);
  expect(turn.credential).toBe(
    createHmac("sha1", "test-shared-secret")
      .update(turn.username!)
      .digest("base64"),
  );
  expect(JSON.stringify(result)).not.toContain("test-shared-secret");
  expect(screenTurnConfig(1000000).iceServers[1]!.username).not.toBe(
    turn.username,
  );
});
it.each([
  ["turn:relay.example.com:3478", ""],
  ["", "secret"],
  ["https://relay.example.com", "secret"],
  ["turn:user:password@relay.example.com", "secret"],
])(
  "rejects broken relay configuration instead of silently claiming relay support: %s",
  (urls, secret) => {
    vi.stubEnv("SCREEN_TURN_URLS", urls);
    vi.stubEnv("SCREEN_TURN_SECRET", secret);
    expect(() => screenTurnConfig()).toThrow();
  },
);
