import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import { Resvg } from "@resvg/resvg-js";

const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  root,
  lint: { categories: { correctness: "error" } },
  fmt: { ignorePatterns: ["**/*.md"] },
  base: "./",
  publicDir: false,
  test: {
    include: ["*.test.{mjs,ts,tsx}"],
    environment: "node",
  },
  plugins: [
    {
      name: "workspace-extension",
      generateBundle() {
        for (const fileName of [
          "manifest.json",
          "background.js",
          "model.js",
          "startup.js",
          "LICENSE-lucide.txt",
          "icons/logo.svg",
        ])
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(new URL(fileName, import.meta.url)),
          });
        const logo = readFileSync(new URL("icons/logo.svg", import.meta.url));
        for (const size of [16, 32, 48, 128]) {
          this.emitFile({
            type: "asset",
            fileName: `icons/icon-${size}.png`,
            source: new Resvg(logo, {
              fitTo: { mode: "width", value: size },
            })
              .render()
              .asPng(),
          });
        }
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
