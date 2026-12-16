import { createHmac, randomUUID } from "node:crypto";
import { directScreenIce, type ScreenIceConfig } from "./ice";

/** Coturn REST authentication. Never send the shared signing secret to clients. */
export function screenTurnConfig(now = Date.now()): ScreenIceConfig {
  const raw = process.env.SCREEN_TURN_URLS?.trim();
  const secret = process.env.SCREEN_TURN_SECRET?.trim();
  if (!raw && !secret) return directScreenIce;
  if (!raw || !secret) throw new Error("Incomplete TURN configuration");
  const urls = raw.split(",").map((url) => url.trim());
  if (
    urls.length > 6 ||
    urls.some(
      (url) =>
        !/^turns?:[a-z0-9.[\]:-]+(?::\d+)?(?:\?transport=(?:udp|tcp))?$/i.test(
          url,
        ),
    )
  )
    throw new Error("Invalid TURN URLs");
  const username = `${Math.floor(now / 1000) + 3600}:${randomUUID()}`;
  return {
    iceServers: [
      ...directScreenIce.iceServers,
      {
        urls,
        username,
        credential: createHmac("sha1", secret)
          .update(username)
          .digest("base64"),
      },
    ],
    relayConfigured: true,
  };
}
