import { describe, expect, it } from "vitest";
import {
  FEEDBACK_URL,
  PLUGIN_HOMEPAGE,
  PLUGIN_VERSION,
  REPO_URL,
  versionLabel,
} from "../ui/lib/about.js";

describe("versionLabel", () => {
  it("renders a v-prefixed tag", () => {
    expect(versionLabel("0.7.0")).toBe("v0.7.0");
    expect(versionLabel("v0.7.0")).toBe("v0.7.0");
  });

  it("never renders an empty or doubled label", () => {
    expect(versionLabel("")).toBe("v?");
    expect(versionLabel(null)).toBe("v?");
    expect(versionLabel("  ")).toBe("v?");
  });
});

describe("build-time injection", () => {
  it("falls back to dev when esbuild did not inject a version", () => {
    // Tests import ui/ directly, so the __PLUGIN_VERSION__ guard takes the
    // fallback path. A real build replaces it with plugin.json's version.
    expect(PLUGIN_VERSION).toBe("dev");
    expect(PLUGIN_HOMEPAGE).toContain("github.com/viazure/songloft-plugin-podcast");
  });
});

describe("links", () => {
  it("points the repo link at the manifest homepage", () => {
    expect(REPO_URL).toBe(PLUGIN_HOMEPAGE);
  });

  it("sends feedback to the plain issue list, not a prefilled form", () => {
    // A prefilled /issues/new?… skips GitHub's template chooser and drops the
    // reporter into one preset form (this is how a feature request used to start
    // from a bug template). The bare list keeps the chooser available.
    expect(FEEDBACK_URL).toBe(`${REPO_URL}/issues`);
    expect(FEEDBACK_URL).not.toContain("/issues/new");
    expect(FEEDBACK_URL).not.toContain("?");
  });
});
