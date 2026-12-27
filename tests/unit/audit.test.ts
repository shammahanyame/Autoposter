import { describe, it, expect } from "vitest";
import { execSync } from "node:child_process";

describe("npm audit", () => {
  it("reports zero vulnerabilities", () => {
    const out = execSync("npm audit --json", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000 });
    const json = JSON.parse(out);
    const total = json?.metadata?.vulnerabilities?.total ?? 0;
    expect(total).toBe(0);
  }, 60000);
});
