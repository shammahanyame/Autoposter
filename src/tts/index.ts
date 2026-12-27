import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

export type Voice = "en" | "fr" | "pcm" | "placeholder";

export interface TTSRequest {
  text: string;
  voice: Voice;
  outputPath: string;
}

export interface TTSResult {
  filePath: string;
  durationMs: number;
  voice: Voice;
}

// Voice mapping for edge-tts
const VOICE_MAP: Record<Voice, string> = {
  en: process.env.EDGE_TTS_VOICE_EN ?? "en-US-AriaNeural",
  fr: process.env.EDGE_TTS_VOICE_FR ?? "fr-FR-DeniseNeural",
  pcm: process.env.EDGE_TTS_VOICE_EN ?? "en-US-AriaNeural", // Pidgin: use English voice (no native Pidgin voice available)
  placeholder: "en-US-AriaNeural",
};

// Find the edge-tts executable
function findEdgeTts(): string {
  // Try common locations
  const candidates = ["edge-tts", "py", "python3", "python"];
  for (const cmd of candidates) {
    try {
      if (cmd === "py" || cmd === "python3" || cmd === "python") {
        execFileSync(cmd, ["-m", "edge_tts", "--version"], { stdio: "pipe" });
        return cmd;
      }
      execFileSync(cmd, ["--version"], { stdio: "pipe" });
      return cmd;
    } catch {
      // Continue
    }
  }
  throw new Error("edge-tts not found; install with: pip install edge-tts");
}

function getEdgeTtsArgs(cmd: string, text: string, voice: string, outputPath: string): string[] {
  if (cmd === "py" || cmd === "python3" || cmd === "python") {
    return ["-m", "edge_tts", "-t", text, "--voice", voice, "--write-media", outputPath];
  }
  return ["-t", text, "--voice", voice, "--write-media", outputPath];
}

/** Generate TTS audio using edge-tts */
export async function textToSpeech(req: TTSRequest): Promise<TTSResult> {
  const { text, voice, outputPath } = req;
  const edgeVoice = VOICE_MAP[voice] ?? VOICE_MAP.en;

  // Ensure output directory exists
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const cmd = findEdgeTts();
  const args = getEdgeTtsArgs(cmd, text, edgeVoice, outputPath);

  try {
    execFileSync(cmd, args, { stdio: "pipe" });
  } catch (err) {
    throw new Error(`edge-tts failed: ${(err as Error).message}`);
  }

  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) {
    throw new Error(`TTS output file is empty or missing: ${outputPath}`);
  }

  // Estimate duration from file size (rough) - or use ffprobe if available
  // For now, return a placeholder duration; the assembler should match video to audio
  const durationMs = 0; // Will be determined by ffprobe if needed

  return {
    filePath: outputPath,
    durationMs,
    voice,
  };
}

/** Generate silence audio via FFmpeg for fallback */
export async function generateSilenceAudio(
  outputPath: string,
  durationMs: number
): Promise<TTSResult> {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  execFileSync("ffmpeg", [
    "-y",
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
    "-t", (durationMs / 1000).toString(),
    "-c:a", "aac",
    outputPath,
  ], { stdio: "pipe" });

  return {
    filePath: outputPath,
    durationMs,
    voice: "placeholder",
  };
}

export default { textToSpeech, generateSilenceAudio };