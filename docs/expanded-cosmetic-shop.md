# Expanded cosmetic shop (038)

Review/apply `20261216003800_expanded_cosmetic_catalog.sql` after 037 and deploy
the shared style allowlist/UI in the same release. Old clients reject unknown
styles, so active users should refresh after deployment.

Adds **24** original CSS-rendered products (8 name colors, 8 frames, 8 effects)
to the existing 7. It neither copies reference artwork nor downloads third-party
sprites. Prices, level requirements and availability are editable in Admin.
Old catalogue prices, ownership, wallets and equipped codes are untouched.

The shop includes a profile fitting area, search, category filters, sorting,
purchase confirmation, inventory and reset controls. Trying an item makes no
purchase/equip RPC and spends no currency. Owned/equipped status still comes
from Supabase; no fake ownership or visual privilege badges are introduced.
The profile name/photo appear in previews when available, otherwise a neutral
fallback is shown.

Shared scoped styles render consistently in the header, room members/requesters
and member statistics. Default names stay white. Only allowlisted classes are
used, with no arbitrary CSS/URLs. Animation is deliberately limited to a slow
text glow on one effect and disabled for reduced motion. No flashing particles
or large animated sprites obscure names or playback.

Reference screenshots guide the dark/glowing visual direction, not role labels
or gameplay. Decorative crowns never confer administrator or host privileges.
SQL/browser tests are separate: this pass does not apply hosted SQL or deploy.
