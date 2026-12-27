import { generateScript } from "../llm/index.js";
import { LLMRequest } from "../llm/types.js";
import { loadKebayFacts, KebayFacts, loadBannedConfig, BannedConfig } from "../config/loader.js";
import { z } from "zod";
import { sha256 } from "../lib/util.js";
import { scanContentForSecurity } from "../hardening/index.js";

const ScriptSchema = z.object({
  title: z.string(),
  language: z.enum(["en", "fr", "pcm"]),
  pillar: z.string(),
  hook: z.string(),
  scenes: z.array(
    z.object({
      n: z.number(),
      voiceover: z.string(),
      on_screen_text: z.string().optional(),
      visual_prompt: z.string(),
      duration_s: z.number(),
    })
  ),
  cta: z.string(),
  caption: z.string(),
  hashtags: z.array(z.string()),
  facts_used: z.array(z.string()),
  hash: z.string().optional(),
});

export type ScriptData = z.infer<typeof ScriptSchema>;

let kebayFactsCache: KebayFacts | null = null;
let bannedConfigCache: BannedConfig | null = null;

export async function ensureKebayFacts(): Promise<KebayFacts> {
  if (!kebayFactsCache) kebayFactsCache = await loadKebayFacts();
  return kebayFactsCache;
}

export function usableFactIds(facts: KebayFacts): string[] {
  return facts.facts.filter((f) => f.status !== "unconfirmed").map((f) => f.id);
}

export function ensureBannedConfigSync(): BannedConfig {
  if (!bannedConfigCache) bannedConfigCache = loadBannedConfig();
  return bannedConfigCache;
}

export function createLLMRequest(systemPrompt: string, userPrompt: string): LLMRequest {
  return {
    messages: [
      { role: "system" as const, content: systemPrompt },
      { role: "user" as const, content: userPrompt },
    ],
    temperature: 0.7,
    maxTokens: 1500,
    jsonMode: true,
  };
}

export async function generateScriptFromPrompt(prompt: string, opts: { systemPrompt?: string } = {}): Promise<ScriptData> {
  const sysPrompt = opts.systemPrompt ?? "You are a Kebay content scriptwriter. Output valid JSON only matching the provided schema.";
  const req = createLLMRequest(sysPrompt, prompt);
  const resp = await generateScript(req);
  // Strip any non-JSON wrapper text
  const clean = resp.text.trim().replace(/^```json\s*/, "").replace(/\s*```$/, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch {
    // If LLM wrapped in other text, try extracting JSON object
    const m = clean.match(/[\s\S]*?\{[\s\S]*\}/);
    parsed = m ? JSON.parse(m[0]) : null;
  }
  if (!parsed || typeof parsed !== "object") throw new Error(`LLM did not return valid JSON: ${resp.text.substring(0, 200)}`);
  const validated = ScriptSchema.parse(parsed) as z.infer<typeof ScriptSchema> & { hash?: string };
  // Load facts gate
  const facts = await ensureKebayFacts();
  const factIds = new Set(usableFactIds(facts));
  validated.facts_used = (validated.facts_used as string[]).filter((f) => factIds.has(f));
  if (validated.facts_used.length === 0) {
    throw new Error("Script rejected: no valid facts_used from kebay_facts.yaml");
  }
  // Ensure scenes have reasonable durations and on-screen text
  for (const s of validated.scenes) {
    if (s.duration_s < 2 || s.duration_s > 10) s.duration_s = Math.max(2, Math.min(10, s.duration_s));
    if (!s.on_screen_text) s.on_screen_text = "";
    // visual prompt must not contain real people's likeness or brand logos
    if (s.visual_prompt.toLowerCase().includes("real person") || s.visual_prompt.toLowerCase().includes("logo")) {
      s.visual_prompt = s.visual_prompt.replace(/real person|logo/gi, "cameroonian neighborhood");
    }
  }
  // Ensure total script duration is at least 15 seconds
  let totalDur = validated.scenes.reduce((s, sc) => s + (sc.duration_s || 4), 0);
  if (totalDur < 15 && validated.scenes.length > 0) {
    const factor = 15 / totalDur;
    for (const s of validated.scenes) {
      s.duration_s = Math.max(2, Math.min(10, Math.round(s.duration_s * factor)));
    }
    totalDur = validated.scenes.reduce((s, sc) => s + (sc.duration_s || 4), 0);
    // Top up remaining seconds on the last scene if rounding fell short
    if (totalDur < 15) {
      const last = validated.scenes[validated.scenes.length - 1];
      last.duration_s = Math.min(10, last.duration_s + (15 - totalDur));
    }
  }
  // Security scan: banned phrases/topics
  const scan = scanContentForSecurity(JSON.stringify(validated), "");
  if (!scan.safe) {
    throw new Error(`Script rejected by security scan: ${scan.issues.join("; ")}`);
  }
  // Ensure title starts with hook or pillar hint
  if (!validated.title.toLowerCase().includes(validated.hook.toLowerCase())) {
    validated.title = `${validated.hook} — ${validated.title}`;
  }
  // Hash for duplicate detection
  validated.hash = sha256(JSON.stringify(validated));
  return validated;
}

export async function generateFallbackScript(plan: {
  pillar: string;
  language: "en" | "fr" | "pcm";
  hook: string;
  cta: string;
  title: string;
}): Promise<ScriptData> {
  const facts = await ensureKebayFacts();
  const factIds = usableFactIds(facts);
  const usedFacts = factIds.slice(0, 1);
  const lang = plan.language;
  const ctaText =
    plan.cta === "download"
      ? "Follow our Page"  // 'download' CTA disabled until working public link confirmed
      : plan.cta === "sign_up"
        ? "Sign up as a collector"
        : plan.cta === "share"
          ? "Share with a neighbor"
          : "Follow our Page";
  const scenes = [
    {
      n: 1,
      voiceover: plan.hook,
      on_screen_text: plan.hook,
      visual_prompt: `realistic vertical 9:16 Cameroonian neighborhood, ${plan.pillar.replace(/_/g, " ")}, warm daylight, respectful depiction`,
      duration_s: 5,
    },
    {
      n: 2,
      voiceover: `Kebay helps households, collectors and recyclers work together to keep Cameroon clean.`,
      on_screen_text: "Kebay: three sides, one mission",
      visual_prompt: `realistic vertical 9:16 Cameroonian market and recycling bins, community action`,
      duration_s: 5,
    },
    {
      n: 3,
      voiceover: ctaText,
      on_screen_text: ctaText,
      visual_prompt: `realistic vertical 9:16 Kebay branding, green theme, call to action`,
      duration_s: 5,
    },
  ];
  const data: ScriptData = {
    title: plan.title,
    language: lang,
    pillar: plan.pillar,
    hook: plan.hook,
    scenes,
    cta: ctaText,
    caption: `${plan.hook} ${ctaText}`.slice(0, 125),
    hashtags: ["#Kebay", "#LetsRecycle", "#Cameroon"],
    facts_used: usedFacts,
  };
  data.hash = sha256(JSON.stringify(data));
  // Security scan on fallback script
  const scan = scanContentForSecurity(JSON.stringify(data), "");
  if (!scan.safe) {
    throw new Error(`Fallback script rejected by security scan: ${scan.issues.join("; ")}`);
  }
  return data;
}

export async function systemPrompt(): Promise<string> {
  const facts = await ensureKebayFacts();
  const banned = ensureBannedConfigSync();
  const factList = facts.facts.filter((f) => f.status !== "unconfirmed").map((f) => f.id + ":" + f.text).join(", ");
  const bannedPhrases = banned.banned_phrases.join(", ");
  return `Generate a Kebay social-media video script. Language: English, French, or Pidgin.
Content pillars (pick ONE): what Kebay is; how it works for households; for waste collectors; for recycling companies; for councils; one feature at a time; launch news.
Tone: friendly, practical, hopeful, local (Cameroon), never preachy.
Language mix: 50% English, 40% French, 10% Pidgin (configurable).
Camera: vertical vertical (1080x1920), realistic Cameroonian neighborhood settings.
Rules:
- Hook must be in the first 2 seconds.
- One idea per video.
- Scenes 3-6 seconds each.
- Visual prompts depict realistic Cameroonian settings: markets, neighborhoods, bins, collectors, recyclers, respectfully, no stereotypes.
- No real people's likeness, no logos of other brands.
- No fabricated stats, fake testimonials, fake user names, fake endorsements.
- All stories framed as illustration or scenario.
- Facts must come from kebay_facts.yaml - validate that facts_used are valid. Available facts: ${factList}.
- None of the following banned phrases may appear: ${bannedPhrases}.
- No political content, no health/legal claims.
- Always label AI-generated video.
CTA rotation: follow Page, sign up as collector, share with neighbor (no 'download' CTA until working download link confirmed).
Caption: up to 125 characters.
Hashtags: include #Kebay #LetsRecycle #Cameroon + 2 others.
Return STRICT JSON matching this schema exactly (no prose, no markdown code fences unless wrapping the JSON).
Schema: {"title":"string","language":"en|fr|pcm","pillar":"string","hook":"string","scenes":[{"n":number,"voiceover":"string","on_screen_text":?string,"visual_prompt":string,"duration_s":number}],"cta":"string","caption":"string","hashtags":[string],"facts_used":[string]};`
}
