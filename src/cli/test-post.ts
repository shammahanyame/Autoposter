import dotenv from "dotenv";
dotenv.config();
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { publishReel } from "../facebook/client.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("test-post");

async function main() {
  const outDir = "data/test";
  fs.mkdirSync(outDir, { recursive: true });
  const videoPath = path.join(outDir, "sample.mp4");
  if (!fs.existsSync(videoPath)) {
    execFileSync("ffmpeg", [
      "-y", "-f", "lavfi", "-i", "color=c=green:s=1080x1920:d=5",
      "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
      "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", videoPath,
    ]);
  }
  const dryRun = process.env.DRY_RUN !== "false";
  const res = await publishReel({
    filePath: videoPath,
    description: "Kebay test Reel (dry run)",
    isAiGenerated: false,
    dryRun,
  });
  console.log(JSON.stringify(res, null, 2));
}

main().catch((e) => {
  log.error(e);
  process.exit(1);
});
