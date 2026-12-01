/**
 * How `pnpm demo --annina` / `pnpm build:site --annina` build and run this project.
 * Format: `DemoManifest` in common/src/demo/manifest.ts.
 *
 * annina/ is a project folder: `site/` (public), `app/` (private) and
 * `backend/` (Supabase + the local mock), which both front ends share.
 */
export default {
  name: "annina",
  builds: [
    { package: "annina", dir: "annina/site", mount: "/", baseEnv: "SITE_BASE" },
    { package: "annina-app", dir: "annina/app", mount: "/app/", baseEnv: "APP_BASE" },
  ],
  // The GitHub preview shown to Manuel: nothing indexed, robots Disallow.
  demoEnv: { PUBLIC_DEMO: "1" },
  // Local demo: the booking form POSTs to the mock backend, the app uses mock data.
  localEnv: { PUBLIC_FORMS_BASE: "/functions/v1", PUBLIC_DATA_MODE: "mock" },
  // Relative to this folder (annina/).
  backend: "backend/mock/backend.mjs",
};
