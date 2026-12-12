/**
 * Plugin identity for the settings footer: version, repository, feedback.
 *
 * The version comes from `plugin.json` at build time (`scripts/build-ui.mjs`
 * injects it), so the page can never advertise a version the shipped manifest
 * does not have. Outside esbuild — vitest, or a raw `ui/` load — the guard
 * falls back to "dev".
 */

/* eslint-disable no-undef */
const INJECTED_VERSION =
  typeof __PLUGIN_VERSION__ !== "undefined" ? String(__PLUGIN_VERSION__) : "";
const INJECTED_HOMEPAGE =
  typeof __PLUGIN_HOMEPAGE__ !== "undefined" ? String(__PLUGIN_HOMEPAGE__) : "";

export const PLUGIN_VERSION = INJECTED_VERSION || "dev";
export const PLUGIN_HOMEPAGE = INJECTED_HOMEPAGE || "https://github.com/viazure/songloft-plugin-podcast";

/** Source repository (same as the manifest homepage, kept separately for clarity). */
export const REPO_URL = PLUGIN_HOMEPAGE;

/**
 * Where「反馈」goes: the plain issue list.
 *
 * Deliberately *not* a prefilled `/issues/new?…` link. GitHub only shows the
 * issue-template chooser on the bare new-issue URL; any prefilled query string
 * skips it and drops the reporter straight into one template, which is how a
 * feature request ended up starting from a bug form.
 */
export const FEEDBACK_URL = `${REPO_URL}/issues`;

/** Human label for the footer, e.g. "v0.7.0". */
export function versionLabel(version = PLUGIN_VERSION) {
  const v = String(version || "").trim();
  if (!v) return "v?";
  return v.startsWith("v") ? v : `v${v}`;
}
