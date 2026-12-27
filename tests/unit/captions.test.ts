import { describe, it, expect } from "vitest";
import { computeSceneOffsets, buildCaptionFilters } from "../../src/assembler/index.js";

describe("timed captions", () => {
  it("computes per-scene time offsets", () => {
    const scenes = [
      { voiceover: "a", duration_s: 4 },
      { voiceover: "b", duration_s: 5 },
      { voiceover: "c", on_screen_text: "see", duration_s: 3 },
    ];
    const offs = computeSceneOffsets(scenes);
    expect(offs).toEqual([
      { start: 0, end: 4, text: "a" },
      { start: 4, end: 9, text: "b" },
      { start: 9, end: 12, text: "see" },
    ]);
  });

  it("builds timed caption filters with enable between", () => {
    const scenes = [
      { voiceover: "hello world", duration_s: 4 },
      { voiceover: "second scene", duration_s: 4 },
    ];
    const filters = buildCaptionFilters(scenes);
    expect(filters).toHaveLength(2);
    expect(filters[0]).toContain("enable='between(t,0,4)'");
    expect(filters[1]).toContain("enable='between(t,4,8)'");
    expect(filters[0]).toContain("hello world");
  });
});
