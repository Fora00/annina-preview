# annina — read this first

A standalone repo: one friend's project (public site, private app, backend),
built from the **website factory**. Everything needed to install, check and build
is inside this folder. Git repo `Fora00/annina-preview` (public): every push to `main`
builds site + app with GitHub Actions (`.github/workflows/pages.yml`) and publishes
https://fora00.github.io/annina-preview/ — the app's
data is tied to this address: changing it means copy + restore on her iPad.

| Folder | What |
|---|---|
| `site/` | Public Astro site (package `annina`). |
| `app/` | Annina's app (package `annina-app`): offline PWA on her iPad, data in IndexedDB; Supabase only signs a device in, once (2026-12-30). |
| `backend/` | Mostly RETIRED 2026-12-30: only Auth + the `staff` table are in use (the app's sign-in). The rest serves its own tests and `pnpm demo`, which serves files through it. |
| `e2e/` | Browser tests (real Chrome) on a mock build: `pnpm test:e2e`. `pnpm demo` serves the same build to look at. |
| `vendor/` | **Copied from the factory by `pnpm sync annina` — never edit here.** `@factory/common`, `@factory/design-system`, `tsconfig.base.json`, the factory's CONVENTIONS and DECISIONS. |
| `plan/` | This project's memory between sessions: ROADMAP, RESUME, BRIEF, DECISIONS. State, not docs. **Git-ignored** (notes about the client stay local). |

## At the start of every session

1. Read `plan/ROADMAP.md` (header = current phase and next action), then `plan/RESUME.md` and `plan/BRIEF.md`.
2. Read `vendor/plan/CONVENTIONS.md` before writing code — the factory's rules apply here too.
3. Run `pnpm vendor:check`: if `vendor/` was edited by hand, stop and say so.

## Commands

`pnpm install` · `pnpm dev` / `pnpm dev:app` · `pnpm check` · `pnpm test` · `pnpm build` ·
`pnpm --filter annina-backend check:functions` (Deno) · `pnpm sb …` (Supabase CLI as Annina's account — never plain `supabase`) · `pnpm golive` (conditions for going live) · `pnpm vendor:check` · `pnpm a11y` (after a build). pnpm only, never npm/yarn.

## Shared code

A change to `vendor/` is a change to the factory: make it in the factory repo
(`common/` or `design-system/`), then run `pnpm sync annina` there and `pnpm install`
here if a package.json changed. An edit made directly in `vendor/` is reported as
drift and blocks the next sync.

## At the end of every session

1. Prepend a session block to `plan/RESUME.md` (same template, newest first, max **5** blocks; older ones collapse into `## Archive`).
2. Update the three-line header of `plan/ROADMAP.md`.
3. A choice a future session might reverse → append to `plan/DECISIONS.md`.

## Never

- Edit `vendor/` (see above) or anything under an `ispiration/` folder.
- Commit secrets: `.env*` are git-ignored, only `.env.example` is committed. The service-role key never goes in a `PUBLIC_` variable.
- Add client JS beyond the exceptions listed in `vendor/plan/CONVENTIONS.md` without a decision.
