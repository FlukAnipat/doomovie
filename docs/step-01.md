# Step 1 — Scaffold

## Scope

Next.js App Router, strict TypeScript, Tailwind CSS, a minimal Thai landing page,
one shadcn/ui-derived Button, environment validation, and test/lint/format tools.
No backend connection or room functionality yet. Thai web fonts and full design
system belong to Step 2.

## Local setup

Use Node.js 22.13+ (22.x) or Node.js 24 LTS. Dependencies and pnpm are pinned.
If pnpm is unavailable, prefix commands with
`npm exec --yes --package=pnpm@12.29.0 --`.

1. Run `pnpm install --frozen-lockfile`.
2. Copy `.env.example` to `.env.local`.
3. Replace the URL and publishable key using your Supabase project's Connect
   dialog. Do not use a secret or service role key. Never commit `.env.local`.
4. Run `pnpm dev`, then open <http://localhost:3000>.

Until a Supabase project exists, the **public example values** in `.env.example`
may be used only to preview this disconnected scaffold. They are not credentials
and cannot authenticate or access a backend. No production defaults are provided.

Missing/invalid environment values stop dev/build with a Thai setup instruction.
Errors name fields only and never echo key values.

## Checks

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm format:check
pnpm exec playwright install chromium
pnpm test:e2e
```

E2E starts the production server on port 3100; build first with the same public
environment values. No real Supabase or video network requests are needed.

## References checked

- https://nextjs.org/docs/app/getting-started/installation
- https://nextjs.org/docs/app/api-reference/config/typescript
- https://nextjs.org/docs/app/api-reference/config/eslint
- https://nextjs.org/docs/app/guides/environment-variables
- https://ui.shadcn.com/docs/installation/next
- https://ui.shadcn.com/r/styles/base-nova/button.json
- https://vitest.dev/guide/
- https://playwright.dev/docs/test-configuration

TypeScript 6.0.3 was explicitly approved because current Next ESLint tooling
requires TypeScript <6.1. ESLint 9.39.5 avoids ESLint 10 peer conflicts in the
React plugin. shadcn components are owned source, not a runtime `shadcn` package.
Base UI, CVA, clsx and tailwind-merge support the Button; eslint-config-prettier
avoids formatter conflicts; Vite is Vitest's required peer. Supabase SDK and
coverage tooling are deferred until used.

## Verification — 2026-12-11

Run on Windows with Node.js 22.17.0 and pnpm 12.29.0. Public example values were
passed through the shell environment only; no real credentials or `.env.local`
were created.

| Check                      | Actual result                                               |
| -------------------------- | ----------------------------------------------------------- |
| `pnpm typecheck`           | Passed (`next typegen` + `tsc --noEmit`)                    |
| `pnpm lint`                | Passed, zero warnings                                       |
| `pnpm test`                | Passed, 20 tests in 2 files                                 |
| `pnpm build`               | Passed, `/` and framework not-found prerendered             |
| `pnpm format:check`        | Passed                                                      |
| `pnpm test:e2e`            | Passed, desktop and 360px Chromium (2 tests)                |
| `pnpm dev` with env absent | Expected exit 1, Thai setup error names both missing fields |

The complete `pnpm check` chain was rerun after fixes and formatting. Early runs
exposed an anonymous-default-export lint warning and a throwing malformed-URL
refinement; both were fixed without disabling checks.

Remaining: full Thai fonts/design in Step 2, actual Supabase configuration later,
and a future ESLint 10 upgrade once all peer declarations support it. pnpm reports
ESLint 9 as deprecated; it is deliberately retained for peer compatibility.
`pnpm-workspace.yaml` contains pnpm-generated release-age exceptions for exact
Playwright/type package versions, not a global supply-chain-check bypass.
