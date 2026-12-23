import { loadPillarsConfig } from "../config/loader.js";
import { loadAppConfig } from "../config/loader.js";
import { nowMs, clamp } from "../lib/util.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("content-planner");

// === Types ===

export type Language = "en" | "fr" | "pcm";

export type PillarId =
  | "sorting_tips"
  | "waste_to_income"
  | "green_credits"
  | "how_kebay_works"
  | "recycled_products"
  | "clean_town"
  | "myth_busting"
  | "launch_teasers"
  | "seasonal_events";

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

  const ctaRotation: Cta[] = ["download", "sign_up", "share", "follow"];
  let currentCtaIndex = 0;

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
    sorting_tips: ["tip", "explainer"],
    waste_to_income: ["explainer", "mini_story"],
    green_credits: ["explainer", "myth_buster"],
    how_kebay_works: ["explainer", "product_showcase"],
    recycled_products: ["product_showcase", "explainer"],
    clean_town: ["announcement", "explainer"],
    myth_busting: ["myth_buster", "quick_fact"],
    launch_teasers: ["launch_teaser", "trend_hook"],
    seasonal_events: ["seasonal", "explainer"],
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
  sorting_tips: { tip: "How to Sort Your Waste: A Quick Guide", explainer: "Mastering Waste Sorting in 30 Seconds" },
  waste_to_income: { mini_story: "From Trash to Treasure: A Collector's Story", explainer: "How Collectors Earn Income with Kebay" },
  green_credits: { explainer: "Earn Green Credits While Recycling", myth_buster: "Myth: Recycling Doesn't Actually Help" },
  how_kebay_works: { explainer: "How Kebay Works in 30 Seconds: Households", product_showcase: "Recycled Products Showcase: Meet the Sellers" },
  clean_town: { announcement: "Clean Town Announcement: Community Meeting" },
  myth_busting: { quick_fact: "Quick Fact: Did You Know Recycling Saves Energy?" },
  launch_teasers: { launch_teaser: "Bamenda Launch: Join the Recycling Revolution" },
  seasonal_events: { seasonal: "World Environment Day: How You Can Help" },
};

const HOOK_MAP: { [k: string]: { [k in Language]: string } } = {
  sorting_tips: { en: "Here's how to sort your plastic waste!", fr: "Voici comment trier vos déchets plastiques!", pcm: "Here na, how to sort plastic!" },
  waste_to_income: { en: "Meet a collector earning with Kebay.", fr: "Rencontrez un collecteur qui gagne avec Kebay.", pcm: "Meet collector." },
  green_credits: { en: "Earn Green Credits every time you recycle.", fr: "Gagnez des Green Credits à chaque recyclage.", pcm: "Earn credits." },
  how_kebay_works: { en: "Kebay: three sides, one mission.", fr: "Kebay: trois côtés, une mission.", pcm: "Three sides." },
  recycled_products: { en: "New products from recycled waste.", fr: "Nouveaux produits à partir de déchets recyclés.", pcm: "New products." },
  clean_town: { en: "Keep our town clean and green.", fr: "Gardez notre ville propre etverte.", pcm: "Keep clean." },
  myth_busting: { en: "Myth: burning waste is safe.", fr: "Mythe: brûler les déchets est sans danger.", pcm: "Myth: safe." },
  launch_teasers: { en: "Bamenda is joining the revolution!", fr: "Bamenda rejoint la révolution!", pcm: "Bamenda revolution!" },
  seasonal_events: { en: "World Environment Day is coming!", fr: "La Journée Mondiale de l'Environnement arrive!", pcm: "Environment day!" },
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
    "sorting_tips",
    "waste_to_income",
    "green_credits",
    "how_kebay_works",
    "recycled_products",
    "clean_town",
    "myth_busting",
    "launch_teasers",
    "seasonal_events",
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
  let title = titleRaw;
  if (language === "pcm") {
    title = title.replace(/[A-Za-z]/g, "x");
  }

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
