# Source-link addendum — classifier, browser probe and source menus

## Approved incremental order

The user chose option 1: deliver the shared classifier, metadata probe and menu
first, then separately review YouTube Step 7b, Netflix Step 7c and HLS Step 7d.
This brings the pure parser part of Step 9 forward; Step 9 must reuse this
classifier, not introduce a competing parser.

## Non-negotiable source boundary

Do not scrape/read other sites' playback pages, extract concealed media URLs,
proxy streams or bypass origin/referer/token/access restrictions. A later feature
request must not introduce those behaviors. Browser metadata probing is **not**
page scraping: it hands a user-provided HTTPS URL to a temporary native video
element and observes media events only. No HTML is read, parsed or searched.

## Classifier

`src/lib/source/classify.ts` is a pure `string -> ClassifiedLink` function with
no DOM/network/environment reads.

1. Trim, parse with `new URL`, strip fragments, reject >2048-character input or
   normalized URLs, non-HTTPS, credentials and embedded whitespace/control chars.
2. Reject literal/canonicalized private/local IPs and local hostnames, including
   IPv4 short/decimal/hex forms, IPv6 loopback/link-local/ULA and mapped IPv4.
   There is no development bypass in this delivery. A future exception must
   be explicitly development-only; production never relaxes this rule.
3. Exact YouTube hosts support watch, short links, embed and shorts with one
   11-character video ID. Pure playlists are webpages. `start` takes precedence
   over `t`; accept integer seconds or h/m/s notation, rejecting invalid/unsafe
   values. Fragment timestamps are discarded, not converted into shared state.
4. `.m3u8` pathname => HLS; `.mp4/.webm/.m4v/.ogv` => HTML5, case-insensitively.
   Query strings never determine the format. Other explicit extensions are
   webpages/unsupported resources. Extensionless paths are unknown media.
5. Netflix is an exact constant-host allowlist, currently `netflix.com` and
   `www.netflix.com`. Arbitrary subdomains or names in a path grant no provider
   identity.

URL normalization converts Unicode domains to ASCII/punycode and encodes Unicode
paths through the platform URL parser. No substring domain matching is used.
Classification is not a rights check, codec guarantee, or proof that the host
will serve the URL to all members.

Pure hostname validation cannot resolve DNS, prevent DNS rebinding or inspect
redirects. This is not a server-side URL fetch feature. User-approved probes
remain direct browser media requests; do not treat this classifier as an SSRF
guard for a future server fetch/proxy.

## Probe and admission

`src/lib/source/probe.ts` creates an off-DOM video with `preload="metadata"`,
waits for `loadedmetadata`/error for at most 10 seconds, and removes its source,
listeners and timer on success/error/edit/close/abort. It does not invoke play,
inspect document content, fetch manifests or use custom request credentials.

The live source form requires rights confirmation before contacting the media
origin. Both recognized HTML5 and unknown media must pass metadata probing
before `set_room_source` is invoked. Unknown media succeeds as provider `html5`.
The actual room adapter still checks playable readiness and codecs on each
member's machine. One member's error does not stop other members or chat.

The final persisted reference is the normalized, fragment-free URL. Direct
Storage signing URLs remain disallowed, preserving the canonical object-path
flow. Nonfinite live duration is reported as unsupported in this delivery;
HLS live `autoSync=false` handling is Step 7d, not silently approximated.

Browsers generally do not expose the HTTP status or precise CORS failure through
video error events. An unknown media error/timeout gets the required webpage
guidance. Known media network/source failures get the upstream-expired/deleted/
restricted guidance; actual decode error gets the codec message. Do not claim a
specific 403/404/CORS cause without supporting error information.

## UI and adapter availability

This section records the initial classifier increment (`152edd6`). YouTube is
now implemented separately in Step 7b; see `docs/step-07b.md` for current
admission/consent and playback behavior. Netflix/HLS remain pending.

Shared `LinkSourceDialog` is used by live and demo rooms:

- Menus: Other links / YouTube / Netflix / Upload.
- All URL menus share one field, **วางลิงก์วิดีโอ**, and one classifier.
  Menus provide context, not an instruction to force the wrong adapter.
- **ตรวจลิงก์** shows the classification; **โหลดเข้าห้อง** stays disabled until
  the supported source passes checks. URL edits, menu/rights changes or closing
  the dialog invalidate/cancel previous checks.
- YouTube, Netflix and HLS are classified but disabled in real rooms until their
  respective adapter steps. Merely classifying them causes no external request.
- Upload remains visibly unavailable in real rooms; the demo may select a local
  filename for mock preview only. No real file is uploaded or played there.
- Demo link selection never probes remote media; unknown media cannot falsely
  pass as playable. Mock YouTube/Netflix previews are still labeled UI examples.

The HTML5 resolver now accepts classified known formats and extensionless URLs,
uses null MIME hints for unknown media, maps `.m4v` to MP4 and `.ogv` to Ogg,
and always strips fragments through the same classifier. This expands direct
link support only; no HLS library/adapter or page extractor is included.

## Tests and remaining stages

Unit tests cover types/hosts/timestamps/Unicode/normalization/spoofed domains,
private IP variants, malformed inputs, and probe success/error/timeout/abort/
cleanup. Browser tests use locally generated original WebM and intercepted
media responses, including extensionless files, unreachable media, HTML pages,
stale inspection invalidation, rights gating and blocked future adapters.
No third-party HLS playlist or segment was accessed.

Initial complete local checks passed typecheck/lint/build and 223 unit tests.
The first browser run found two references to the old tab name; updating them
to the new menu label restored the existing focus/keyboard assertions without
weakening them. The next complete run passed all 32 browser tests. A further
regression covers editing while metadata is still pending, so a late result
cannot re-enable submission for an old URL. Final results are recorded after
the last rerun:

- `pnpm typecheck`, `pnpm lint` (zero warnings), `pnpm build`: passed.
- `pnpm test`: all 223 tests in 17 files passed.
- `pnpm exec playwright test`: all 32 desktop/mobile Chromium tests passed.
- Reviewed the 360px source-dialog screenshot.

Hosted/source-site acceptance remains user-run: no user-provided external URL,
hosted mutation, public HLS resource or Safari device was tested by the agent.

Before Step 7d: review and pin the then-latest hls.js README/API/events/CORS,
implement lazy loading and native fallback, bounded fatal recovery, live
autoSync handling, and destroy/detach race tests. The user must choose/approve
any public HLS stream before it is used.

Step 10 must separately present the tradeoff for broad `media-src https: blob:`
and `connect-src https:` before changing CSP. Do not alter CSP here.
No new dependency, SQL migration, generated types, configuration, or environment
change is needed for this delivery.
