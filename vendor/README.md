# vendor/ — copied from the website factory. Do not edit.

Everything here is written by `pnpm sync <project>` in the factory repo and is
checked by `pnpm vendor:check` (sha256 of every file in `.factory-sync.json`).

- `common/`, `design-system/`: the shared packages (`@factory/*`), linked by
  `workspace:*` exactly as in the factory.
- `tsconfig.base.json`: what every package's tsconfig extends.
- `scripts/`: the drift checker, the a11y gate (`node vendor/scripts/a11y.mjs --package <site>`),
  the responsive gate (`node vendor/scripts/responsive.mjs --package <site> [--shots <dir>]`) and
  the page-weight budget (`node vendor/scripts/budget.mjs --dist site/dist [--base /repo/]`) and
  the Supabase CLI as the project's own client account (`node vendor/scripts/supabase.mjs --project <name> …`)
  and the go-live conditions for the stage in package.json (`node vendor/scripts/golive.mjs [--offline]`)
  and the public-repo check (`node vendor/scripts/repo-check.mjs`: nothing private in the repo).
- `plan/CONVENTIONS.md`, `plan/DECISIONS.md`: the factory's rules, for reference. LOCAL ONLY:
  they name the other clients, so `/vendor/plan/` is git-ignored (`pnpm repo:check`).
  This project's own plan is in `../plan/`.

A fix belongs in the factory; sync it out from there. An edit made here is reported
as drift and the next sync refuses to run until it is resolved.
