// Exact server observation, never round a PostgreSQL revision through Date.
export type AlertIdentity={telegram_id:string;verified_at?:string;expires_at:string};
export type AuctionAlertStatus={wallet:string;enabled:boolean;telegram_verified:boolean;can_disable:boolean;delivery_enabled:false};
export function auctionAlertBody(wallet:string,identity:AlertIdentity,now:number,enabled?:boolean){
 if(!/^0:[0-9a-f]{64}$/.test(wallet)||!identity||! /^[1-9][0-9]{0,19}$/.test(identity.telegram_id)||typeof identity.verified_at!=="string"||identity.verified_at.length>64||!Number.isFinite(Date.parse(identity.verified_at))||!(Date.parse(identity.expires_at)>now)|| (enabled!==undefined&&typeof enabled!=="boolean"))throw Error("Exact auction alert observation required");
 return {action:enabled===undefined?"alert-status":"alert-preference",wallet,expected_telegram_id:identity.telegram_id,expected_verified_at:identity.verified_at,...(enabled===undefined?{}:{enabled})};
}
export function checkedAuctionAlertStatus(value:unknown,wallet:string):AuctionAlertStatus{
 if(!value||typeof value!=="object")throw Error("Alert status unavailable");
 const v=value as Record<string,unknown>;
 if(v.success!==true||v.transactions_enabled!==false||v.delivery_enabled!==false||v.wallet!==wallet||v.telegram_verified!==true||typeof v.enabled!=="boolean"||typeof v.can_disable!=="boolean"||(v.enabled&&!v.can_disable))throw Error("Alert status mismatch");
 return {wallet,enabled:v.enabled,telegram_verified:true,can_disable:v.can_disable,delivery_enabled:false};
}
