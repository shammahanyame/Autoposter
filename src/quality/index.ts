import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";

export interface VideoQuality {
  filePath: string;
  width: number;
  height: number;
  duration: number;
  hasVideoStream: boolean;
  hasAudioStream: boolean;
}

export interface VideoQualityOptions {
  expectedWidth?: number;
  expectedHeight?: number;
  requireAudio?: boolean;
  minDuration?: number;
}

function runFfprobe(filePath: string): string {
  return execFileSync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath],
    { stdio: "pipe" },
  ).toString();
}

function parseProbe(raw: string): { format: any; streams: any[] } {
  const json = JSON.parse(raw) as { format?: any; streams?: any[] };
  return { format: json.format ?? {}, streams: json.streams ?? [] };
}

function probeFile(filePath: string): VideoQuality {
  const raw = runFfprobe(filePath);
  const { format, streams } = parseProbe(raw);

  const videoStream = streams.find((s: any) => s.codec_type === "video");
  const audioStream = streams.find((s: any) => s.codec_type === "audio");

  const durationRaw = format?.duration;
  const duration = typeof durationRaw === "string" ? parseFloat(durationRaw) : (durationRaw ?? 0);

  return {
    filePath,
    width: videoStream?.width ?? 0,
    height: videoStream?.height ?? 0,
    duration: Number.isFinite(duration) ? duration : 0,
    hasVideoStream: !!videoStream,
    hasAudioStream: !!audioStream,
  };
}

/**
 * Probe a video file. Throws if ffprobe fails.
 */
export function probeVideo(filePath: string): VideoQuality {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Quality check failed: video file not found: ${filePath}`);
  }
  if (fs.statSync(filePath).size === 0) {
    throw new Error(`Quality check failed: video file is empty: ${filePath}`);
  }
  try {
    return probeFile(filePath);
  } catch (e) {
    throw new Error(`Quality check failed: cannot probe ${filePath}: ${(e as Error).message}`);
  }
}

/**
 * Validate a video. Fails loudly on any problem:
 * - file must exist and be non-empty
 * - must have a video stream
 * - duration must be greater than 0
 * - dimensions are checked only when expectedWidth/expectedHeight are given
 * - if requireAudio, an audio stream must exist
 * - if the file has an audio stream, the audio must not be silent
 */
export function validateVideo(filePath: string, opts: VideoQualityOptions = {}): VideoQuality {
  const expectedWidth = opts.expectedWidth;
  const expectedHeight = opts.expectedHeight;
  const requireAudio = opts.requireAudio ?? false;
  const minDuration = opts.minDuration ?? 0;

  if (!fs.existsSync(filePath)) {
    throw new Error(`Quality check failed: video file not found: ${filePath}`);
  }
  if (fs.statSync(filePath).size === 0) {
    throw new Error(`Quality check failed: video file is empty: ${filePath}`);
  }

  const q = probeVideo(filePath);

  if (!q.hasVideoStream) {
    throw new Error(`Quality check failed: no video stream in ${filePath}`);
  }
  if (expectedWidth !== undefined && expectedHeight !== undefined && (q.width !== expectedWidth || q.height !== expectedHeight)) {
    throw new Error(
      `Quality check failed: expected ${expectedWidth}x${expectedHeight} in ${filePath}, got ${q.width}x${q.height}`,
    );
  }
  if (!(q.duration > 0)) {
    throw new Error(`Quality check failed: duration must be greater than 0 in ${filePath}`);
  }
  if (q.duration < minDuration) {
    throw new Error(`Quality check failed: duration ${q.duration} is shorter than ${minDuration} in ${filePath}`);
  }
  if (requireAudio && !q.hasAudioStream) {
    throw new Error(`Quality check failed: no audio stream in ${filePath}`);
  }
  if (requireAudio && q.hasAudioStream && audioIsSilent(filePath)) {
    throw new Error(`Quality check failed: audio is silent in ${filePath}`);
  }

  return q;
}

// Below this mean volume (dB) the audio counts as silence.
const SILENT_AUDIO_THRESHOLD_DB = -50;

/**
 * Read the mean volume (dB) that ffmpeg's volumedetect filter prints
 * to stderr, e.g. "mean_volume: -21.1 dB".
 */
function parseMeanVolumeDb(stderrText: string): number {
  const marker = "mean_volume:";
  const i = stderrText.indexOf(marker);
  if (i === -1) return NaN;
  const rest = stderrText.slice(i + marker.length).trim();
  const numStr = rest.split(" ")[0];
  return parseFloat(numStr);
}

/**
 * Check the audio of a video that has an audio stream.
 * Throws if the audio cannot be analyzed.
 */
function audioIsSilent(filePath: string): boolean {
  let res: ReturnType<typeof spawnSync>;
  try {
    res = spawnSync(
      "ffmpeg",
      ["-hide_banner", "-i", filePath, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf8" },
    );
  } catch (e) {
    throw new Error(`Quality check failed: cannot analyze audio in ${filePath}: ${(e as Error).message}`);
  }
  if (res.error || res.status !== 0) {
    throw new Error(
      `Quality check failed: cannot analyze audio in ${filePath}: ${res.error?.message ?? `ffmpeg exited with status ${res.status}`}`,
    );
  }
  const stderrText = typeof res.stderr === "string" ? res.stderr : String(res.stderr ?? "");
  const volumeDb = parseMeanVolumeDb(stderrText);
  if (!Number.isFinite(volumeDb)) {
    throw new Error(`Quality check failed: cannot read audio volume stats for ${filePath}`);
  }
  return volumeDb < SILENT_AUDIO_THRESHOLD_DB;
}
