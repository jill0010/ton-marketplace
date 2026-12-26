export const W04_FORMAL_REF: "qmvvlkierfiogituccbo";
export const W04_FORMAL_URL: "https://qmvvlkierfiogituccbo.supabase.co";
export const W04_FORMAL_ORIGIN: "https://freegment.com";

export interface W04UnifiedTargetConfig {
  readonly enabled?: unknown;
  readonly projectRef?: unknown;
  readonly url?: unknown;
  readonly origin?: unknown;
  readonly expectedOrigin?: unknown;
  readonly key?: unknown;
}

export function w04PublicAuthKey(key: unknown): boolean;
export function w04UnifiedTarget(config: W04UnifiedTargetConfig): Readonly<{
  url: typeof W04_FORMAL_URL;
  key: string;
}> | null;
