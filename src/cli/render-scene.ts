import dotenv from "dotenv";
dotenv.config();
import { planContent } from "../pipeline/content-planner.js";
import { generateWithFailover } from "../providers/router.js";
import { validateVideo } from "../quality/index.js";
import type { SceneRequest } from "../providers/types.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("render-scene");

async function main() {
  const plan = await planContent();
  const sceneReq: SceneRequest = {
    pillar: plan.pillar,
    language: plan.language,
    hook: plan.hook,
    visualPrompt: plan.hook,
    durationS: 15,
    cta: plan.cta,
    aspect: ["1080", "1920"],
  };
  const gen = await generateWithFailover(sceneReq);
  if (!gen.result) {
    throw new Error("render-scene: no scene result");
  }
  // Quality gate: reject empty/silent/wrong-sized output
  const q = validateVideo(gen.result.filePath);
  console.log(JSON.stringify({ filePath: q.filePath, width: q.width, height: q.height, duration: q.duration }));
}

main().catch((e) => {
  log.error(e);
  process.exit(1);
});
