import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { z } from "zod";

const CONFIG_DIR = process.env.CONFIG_DIR ?? "config";

function readYaml(file: string): unknown {
  const full = path.resolve(CONFIG_DIR, file);
  if (!fs.existsSync(full)) throw new Error(`Config file not found: ${full}`);
  const raw = fs.readFileSync(full, "utf8");
  return yaml.load(raw);
}

// Schemas
export const AppConfigSchema = z.object({
  timezone: z.string(),
  max_posts_per_day: z.number().int().positive(),
  max_posts_per_day_ceiling: z.number().int().positive(),
  full_auto: z.boolean(),
  approval_required: z.boolean(),
  language_mix: z.record(z.string(), z.number().min(0).max(1)),
  posting_windows: z.array(z.object({ start: z.string(), weight: z.number() })),
  min_gap_minutes: z.number().int().nonnegative(),
  max_gap_minutes: z.number().int().nonnegative(),
  connectivity_check_seconds: z.number().int().positive(),
  dry_run: z.boolean(),
  cta_url: z.string().url(),
  brand_tagline: z.string(),
  ai_disclosure: z.string(),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export const PillarSchema = z.object({
  id: z.string(),
  name: z.string(),
  weight: z.number().min(0),
});
export const PillarsConfigSchema = z.object({
  pillars: z.array(PillarSchema),
  rolling_window_days: z.number().int().positive(),
  min_pillar_floor: z.number().min(0),
  exploration_rate: z.number().min(0).max(1),
});
export type PillarsConfig = z.infer<typeof PillarsConfigSchema>;

export const FactSchema = z.object({
  id: z.string(),
  text: z.string(),
  audience: z.string().optional(),
  status: z.enum(["live", "coming", "unconfirmed"]).optional().default("unconfirmed"),
});
export const KebayFactsSchema = z.object({ facts: z.array(FactSchema) });
export type KebayFacts = z.infer<typeof KebayFactsSchema>;

export const ProviderSchema = z.object({
  id: z.string(),
  kind: z.enum(["generative", "stock", "deterministic"]),
  enabled: z.boolean(),
  priority: z.number().int(),
  max_seconds: z.number().positive(),
  daily_quota: z.number().int().nonnegative(),
  cooldown_seconds: z.number().int().nonnegative(),
  notes: z.string().optional(),
});
export const ProvidersConfigSchema = z.object({
  providers: z.array(ProviderSchema),
  default_provider_timeout_ms: z.number().int().positive(),
  health_check_interval_minutes: z.number().int().positive(),
});
export type ProvidersConfig = z.infer<typeof ProvidersConfigSchema>;

export const BrandConfigSchema = z.object({
  colors: z.record(z.string(), z.string()),
  logo_path: z.string(),
  tagline: z.string(),
  fonts: z.record(z.string(), z.string()),
  cta_urls: z.record(z.string(), z.string()),
  hashtags: z.array(z.string()),
  ai_disclosure_tag: z.string(),
  intro_seconds: z.number().nonnegative(),
  outro_seconds: z.number().nonnegative(),
});
export type BrandConfig = z.infer<typeof BrandConfigSchema>;

export const BannedConfigSchema = z.object({
  banned_topics: z.array(z.string()),
  banned_phrases: z.array(z.string()),
  moderation_rules: z.array(z.string()),
});
export type BannedConfig = z.infer<typeof BannedConfigSchema>;

export function loadAppConfig(): AppConfig {
  return AppConfigSchema.parse(readYaml("app.yaml"));
}
export function loadPillarsConfig(): PillarsConfig {
  return PillarsConfigSchema.parse(readYaml("pillars.yaml"));
}
export function loadKebayFacts(): KebayFacts {
  return KebayFactsSchema.parse(readYaml("kebay_facts.yaml"));
}
export function loadProvidersConfig(): ProvidersConfig {
  return ProvidersConfigSchema.parse(readYaml("providers.yaml"));
}
export function loadBrandConfig(): BrandConfig {
  return BrandConfigSchema.parse(readYaml("brand.yaml"));
}
export function loadBannedConfig(): BannedConfig {
  return BannedConfigSchema.parse(readYaml("banned.yaml"));
}

export const config = {
  app: () => loadAppConfig(),
  pillars: () => loadPillarsConfig(),
  facts: () => loadKebayFacts(),
  providers: () => loadProvidersConfig(),
  brand: () => loadBrandConfig(),
  banned: () => loadBannedConfig(),
};
