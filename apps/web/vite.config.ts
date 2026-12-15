import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/**
 * Chrome can fail to read a cached module body (`ERR_CACHE_READ_FAILURE`) and
 * blank the page. Serve every dev response as `no-store` and drop the
 * conditional request headers, so the browser always gets a fresh body and
 * never revalidates with a 304.
 */
const noCacheDevModules = (): Plugin => ({
  name: "fluid-deck:no-cache-dev-modules",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      delete req.headers["if-none-match"];
      delete req.headers["if-modified-since"];
      const setHeader = res.setHeader.bind(res);
      res.setHeader = (name: string, value: number | string | readonly string[]) =>
        String(name).toLowerCase() === "cache-control"
          ? setHeader("Cache-Control", "no-store")
          : setHeader(name, value);
      next();
    });
  },
});

/**
 * `/share` is the Web Share Target action declared in the manifest. Production
 * serves `index.html` through the service worker navigateFallback; the dev
 * server needs the same rewrite so Android/PWA share-target URLs work in
 * `pnpm dev:web`. The query string is kept so the app can read title/text/url.
 */
const shareTargetSpaFallback = (): Plugin => ({
  name: "fluid-deck:share-target-spa-fallback",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      if (typeof req.url !== "string") return next();
      const parsed = new URL(req.url, "http://localhost");
      if (parsed.pathname === "/share" || parsed.pathname.endsWith("/share")) {
        req.url = `/index.html${parsed.search}`;
      }
      next();
    });
  },
});

/**
 * Stage 1 — installable PWA.
 *
 * `registerType: "prompt"` means a new service worker waits instead of
 * reloading the tab under the user; the app shows a toast with a Reload action.
 * The manifest carries the Web Share Target so Android's share sheet can post a
 * link straight into the Capture Inbox.
 *
 * Tests never see the plugin: Vitest does not load this config, and the
 * Playwright suite runs against the dev server, where `devOptions.enabled` is
 * false — no service worker is registered, so there is no stale cache to fight.
 */
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    noCacheDevModules(),
    shareTargetSpaFallback(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["favicon.svg", "icons/*.png"],
      manifest: {
        name: "Fluid Deck",
        short_name: "Fluid Deck",
        description: "Local-first visual bookmark library and capture deck",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#121516",
        theme_color: "#121516",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          {
            src: "/icons/icon-512-maskable.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        share_target: {
          action: "/share",
          method: "GET",
          params: { title: "title", text: "text", url: "url" },
        },
      },
      workbox: {
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
      },
    }),
  ],
  server: { host: "127.0.0.1", port: 5199, strictPort: true },
});
