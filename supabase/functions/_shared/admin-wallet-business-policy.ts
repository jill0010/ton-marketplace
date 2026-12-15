// Shared allowlist. Any new/unknown admin action requires fresh confirmation.
const adsReads=new Set(["admin-curated-list","admin-release-readiness","admin-billing-status","admin-accounts","admin-list","admin-moderation-list","admin-fixed-compensation-list","admin-appeals","admin-external-review-history","admin-penalty-history","admin-penalty-appeals"]);
export function adsAdminRead(action:unknown):boolean{return typeof action==="string"&&adsReads.has(action)}

const premiumReads=new Set(["order_page","fast_policy","fulfillment_snapshot","list_unmatched","list_review_queue"]);
const productReads=new Set(["list","overview","v4-controls","v4-incentive-list","v4-negotiation-overview"]);
export function premiumAdminRead(action:unknown):boolean{return typeof action==="string"&&premiumReads.has(action)}
export function productAdminRead(action:unknown):boolean{return typeof action==="string"&&productReads.has(action)}
