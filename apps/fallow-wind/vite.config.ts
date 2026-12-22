import { ownerSiteRun, servesPage } from "@r_masseater/cloudflare-site/run-tasks";
import { staticPageHeaders } from "@r_masseater/workers-otel/security-headers/vite";
import { defineConfig } from "vite-plus";
import { plainHeaders } from "./plain-headers.ts";

const ASSETS_DIR = "fallow-wind/assets";

export default defineConfig({
  run: ownerSiteRun([
    servesPage({ url: "https://masseater.dev/fallow-wind/", marker: "FALLOW WIND" }),
  ]),
  root: "pages",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "esnext",
    assetsDir: ASSETS_DIR,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
    rolldownOptions: {
      input: { "fallow-wind": decodeURIComponent(new URL("pages/fallow-wind/index.html", import.meta.url).pathname) },
    },
  },
  worker: { format: "es" },
  plugins: [
    staticPageHeaders({ assetsDir: ASSETS_DIR, scriptSources: {}, permissions: {}, headTags: [] }),
    plainHeaders(),
  ],
});
