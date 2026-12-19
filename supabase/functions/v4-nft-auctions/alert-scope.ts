import {matchesObservedIdentity} from "../v4-telegram-login/observed-identity.ts";
type Rpc=(name:string,params:Record<string,unknown>)=>Promise<unknown>;
export async function scopedAuctionAlert(body:Record<string,unknown>,actor:string,session:string,wallet:string,rpc:Rpc,now:()=>number=Date.now){
 const fail=(status:number,error:string)=>({status,body:{success:false,error}});
 if((body.action!=="alert-status"&&body.action!=="alert-preference")||body.wallet!==wallet||!/^0:[a-f0-9]{64}$/.test(wallet))return fail(400,"Invalid alert request");
 if(body.action==="alert-preference"&&typeof body.enabled!=="boolean")return fail(400,"Invalid preference");
 const identity=await rpc("r5_profile_lookup",{p_actor:actor,p_session:session});
 if(!matchesObservedIdentity(body,identity,now()))return fail(409,"Telegram observation changed");
 // Actor/session come from authenticated claims, not from body. Exact revision
 // remains the original string; the database rechecks it under its locks.
 const binding={p_wallet:wallet,p_actor:actor,p_session:session,p_id:body.expected_telegram_id,p_verified_at:body.expected_verified_at};
 if(body.action==="alert-preference"&&await rpc("v4_auction_alert_preference",{...binding,p_enabled:body.enabled})!==body.enabled)return fail(409,"Alert preference changed");
 const status=await rpc("v4_auction_alert_status",binding) as Record<string,unknown>|null;
 if(!status||status.telegram_verified!==true||status.delivery_enabled!==false||typeof status.enabled!=="boolean"||typeof status.can_disable!=="boolean"||(status.enabled&&!status.can_disable)||(body.action==="alert-preference"&&status.enabled!==body.enabled))return fail(409,"Alert authority changed");
 return {status:200,body:{success:true,wallet,telegram_verified:true,enabled:status.enabled,can_disable:status.can_disable,delivery_enabled:false,transactions_enabled:false}};
}
