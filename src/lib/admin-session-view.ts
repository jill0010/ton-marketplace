import type {AdminWalletAdmission} from "./admin-wallet-admission.ts";
export const LEGACY_ADMIN_UID="0744f173-3f36-438f-b265-9cb3be95ad78";
export type AdminSessionView={actor:string|null;formal:"checking"|"allowed"|"denied"|"unavailable";phase:"checking"|"ready"|"retry";admission:AdminWalletAdmission|null;expiresAt:number};
export const initialAdminSession:AdminSessionView={actor:null,formal:"checking",phase:"checking",admission:null,expiresAt:0};
export function visibleAdminAdmission(view:AdminSessionView,account:{address:string;chain:string}|null|undefined,now:number){
 const a=view.admission;
 return a&&view.formal==="allowed"&&view.actor===a.actor&&account?.address===a.address&&account.chain==="-239"&&Number.isSafeInteger(now)&&now>=0&&Number.isSafeInteger(view.expiresAt)&&view.expiresAt>now?a:null;
}
export function legacyAdminAllowed(view:AdminSessionView){return view.formal==="allowed"&&view.actor===LEGACY_ADMIN_UID}
