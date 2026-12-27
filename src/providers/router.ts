import { VideoProvider, SceneRequest, SceneResult } from "./types.js";
import { deterministicProvider } from "./deterministic.js";
import { pexelsProvider } from "./pexels.js";
import { pixabayProvider } from "./pixabay.js";
import { falProvider } from "./fal.js";

export type ProviderStatus = "available" | "exhausted" | "unhealthy" | "disabled";

// Provider registry - ordered by priority (lower = higher priority)
const providerRegistry: VideoProvider[] = [
  falProvider,
  pexelsProvider,
  pixabayProvider,
  deterministicProvider,
];

// Index by ID
const providerMap: Record<string, VideoProvider> = {};
for (const p of providerRegistry) {
  providerMap[p.id] = p;
}

/** Get provider by ID */
export function getProvider(id: string): VideoProvider | undefined {
  return providerMap[id];
}

/** Get all enabled providers sorted by priority (lowest number = highest priority) */
export function getEnabledProviders(): VideoProvider[] {
  return providerRegistry.filter((p) => p.enabled);
}

/** Per-provider state tracked across calls */
type ProviderState = { remaining: number; lastFailed: number };

/** Get available providers for a given request */
export function getAvailableProviders(
  req: SceneRequest,
  // State tracked as [providerId] -> {remaining, lastFailed}
  providerStateMap: Map<string, ProviderState> = new Map()
): VideoProvider[] {
  const enabled = getEnabledProviders();
  const available: VideoProvider[] = [];

  for (const provider of enabled) {
    const pState = providerStateMap.get(provider.id) || {
      remaining: provider.dailyQuota,
      lastFailed: 0,
    };
    const now = Date.now();
    const cooldownMs = provider.cooldownSeconds * 1000;

    if (now - pState.lastFailed < cooldownMs && pState.remaining <= 0) {
      continue; // still in cooldown after exhausting quota
    }

    available.push(provider);
  }

  return available;
}

/** Try providers in order until one succeeds or all fail */
export async function generateWithFailover(
  req: SceneRequest,
  providerStateMap: Map<string, ProviderState> = new Map()
): Promise<{
  result: SceneResult | null;
  usedProvider: VideoProvider | null;
  providerStateMap: Map<string, ProviderState>;
}> {
  const available = getAvailableProviders(req, providerStateMap);

  if (available.length === 0) {
    // No generative providers available - fall back to deterministic
    const result = await deterministicProvider.generate(req);
    return { result, usedProvider: deterministicProvider, providerStateMap };
  }

  // Try each provider in priority order
  for (const provider of available) {
    try {
      const result = await provider.generate(req);

      // Update quota state
      const pState = providerStateMap.get(provider.id) || {
        remaining: provider.dailyQuota,
        lastFailed: 0,
      };
      providerStateMap.set(provider.id, {
        remaining: Math.max(0, pState.remaining - 1),
        lastFailed: 0, // success resets failure timer
      });

      return { result, usedProvider: provider, providerStateMap };
    } catch (error) {
      // Provider failed - update state
      const pState = providerStateMap.get(provider.id) || {
        remaining: provider.dailyQuota,
        lastFailed: 0,
      };
      const now = Date.now();

      if (pState.remaining <= 1) {
        providerStateMap.set(provider.id, { remaining: 0, lastFailed: now });
      } else {
        providerStateMap.set(provider.id, {
          remaining: pState.remaining - 1,
          lastFailed: now,
        });
      }

      continue;
    }
  }

  // All generative providers failed - fall back to deterministic
  const result = await deterministicProvider.generate(req);
  return { result, usedProvider: deterministicProvider, providerStateMap };
}

// Export all providers and router functions
export { pexelsProvider, pixabayProvider, deterministicProvider, falProvider };
