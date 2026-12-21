export interface W04StagingTargetConfig {
  enabled?: string;
  projectRef?: string;
  url?: string;
  origin?: string;
  expectedOrigin?: string;
  key?: string;
}
export function w04StagingTarget(config: W04StagingTargetConfig): {url: string; key: string} | null;
