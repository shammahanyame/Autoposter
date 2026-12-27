import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

export interface VideoAssemblyRequest {
  clipPath: string;
  clipPaths?: string[];
  voiceoverPath: string;
  hook: string;
  cta: string;
  outputPath: string;
  scenes?: Array<{ voiceover: string; on_screen_text?: string; duration_s: number }>;
}

export interface VideoAssemblyResult {
  filePath: string;
  width: number;
  height: number;
  duration: number;
  format: string;
}

const FONT = "C\\:/Windows/Fonts/arial.ttf";

export function safeText(t: string): string {
  // Preserve letters (including accents), numbers, spaces, and basic punctuation
  return t.replace(/[^\p{L}\p{N} ,.!?'\u00C0-\u024F]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export interface SceneOffset {
  start: number;
  end: number;
  text: string;
}

export function computeSceneOffsets(
  scenes: Array<{ voiceover: string; on_screen_text?: string; duration_s: number }>,
): SceneOffset[] {
  let t = 0;
  return scenes.map((s) => {
    const dur = s.duration_s && s.duration_s > 0 ? s.duration_s : 4;
    const start = t;
    const end = t + dur;
    t = end;
    // Captions follow the spoken voiceover text.
    return { start, end, text: s.voiceover || s.on_screen_text || "" };
  });
}

export function buildCaptionFilters(
  scenes: Array<{ voiceover: string; on_screen_text?: string; duration_s: number }>,
): string[] {
  const offsets = computeSceneOffsets(scenes);
  return offsets.map((o) => {
    const text = safeText(o.text).replace(/'/g, "\'");
    return `drawtext=text='${text}':fontfile='${FONT}':fontsize=40:fontcolor=white:x=(w-text_w)/2:y=h*0.7:box=1:boxcolor=black@0.6:boxborderw=4:enable='between(t,${o.start},${o.end})'`;
  });
}

// Get audio duration using ffprobe
function getAudioDuration(audioPath: string): number {
  try {
    const output = execFileSync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      audioPath,
    ], { stdio: "pipe" }).toString().trim();
    return parseFloat(output) || 0;
  } catch {
    return 0;
  }
}

// Get video duration using ffprobe
function getVideoDuration(videoPath: string): number {
  try {
    const output = execFileSync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      videoPath,
    ], { stdio: "pipe" }).toString().trim();
    return parseFloat(output) || 0;
  } catch {
    return 0;
  }
}

export async function assembleVideo(req: VideoAssemblyRequest): Promise<VideoAssemblyResult> {
  const { voiceoverPath, hook, cta, outputPath, scenes } = req;
  const width = 1080;
  const height = 1920;
  const hookText = safeText(hook).replace(/'/g, "\'");
  const ctaText = safeText(cta).replace(/'/g, "\'");

  // Resolve base clip path: concatenate per-scene clips when provided
  const clipPaths = req.clipPaths && req.clipPaths.length > 0 ? req.clipPaths : (req.clipPath ? [req.clipPath] : []);
  let baseClipPath = clipPaths.length > 0 ? clipPaths[0] : req.clipPath;
  if (clipPaths.length > 1) {
    const listPath = outputPath.replace(/\.mp4$/, "_concat.txt");
    const combinedPath = outputPath.replace(/\.mp4$/, "_combined.mp4");
    const listContent = clipPaths.map((p) => `file '${path.resolve(p).replace(/'/g, "'\''")}'`).join("\n");
    fs.writeFileSync(listPath, listContent);
    execFileSync("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", combinedPath], { stdio: "pipe" });
    baseClipPath = combinedPath;
  }

  // Get audio duration to match video
  const audioDur = voiceoverPath && fs.existsSync(voiceoverPath) && fs.statSync(voiceoverPath).size > 0
    ? getAudioDuration(voiceoverPath)
    : 0;

  const totalDur = Math.max(15, Math.min(60, audioDur > 0 ? audioDur + 2 : 15));

  try {
    const args: string[] = ["-y"];

    // Input clip (loop if needed to match audio duration)
    if (audioDur > 0) {
      args.push("-stream_loop", "-1", "-i", baseClipPath);
    } else {
      args.push("-i", baseClipPath);
    }

    // Input audio
    if (audioDur > 0) {
      args.push("-i", voiceoverPath);
    } else {
      args.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
    }

    // Map video from the clip and audio from the voiceover/silence input
    args.push("-map", "0:v", "-map", "1:a");

    // Build filter: scale video, add hook text at top, timed scene captions, cta at bottom
    const captionFilters = scenes && scenes.length > 0 ? buildCaptionFilters(scenes) : [];
    const filters = [
      `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      `drawtext=text='${hookText}':fontfile='${FONT}':fontsize=48:fontcolor=white:x=(w-text_w)/2:y=120:box=1:boxcolor=black@0.5:boxborderw=4`,
      ...captionFilters,
      `drawtext=text='${ctaText}':fontfile='${FONT}':fontsize=36:fontcolor=white:x=(w-text_w)/2:y=h-120:box=1:boxcolor=black@0.5:boxborderw=4`,
    ];

    args.push(
      "-vf", filters.join(","),
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-t", totalDur.toString(),
      outputPath,
    );

    execFileSync("ffmpeg", args, { stdio: "pipe" });
  } catch (err) {
    throw new Error(`Video assembly failed: ${(err as Error).message}`);
  }

  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) {
    throw new Error(`Assembled video is empty or missing: ${outputPath}`);
  }

  const duration = getVideoDuration(outputPath);
  return { filePath: outputPath, width, height, duration, format: "mp4" };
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
  } catch (err) {
    throw new Error(`AI disclosure overlay failed: ${(err as Error).message}`);
  }
}

export async function addBranding(clipPath: string, hook: string, cta: string, outputPath: string): Promise<string> {
  // Pass the hook and cta text through to assembly
  const result = await assembleVideo({
    clipPath,
    voiceoverPath: "", // No voiceover at branding stage; assembled separately
    hook,
    cta,
    outputPath,
  });
  return result.filePath;
}
