import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  root,
  base: "./",
  publicDir: false,
  test: {
    include: ["*.test.{mjs,ts,tsx}"],
    environment: "node",
  },
  plugins: [
    react(),
    {
      name: "workspace-extension",
      generateBundle() {
        for (const fileName of [
          "manifest.json",
          "background.js",
          "model.js",
          "startup.js",
          "LICENSE-lucide.txt",
        ])
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(new URL(fileName, import.meta.url)),
          });
      },
    },
  ],
  build: {
    outDir: "dist",
    rolldownOptions: {
      input: { newtab: root + "index.html", popup: root + "popup.html" },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
});
