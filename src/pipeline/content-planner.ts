import { loadPillarsConfig } from "../config/loader.js";
import { loadAppConfig } from "../config/loader.js";
import { nowMs, clamp } from "../lib/util.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("content-planner");

// === Types ===

export type Language = "en" | "fr" | "pcm";

export type PillarId =
  | "what_kebay_is"
  | "households"
  | "collectors"
  | "recycling_companies"
  | "councils"
  | "one_feature"
  | "launch_news";

export type Format =
  | "tip"
  | "explainer"
  | "mini_story"
  | "myth_buster"
  | "product_showcase"
  | "announcement"
  | "trend_hook"
  | "launch_teaser"
  | "seasonal"
  | "quick_fact";

export type Cta = "download" | "sign_up" | "share" | "follow";

// Planner state
export interface PlannerState {
  lastPillarUse: { [k: string]: number };
  lastHookUse: { [k: string]: number };
  languageUsage: { en: number; fr: number; pcm: number };
  pillarWeights: { [k: string]: number };
  languageMix: { en: number; fr: number; pcm: number };
  formatWeights: { [k: string]: number };
  ctaRotation: Cta[];
  currentCtaIndex: number;
  resetCounter: number;
}

// Planning result
export interface PlannerResult {
  pillar: PillarId;
  language: Language;
  format: Format;
  hook: string;
  cta: Cta;
  title: string;
}

// === Config helpers ===

export async function initPlannerState(): Promise<PlannerState> {
  const pillars = await loadPillarsConfig();
  const app = await loadAppConfig();
  const minFloor = pillars.min_pillar_floor ?? 0.03;

  // Language mix, normalized
  const rawMix: { en: number; fr: number; pcm: number } = {
    en: clamp(app.language_mix?.en ?? 0.5, 0, 1),
    fr: clamp(app.language_mix?.fr ?? 0.4, 0, 1),
    pcm: clamp(app.language_mix?.pcm ?? 0.1, 0, 1),
  };
  const total = rawMix.en + rawMix.fr + rawMix.pcm || 1;
  const languageMix = {
    en: rawMix.en / total,
    fr: rawMix.fr / total,
    pcm: rawMix.pcm / total,
  };

  // Pillar weights from config, floored
  const pillarWeights: { [k: string]: number } = {};
  for (const p of pillars.pillars) {
    ;(pillarWeights as any)[p.id] = clamp(p.weight ?? 0, minFloor, 1);
  }
  for (const p of pillars.pillars) {
    if (!((pillarWeights as any)[p.id])) {
      ;(pillarWeights as any)[p.id] = minFloor;
    }
  }

  const ctaRotation: Cta[] = ["follow", "sign_up", "share", "follow"];
  const currentCtaIndex = 0;

  return {
    lastPillarUse: {},
    lastHookUse: {},
    languageUsage: { en: 0, fr: 0, pcm: 0 },
    pillarWeights,
    languageMix,
    formatWeights: {},
    ctaRotation,
    currentCtaIndex,
    resetCounter: nowMs(),
  };
}

// === Utility: weighted random choice ===

function weightedChoice(options: { [k: string]: number }): string {
  const total = Object.values(options).reduce(
    (s: number, v: number) => s + v,
    0
  );
  if (total <= 0) return Object.keys(options)[0] || "";
  const r = Math.random() * total;
  let running = 0;
  for (const [key, weight] of Object.entries(options)) {
    running += weight;
    if (running >= r) return key;
  }
  return Object.keys(options)[0] || "";
}

// === Planning decisions ===

export function choosePillar(
  state: PlannerState,
  availablePillars: PillarId[],
  now = nowMs()
): { pillar: PillarId; updated: PlannerState } {
  const windowMs = 3 * 24 * 60 * 60 * 1000; // 3 days

  const recentlyUsed: PillarId[] = [];
  for (const p of availablePillars) {
    const last = state.lastPillarUse[p] ?? 0;
    if (now - last < windowMs) recentlyUsed.push(p);
  }

  const toChoose = recentlyUsed.length >= availablePillars.length
    ? availablePillars
    : availablePillars.filter((p) => !recentlyUsed.includes(p as any));

  const weights: { [k: string]: number } = {};
  for (const p of toChoose) {
    weights[p] = (state.pillarWeights as any)[p] ?? 0.03;
  }

  const choice = weightedChoice(weights) as PillarId;
  const chosen = choice || toChoose[Math.floor(Math.random() * toChoose.length)];

  return {
    pillar: chosen,
    updated: { ...state, lastPillarUse: { ...state.lastPillarUse, [chosen]: now } },
  };
}

export function chooseLanguage(
  state: PlannerState,
  languages: Language[],
  now = nowMs()
): { language: Language; updated: PlannerState } {
  const weights: Record<string, number> = {};
  for (const lang of languages) {
    weights[lang] = state.languageMix[lang] ?? 0;
  }
  const choice = weightedChoice(weights) as Language;

  return {
    language: choice,
    updated: {
      ...state,
      languageUsage: {
        ...state.languageUsage,
        [choice]: (state.languageUsage[choice] ?? 0) + 1,
      },
    },
  };
}

export function chooseFormat(
  pillar: PillarId,
  availableFormats: Format[],
  state: PlannerState
): { format: Format; updated: PlannerState } {
  const formatMap: { [k in PillarId]: Format[] } = {
    what_kebay_is: ["explainer", "quick_fact"],
    households: ["explainer", "tip"],
    collectors: ["explainer", "tip"],
    recycling_companies: ["explainer", "product_showcase"],
    councils: ["announcement", "explainer"],
    one_feature: ["explainer", "tip"],
    launch_news: ["launch_teaser", "announcement"],
  };

  const maps = formatMap[pillar] || ["explainer"];
  const eligible = maps.filter((f: Format) => availableFormats.includes(f));

  const choice =
    eligible[Math.floor(Math.random() * eligible.length)] ||
    availableFormats[Math.floor(Math.random() * availableFormats.length)];

  return { format: choice, updated: state };
}

export function chooseCta(state: PlannerState): { cta: Cta; updated: PlannerState } {
  const newIndex = (state.currentCtaIndex + 1) % state.ctaRotation.length;
  return {
    cta: state.ctaRotation[state.currentCtaIndex],
    updated: {
      ...state,
      currentCtaIndex: newIndex,
    },
  };
}

// === Simple title/hook generators (no complex type nesting) ===

const TITLE_MAP: { [k: string]: { [k: string]: string } } = {
  what_kebay_is: { explainer: "What Is Kebay?", quick_fact: "Kebay in 30 Seconds" },
  households: { explainer: "How Households Use Kebay", tip: "Post Your Waste in 3 Steps" },
  collectors: { explainer: "How Waste Collectors Use Kebay", tip: "Respond to Collection Requests" },
  recycling_companies: { explainer: "How Recycling Companies Use Kebay", product_showcase: "Recycled Products on Kebay" },
  councils: { announcement: "Town Cleanliness Announcement", explainer: "How Councils Use Kebay" },
  one_feature: { explainer: "One Kebay Feature at a Time", tip: "Try This Kebay Feature" },
  launch_news: { launch_teaser: "Kebay Launches in Bamenda", announcement: "Kebay Launch News" },
};

const HOOK_MAP: { [k in PillarId]: { en: string; fr: string; pcm: string } } = {
  what_kebay_is: { en: "What is Kebay?", fr: "Qu'est-ce que Kebay?", pcm: "Kebay?" },
  households: { en: "How do households use Kebay?", fr: "Comment les ménages utilisent-ils Kebay?", pcm: "How house use?" },
  collectors: { en: "How do collectors use Kebay?", fr: "Comment les collecteurs utilisent-ils Kebay?", pcm: "How collector?" },
  recycling_companies: { en: "How do recycling companies use Kebay?", fr: "Comment les entreprises de recyclage utilisent-elles Kebay?", pcm: "How recycler?" },
  councils: { en: "How do councils use Kebay?", fr: "Comment les conseils utilisent-ils Kebay?", pcm: "How council?" },
  one_feature: { en: "Try this Kebay feature!", fr: "Essayez cette fonctionnalité Kebay!", pcm: "Try feature!" },
  launch_news: { en: "Kebay launches in Bamenda!", fr: "Kebay lance à Bamenda!", pcm: "Bamenda launch!" },
};

// === Main planning entry point ===

export async function planContent(
  customPillars?: PillarId[],
  customLanguages?: Language[],
  customFormats?: Format[]
): Promise<PlannerResult> {
  const state = await initPlannerState();

  // Available pillars
  const pillars = customPillars || [
    "what_kebay_is",
    "households",
    "collectors",
    "recycling_companies",
    "councils",
    "one_feature",
    "launch_news",
  ] as PillarId[];

  // Choose pillar (avoid recent use)
  const now = nowMs();
  const { pillar, updated: s1 } = choosePillar(state, pillars, now);

  // Choose language
  const languages = customLanguages || ["en", "fr", "pcm"] as Language[];
  const { language, updated: s2 } = chooseLanguage(s1, languages, now);

  // Choose format compatible with pillar
  const allFormats: Format[] = [
    "tip", "explainer", "mini_story", "myth_buster",
    "product_showcase", "announcement", "trend_hook",
    "launch_teaser", "seasonal",
  ];
  const { format, updated: s3 } = chooseFormat(pillar, customFormats || allFormats, s2);

  // Choose CTA
  const { cta, updated: s4 } = chooseCta(s3);

  // Generate title
  const ptKey = pillar.toString();
  const titleRaw = (TITLE_MAP as any)[ptKey]?.[format] || "Kebay Update";
  const title = titleRaw;
  // Keep titles readable in all languages (no letter masking).

  // Generate hook
  const hlKey = pillar.toString();
  const hookRaw = (HOOK_MAP as any)[hlKey]?.[language] || "Kebay moment";
  const hook = hookRaw;

  return {
    pillar,
    language,
    format,
    hook,
    cta,
    title,
  };
}

// Expose for CLI testing - do NOT redeclare
// planContent is already exported via export async function planContent above
