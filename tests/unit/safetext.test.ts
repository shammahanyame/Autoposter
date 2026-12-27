import { describe, it, expect } from "vitest";
import { safeText } from "../../src/assembler/index.js";

describe("safeText", () => {
  it("preserves ordinary letters", () => {
    expect(safeText("Hello World")).toBe("Hello World");
  });
  it("preserves accented letters", () => {
    expect(safeText("café thé")).toBe("café thé");
  });
  it("preserves Pidgin-style text", () => {
    expect(safeText("Wan na sell waste?")).toBe("Wan na sell waste?");
  });
  it("does not throw on input", () => {
    expect(() => safeText("Kebay lets recycle")).not.toThrow();
  });
});
