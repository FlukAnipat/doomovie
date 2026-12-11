# Step 2 — Design system and demo UI

## Scope

- Dark cinema theme with CSS-variable tokens, Anuphan body and Mitr headings
  self-hosted by `next/font/google`.
- Thai landing page, create/join demonstration, nickname dialog, and
  `/room/DMV7K2` demo room. Valid 6–8 character codes open independent demo
  views; they are not database room records.
- Desktop video area + 340px sidebar; mobile chat/people bottom sheet; theater
  mode; loading/empty/error/reconnecting/offline preview controls.
- Four source tabs with rights confirmation, safe external links, file selection
  cancellation, and UI-only YouTube ID input. No media is loaded.
- Presence readiness summary, per-viewer `canPlay`, chat-only mode, local text
  chat, owner-only control setting, simulated guest role, and copy-invite feedback.

No dependencies were added. Source type is introduced in
`src/lib/player/types.ts`; adapters and the sync engine are not implemented yet.

## Architecture and boundaries

- `src/components/home/home-shell.tsx`: demo entry flows.
- `src/components/room/room-shell.tsx`: local-only room composition/state.
- `conversation.tsx`: shared chat/people UI for sidebar and modal sheet.
- `nickname-dialog.tsx`: nickname validation and UI.
- `external-preview.tsx`: Netflix outbound card and local deadline-based counter.
- `src/components/video-source/source-dialog.tsx`: source input preview.
- `src/components/ui/{brand,modal}.tsx`: common brand and Base UI modal composition.
- `src/lib/demo/model.ts`: fixtures, Zod UI schemas, readiness summary, minimal
  safe outbound-link validation.
- `src/app/globals.css`: tokens, responsive layouts, illustrations, focus styles,
  reduced motion, dialogs and sheet.

`canPlay` affects the local playback preview, not room-management permission.
An owner who cannot watch can still select another source. Demo chat IDs do not
require secure-context crypto, so local LAN HTTP previews work. Clipboard failures
provide an alternative instruction.

All changes are ephemeral and refresh resets the room. Real anonymous auth,
membership, capacity enforcement, persistence and authorization belong to later
steps. The role switch is deliberately labeled **simulation**.

The countdown uses a local 5-second deadline and cleans up its interval on
completion/unmount. It does **not** claim server-clock adjustment, broadcasting,
sound permission or playback control. Those belong to Steps 5/6/7c.
No YouTube/Netflix scripts, proxy requests, streams, iframe or `<video>` are used.
The Netflix link only accepts HTTPS `netflix.com` or its dot-delimited subdomains,
rejects credentials, and uses `target="_blank" rel="noopener noreferrer"`.

The YouTube tab currently accepts an 11-character video ID only; full URL
extraction and comprehensive parser tests remain Step 9. URL metadata checking,
real upload progress/cancellation, signed URLs and actual players are also deferred.
Selected upload files are neither read nor sent.

## References checked before implementation

- Installed Next.js 16.5.1 docs:
  - `node_modules/next/dist/docs/app/api-reference/components/font.md`
  - `node_modules/next/dist/docs/app/api-reference/components/link.md`
  - `node_modules/next/dist/docs/app/api-reference/file-conventions/dynamic-routes.md`
- https://ui.shadcn.com/docs/components/base/dialog
- https://base-ui.com/react/components/dialog (Base UI 1.9.0)
- https://base-ui.com/react/components/tabs.md

## Manual review

1. Run `pnpm dev` (or
   `npm exec --yes --package=pnpm@12.29.0 -- pnpm dev`) with the existing env.
   Use the dev server already running rather than starting a second one.
2. Open `/`, click **สร้างห้อง**, enter a nickname, then **เข้าห้องจำลอง**.
   Try joining with code `DMV7K2`; invalid codes show an error.
3. Open `/room/DMV7K2`. Review at 360px and desktop widths. Open chat on mobile,
   switch to people, and send a message. Verify scrolling/focus with a keyboard.
4. Try **โหมดโรงภาพยนตร์**, **ฉันดูไม่ได้**, and **โหมดแชทอย่างเดียว**.
   The owner readiness count must change without removing anyone.
5. Open **ตั้งค่าห้อง**. Toggle owner-only control, then simulate a guest.
   Guest playback is disabled when owner-only is on.
6. In **เพิ่มวิดีโอ**, review all four tabs and required rights confirmation.
   Test MP4/WebM selection and cancellation; no upload should occur.
7. On the streaming tab use `https://www.netflix.com/title/123` (example path,
   not a guaranteed available title). Confirm the account/manual-sync disclaimer,
   outbound button and countdown to zero. No need to open Netflix to review UI.
8. Use **ทดสอบสถานะ UI** to inspect loading, empty, error, reconnecting and offline.
   Retry buttons restore the local ready view.
9. Check VoiceOver/NVDA and real mobile Safari manually; automated tests currently
   cover Chromium, not a complete accessibility certification or all browsers.

## Verification

Unit tests cover demo inputs, safe external previews, readiness, existing env
validation and class merging. Playwright covers home entry, input errors,
chat-as-text, unavailable/chat-only presence, source tabs, rights confirmation,
external allowlist, zero external media requests, countdown with a mocked clock,
host-only controls, theater mode, all states, and responsive dimensions at
360/768/1024/1440/1920px.

Accessibility checks cover Tab focus containment, arrow-key source tabs, Escape,
focus return, `aria-live` chat and reduced-motion skeletons. Core text tokens are
checked at WCAG AA 4.5:1 against both background and surface. The 16:9 player keeps
the same dimensions when switching to loading; decorative overflow is clipped
locally on the homepage. These checks do not guarantee zero CLS on every device.

Screenshots at 360px and 1440px are written to ignored Playwright `test-results/`
directories for visual inspection. Fonts are fetched during build, not from
Google at browser runtime; an offline cold build may need network/cache.

The existing user change to `next.config.ts` (`allowedDevOrigins`) is retained and
not included in this step's commit. Generated root `AGENTS.md` is retained and
committed as instructed by Next.js.

### Actual results — 2026-12-11

Executed with the existing local `.env` without reading or printing its values:

- `pnpm typecheck`: passed.
- `pnpm lint`: passed, zero warnings.
- `pnpm test`: 41 tests passed across 3 files.
- `pnpm build`: passed; `/` static, `/room/[code]` dynamic.
- `pnpm test:e2e`: 24 tests passed, retries disabled, desktop and mobile Chromium.
- `pnpm format:check`: passed.

The full `pnpm check` chain was rerun after fixes. Early checks found an obsolete
brand icon import, decorative horizontal overflow, ambiguous test locators against
Next.js's route announcer/background panels, and an instantaneous assertion during
asynchronous focus wrapping. The icon was replaced, decorative overflow contained,
locators scoped, and focus assertions use auto-retrying polling (no fixed sleeps).
Core checks were not disabled.

Room screenshots at 360px and 1440px were opened and visually inspected. Manual
review on real mobile Safari and with a screen reader is still outstanding.
