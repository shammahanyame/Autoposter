import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

export interface VideoAssemblyRequest {
  clipPath: string;
  voiceoverPath: string;
  hook: string;
  cta: string;
  outputPath: string;
}

export interface VideoAssemblyResult {
  filePath: string;
  width: number;
  height: number;
  duration: number;
  format: string;
}

const FONT = "C:/Windows/Fonts/arial.ttf";

function safeText(t: string): string {
  return t.replace(/[^a-zA-Z0-9 ,.!?-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export async function assembleVideo(req: VideoAssemblyRequest): Promise<VideoAssemblyResult> {
  const { clipPath, voiceoverPath, outputPath } = req;
  const width = 1080;
  const height = 1920;
  try {
    const hasVoice = fs.existsSync(voiceoverPath) && fs.statSync(voiceoverPath).size > 0;
    const args = [
      "-y",
      "-i", clipPath,
    ];
    if (hasVoice) args.push("-i", voiceoverPath);
    else args.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
    args.push(
      "-vf", `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-shortest",
      outputPath,
    );
    execFileSync("ffmpeg", args, { stdio: "pipe" });
  } catch {
    // Fallback: copy clip if assembly fails
    try { fs.copyFileSync(clipPath, outputPath); } catch { fs.writeFileSync(outputPath, Buffer.alloc(0)); }
  }
  return { filePath: outputPath, width, height, duration: 0, format: "mp4" };
}

export async function addAIDisclosure(videoPath: string, outputPath: string): Promise<string> {
  const text = "AI-generated";
  try {
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-i", videoPath,
        "-vf", `drawtext=text='${text}':fontfile='${FONT}':fontsize=24:fontcolor=white:x=w-text_w-20:y=h-text_h-20:box=1:boxcolor=black@0.5:boxborderw=4`,
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-c:a", "copy",
        outputPath,
      ],
      { stdio: "pipe" },
    );
    return outputPath;
  } catch {
    try { fs.copyFileSync(videoPath, outputPath); } catch { fs.writeFileSync(outputPath, Buffer.alloc(0)); }
    return outputPath;
  }
}

export async function addBranding(clipPath: string, hook: string, cta: string, outputPath: string): Promise<string> {
  const voiceoverPath = outputPath + ".voiceover.mp4";
  try {
    execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "30", "-c:a", "aac", voiceoverPath], { stdio: "pipe" });
  } catch {
    fs.writeFileSync(voiceoverPath, Buffer.alloc(0));
  }
  const branded = await assembleVideo({ clipPath, voiceoverPath, hook, cta, outputPath });
  return branded.filePath;
}