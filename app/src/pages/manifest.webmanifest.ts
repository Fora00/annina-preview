import { webManifest } from "@factory/common/pwa";

const base = import.meta.env.BASE_URL.replace(/\/$/, "");

export const GET = () =>
  new Response(
    JSON.stringify(
      webManifest({
        name: "BauBau Barber — Area Annina",
        shortName: "BauBau",
        description: "Agenda e schede dei clienti di BauBau Barber.",
        startUrl: `${base}/`,
        orientation: "any",
        themeColor: "#f4fcfd",
        backgroundColor: "#f4fcfd",
        icons: [
          { src: `${base}/icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
          { src: `${base}/icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
          { src: `${base}/icons/icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [
          { name: "Nuovo appuntamento", url: `${base}/appuntamenti/nuovo/` },
          { name: "Cerca una scheda", url: `${base}/cani/` },
        ],
      }),
      null,
      2,
    ),
    { headers: { "Content-Type": "application/manifest+json" } },
  );
