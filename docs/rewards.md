# Check-in, achievements, cosmetics and wallet

Apply `20261214001700_rewards_and_shop.sql` after 016, then
`20261214001800_member_source_access.sql`. Never rerun setup.sql on an existing
project. Neither migration has been applied to hosted Supabase by the agent.

## Scope

All four profile menus have real server-backed flows:

- Daily check-in: one grant per account per Bangkok calendar day.
- Achievements: cumulative check-ins and progressive levels, explicitly claimed.
- Shop/inventory: confirmed coin purchases, level requirements, ownership and
  equip/reset of name colors, profile-badge frames and name effects.
- Wallet: actual XP/coins, check-in count, next-level progress and last 20 ledger
  entries. This is not real money; no payment or exchange features exist.

New accounts start with zero XP/coins and neutral white names. Existing member
locks remain unchanged; unlock checkin/levels/shop/inventory in Admin when ready.
Verified admins may test without unlocking for members. Access is rechecked
server-side on every mutation. Unavailable schema means disabled menus, not fake
wallets. App-time rewards and public leaderboard remain unimplemented/disabled.
There are no rewards for video playback, YouTube viewing, likes or subscriptions.

## Integrity

Private tables have no client access. Wallet row locks serialize account grants,
purchases and equipment. Ledger unique keys make daily/achievement retries
idempotent; inventory keys prevent double purchase charges. Prices/rewards come
from locked database catalog rows and stale revisions are rejected. Users never
submit amounts or another wallet identifier. No operator endpoint edits balances.
Completed grants are not changed when settings change. Changing level formulas
does recalculate displayed levels from existing XP, disclosed before saving.

Admin can change check-in XP/coins, level base/step, existing catalog item
names/prices/required levels/availability, and achievement names/targets/amounts/
availability. Catalog style tokens are closed enums, not arbitrary CSS or HTML.
Inactive owned items remain usable. Milestone frames are delivered once through
achievement claims. Equipment currently applies to the account badge/profile UI,
not room chat or public identity data.

017 is covered by pgTAP security/duplicate/stale-price/ownership tests. Local
browser tests use mock RPCs; they do not prove hosted SQL correctness. Run database
tests against a disposable/local Supabase before production rollout.

018 exposes only effective source-menu booleans. Locked room source menus render
disabled buttons with reduced opacity, not navigable links. Server admission
checks from 016 remain authoritative; old clients cannot bypass locks by URL.

## Account rewards UI

The four dialogs share a navy/mint visual system with persistent title/close
actions, separate level/XP/coin summary, and internally scrolling content.
Daily rewards have a clear received state; achievements use compact rows with
styled progress bars and claim actions; the shop has category filters, distinct
color/frame/effect previews, owned/equipped states and a focused confirmation
step. Disabled purchase actions explain missing coins or required levels rather
than resembling active gold buttons. Wallet statistics and ledger empty states
show only server-provided data. Browser layout checks cover 1440, 390 and 320px
widths, including keeping close controls in view after scrolling.
