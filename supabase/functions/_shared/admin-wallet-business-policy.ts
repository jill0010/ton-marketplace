// Shared allowlist. Any new/unknown admin action requires fresh confirmation.
const adsReads=new Set(["admin-curated-list","admin-release-readiness","admin-billing-status","admin-accounts","admin-list","admin-moderation-list","admin-fixed-compensation-list","admin-appeals","admin-external-review-history","admin-penalty-history","admin-penalty-appeals"]);
export function adsAdminRead(action:unknown):boolean{return typeof action==="string"&&adsReads.has(action)}
