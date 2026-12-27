import { describe, it, expect } from "vitest";
import { falProvider } from "../../src/providers/fal.js";
import { getEnabledProviders } from "../../src/providers/router.js";

describe("fal-ltx provider", () => {
  it("is disabled by default (no FAL_API_KEY)", () => {
    delete process.env.FAL_API_KEY;
    expect(falProvider.enabled).toBe(false);
  });
  it("is labeled paid", () => {
    expect(falProvider.label).toBe("fal.ai LTX-Video (paid)");
  });
  it("is not in the enabled provider list without the key", () => {
    delete process.env.FAL_API_KEY;
    const ids = getEnabledProviders().map((p) => p.id);
    expect(ids).not.toContain("fal-ltx");
  });
});
