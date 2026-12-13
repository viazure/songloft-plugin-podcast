/**
 * Bundle the UI modules (ui/) into static/js/app.js.
 *
 * The plugin builder always treats `static/js/app.js` as the browser entry and
 * deletes every other script in that folder, so the real sources live in `ui/`
 * and are bundled here first (wired through `prebuild`/`predev`).
 */

import { build } from "esbuild";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * plugin.json is the single source of truth for the shipped version and
 * homepage. Inject them as literals so the settings page cannot drift from the
 * manifest; `ui/lib/about.js` falls back to "dev" when it runs outside esbuild
 * (vitest, for example).
 */
const manifest = JSON.parse(readFileSync(resolve(root, "plugin.json"), "utf8"));

await build({
  entryPoints: [resolve(root, "ui/main.js")],
  outfile: resolve(root, "static/js/app.js"),
  bundle: true,
  minify: true,
  platform: "browser",
  format: "iife",
  target: "es2020",
  sourcemap: false,
  logLevel: "info",
  define: {
    __PLUGIN_VERSION__: JSON.stringify(String(manifest.version || "")),
    __PLUGIN_HOMEPAGE__: JSON.stringify(String(manifest.homepage || "")),
  },
  banner: {
    js: "/* Generated from ui/ by scripts/build-ui.mjs — do not edit. */",
  },
});
