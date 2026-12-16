# iPhone receiving and restrictive networks

The original screen implementation had Google STUN only. A failed WebRTC
connection is not fixed by fullscreen, autoplay, or a smaller player.

## This change

- Viewers attach streams muted with `playsInline`, then explicitly enable audio.
- Streamless WebRTC track events are assembled into a MediaStream.
- Viewers can reconnect without restarting the host's capture or leaving the room.
- Both publisher and viewer request ICE configuration before negotiating.
- `/api/screen/ice` verifies the caller's Supabase JWT, admitted room membership,
  and screen access using the existing RPC. It returns no-store, one-hour coturn
  REST credentials, not the shared signing secret. No service-role key is used.

## Required operator setup

Provision an approved coturn-compatible TURN server with REST shared-secret
authentication (`use-auth-secret`). Configure its realm, certificates, public IP,
UDP/TCP listener, TLS listener and relay UDP port range/firewall correctly.
TLS over TCP on port 443 is recommended for restrictive networks. Use a dedicated
hostname/IP when port 443 is already occupied. Vercel cannot host the TURN daemon.

Set **server-only** deployment variables:

- `SCREEN_TURN_URLS`: comma-separated URLs such as
  `turn:relay.example.com:3478?transport=udp,turns:relay.example.com:443?transport=tcp`
- `SCREEN_TURN_SECRET`: the same secret configured on coturn.

Never prefix these variables with `NEXT_PUBLIC_`, commit real secrets, or paste
them into chat. Redeploy after configuration. Without both values the app still
has direct STUN only; it does not invent a working relay. Partial/invalid
configuration fails closed. `relayConfigured` means configured, not proven reachable.

Apply TURN bandwidth quotas, access controls and monitoring: authenticated room
members can receive reusable credentials valid for one hour. Revoking membership
blocks new issuance but cannot revoke an already-issued coturn credential before
expiry. Relaying one publisher to four receivers incurs server traffic.

## Automatic picture quality

Capture keeps the selected surface's native dimensions, requesting up to 60 fps.
The sender prefers preserving resolution over frame rate, with no deliberate
downscaling. The bitrate ceiling stays 30 Mbps for ordinary sources and grows with
source pixels/frame rate up to 50 Mbps for large/4K sources. These are adaptive
ceilings per viewer, not fixed upload rates or guaranteed image quality.
Four viewers can require substantial upload and TURN traffic (up to 200 Mbps
at the ceiling). Lower source resolution, weak Wi-Fi, CPU/decoder limitations,
and relay throughput still limit results. No codec is forced, preserving Safari
negotiation; unsupported encoder hints fall back without disconnecting the call.
Share the specific window/tab rather than a whole large desktop when small text
needs to be legible on a phone. No quality selector is added.

## Acceptance on actual devices

1. Start capture on desktop Chrome/Edge and receive on iPhone Safari over Wi-Fi.
2. Start muted, then enable audio via the explicit button.
3. Repeat with iPhone on cellular and publisher on a different network.
4. In a private test, force `iceTransportPolicy: "relay"` temporarily in browser
   tooling and verify the selected candidate pair is relay in WebRTC stats.
   Never publish SDP, ICE addresses, tokens or credentials in diagnostics.
5. Verify reconnect, stop, lock, leave, native/full-page fullscreen, and four viewers.

Automated loopback media tests cannot establish real TURN reachability or iOS
codec/decoder compatibility. This change neither provisions TURN nor deploys it.
