import { resolve } from "path";
import { defineConfig } from "vite";

// https://vitejs.dev/config/
export default defineConfig({
  build: {
    manifest: "manifest.json",
    outDir: "staticAssets",
    rollupOptions: {
      input: {
        "js/config": resolve(__dirname, "assets/js/config.js"),
      },
    },
  },
});
