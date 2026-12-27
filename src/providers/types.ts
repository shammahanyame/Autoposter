// Provider types - self-contained, no dependency on pipeline script-generator exports

// Kind of video provider
export type ProviderKind = "generative" | "stock" | "deterministic";

// Scene request - what each provider needs to generate a scene
export interface SceneRequest {
  pillar: string;
  language: "en" | "fr" | "pcm";
  hook: string;
  visualPrompt: string;
  durationS: number;
  cta: string;
  aspect: string[]; // e.g. ["1080", "1920"] for vertical 9:16
}

// Scene result - what each provider returns
export interface SceneResult {
  filePath: string;
  metadata: {
    width: number;
    height: number;
    duration: number;
    format: string;
  };
  license: "royalty-free" | "creative-commons" | "generated" | "stock";
  providerId: string;
}

// Video provider interface
export interface VideoProvider {
  id: string;
  kind: ProviderKind;
  capabilities: {
    maxSeconds: number;
    aspect: string[];
    hasAudio: boolean;
  };
  dailyQuota: number;
  cooldownSeconds: number;
  enabled: boolean;
  priority: number;
  label?: string;

  getQuota(): Promise<{ remaining: number; resetsAt?: Date }>;
  healthCheck(): Promise<boolean>;
  generate(req: SceneRequest): Promise<SceneResult>;
}

// Provider status
export type ProviderStatus = "available" | "exhausted" | "unhealthy" | "disabled";