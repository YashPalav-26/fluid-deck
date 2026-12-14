import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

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

export default defineConfig({
  plugins: [react(), tailwindcss(), noCacheDevModules()],
  server: { host: "127.0.0.1", port: 5199, strictPort: true },
});
