import dotenv from "dotenv";
dotenv.config();
import { planContent } from "../pipeline/content-planner.js";
import { generateFallbackScript } from "../pipeline/script-generator.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("generate-script");

async function main() {
  const plan = await planContent();
  const script = await generateFallbackScript({
    pillar: plan.pillar,
    language: plan.language as "en" | "fr" | "pcm",
    hook: plan.hook,
    cta: plan.cta,
    title: plan.title,
  });
  console.log(JSON.stringify(script, null, 2));
}

main().catch((e) => {
  log.error(e);
  process.exit(1);
});
