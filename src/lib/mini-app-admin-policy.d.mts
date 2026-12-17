export type MiniPage="marketplace"|"assets"|"orders"|"auctions"|"store";
export type MiniFeature="wallet"|"assets"|"subscriptions"|"support"|"language"|"publicShare"|"invite";
export type MiniTarget="all"|`page:${MiniPage}`|`feature:${MiniFeature}`;
export type MiniMode="disabled"|"root"|"verified"|"public";
export type MiniAppAdminState={mode:MiniMode,version:string,updatedAt:string,pages:MiniPage[],features:Record<MiniFeature,boolean>,recent:{id:string,target:MiniTarget,created_at:string,reason:string}[]};
export const pages:MiniPage[];
export const features:MiniFeature[];
export const modes:MiniMode[];
export const targets:MiniTarget[];
export function validReason(s:unknown):boolean;
export function parseMiniAppAdminState(x:unknown):MiniAppAdminState;
export function canPause(s:MiniAppAdminState|null,target:MiniTarget):boolean;
export function featureEffective(s:MiniAppAdminState,key:MiniFeature):boolean;

export type MiniMetric="page_read"|"browse"|"search"|"detail"|"listing_check"|"account"|"wallet"|"linked_assets"|"subscriptions"|"support"|"language"|"share_eligible"|"share_unavailable"|"invite_eligible"|"invite_unavailable";
export const metricEvents:MiniMetric[];
export type MiniAppMetrics={enabled:boolean,from:string,through:string,counts:Record<MiniMetric,string>};
export function parseMiniAppMetrics(x:unknown):MiniAppMetrics;
