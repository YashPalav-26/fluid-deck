import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/** Serve dev responses no-store to avoid Chrome ERR_CACHE_READ_FAILURE blank pages. */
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

/** Dev-server /share rewrite matching the production service worker fallback; keep the query string. */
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

/** Installable PWA with prompt-style service worker updates; tests never load the plugin. */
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
