import { describe, it, expect, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { validateVideo, probeVideo } from "../../src/quality/index.js";

let dir: string;
let silentAudioPath: string;
let toneAudioPath: string;
let noAudioPath: string;
let emptyPath: string;

function ffmpeg(args: string[]): void {
  execFileSync("ffmpeg", args, { stdio: "pipe" });
}

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kebay-quality-"));
  silentAudioPath = path.join(dir, "silent.mp4");
  ffmpeg(["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=2:r=10", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", silentAudioPath]);
  toneAudioPath = path.join(dir, "tone.mp4");
  ffmpeg(["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=2:r=10", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", toneAudioPath]);
  noAudioPath = path.join(dir, "noaudio.mp4");
  ffmpeg(["-y", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=2:r=10", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", noAudioPath]);
  emptyPath = path.join(dir, "empty.mp4");
  writeFileSync(emptyPath, "");
});

describe("quality gate", () => {
  it("rejects an empty file", () => {
    expect(() => validateVideo(emptyPath)).toThrow(/empty/);
  });
  it("rejects silent audio when audio is required", () => {
    expect(() => validateVideo(silentAudioPath, { requireAudio: true })).toThrow(/audio is silent/);
  });
  it("accepts a silent-audio clip when audio is not required", () => {
    expect(() => validateVideo(silentAudioPath)).not.toThrow();
  });
  it("accepts video with non-silent audio", () => {
    expect(() => validateVideo(toneAudioPath)).not.toThrow();
  });
  it("accepts video without audio when audio is not required", () => {
    expect(() => validateVideo(noAudioPath)).not.toThrow();
  });
  it("rejects video without audio when requireAudio is set", () => {
    expect(() => validateVideo(noAudioPath, { requireAudio: true })).toThrow(/no audio stream/);
  });
  it("rejects wrong dimensions when expected size is set", () => {
    expect(() => validateVideo(toneAudioPath, { expectedWidth: 1080, expectedHeight: 1920 })).toThrow(/expected 1080x1920/);
  });
  it("probeVideo reports audio stream", () => {
    const q = probeVideo(toneAudioPath);
    expect(q.hasAudioStream).toBe(true);
  });
});
