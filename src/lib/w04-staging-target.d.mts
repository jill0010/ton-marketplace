export interface W04StagingTargetConfig {
  enabled?: string;
  projectRef?: string;
  url?: string;
  origin?: string;
  expectedOrigin?: string;
  key?: string;
}
export function w04StagingTarget(config: W04StagingTargetConfig): {url: string; key: string} | null;
/** Private verification only. expectedOrigin must come from the verified intent. */
export function w04ProofTarget(config: W04StagingTargetConfig): {url: string; key: string} | null;
