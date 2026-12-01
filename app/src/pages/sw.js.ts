import { serviceWorkerSource } from "@factory/common/pwa";

const base = import.meta.env.BASE_URL.replace(/\/$/, "");

// Static shell only. Everything that carries her data (the mock server, Supabase) is on the bypass list:
// those requests are never answered by the worker and never stored.
export const GET = () =>
  new Response(
    serviceWorkerSource({
      cachePrefix: "annina-app",
      version: "v1",
      scope: `${base}/`,
      precache: [`${base}/`, `${base}/cani/`, `${base}/richieste/`, `${base}/orari/`, `${base}/impostazioni/`],
      bypass: ["/__mock/", "/functions/v1/", "/rest/v1/", "/auth/v1/"],
    }),
    { headers: { "Content-Type": "text/javascript; charset=utf-8", "Service-Worker-Allowed": `${base}/` } },
  );
