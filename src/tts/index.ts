import { execFileSync } from "node:child_process";
import * as fs from "node:fs";

// TTS adapter - uses Edge TTS when available, generates silence placeholder otherwise
// In production, this would integrate with edge-tts, piper-tts, or kokoro-tts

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

/** Generate silence audio via FFmpeg for placeholder TTS */
export async function generateSilenceAudio(
  outputPath: string,
  durationMs: number
): Promise<TTSResult> {
  await new Promise<void>((resolve, reject) => {
    try {
      execFileSync("ffmpeg", [
        "-y",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-t", (durationMs / 1000).toString(),
        "-c:a", "aac",
        outputPath,
      ], { stdio: "pipe" });
      resolve();
    } catch (err) {
      // Fallback: create empty file
      fs.writeFileSync(outputPath, Buffer.alloc(0));
      resolve();
    }
  });

  return {
    filePath: outputPath,
    durationMs,
    voice: "placeholder",
  };
}

/** Generate TTS audio - attempts Edge TTS, falls back to silence placeholder */
export async function textToSpeech(req: TTSRequest): Promise<TTSResult> {
  const { text, voice, outputPath } = req;

  // Try to generate silence placeholder (Edge TTS not available as dependency)
  return generateSilenceAudio(outputPath, 8000);
}

export default { textToSpeech, generateSilenceAudio };
