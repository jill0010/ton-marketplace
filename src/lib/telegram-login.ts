import {anonymousSupabase,ensureAnonymousSession} from "./supabase";
import {runBoundAnonymous,runBoundTelegramPage,telegramPageKey,createObservedTelegramAuthority} from "./anonymous-operation-scope";
export type Identity={telegram_id:string;username:string|null;display_name:string|null;picture_url?:string|null;picture_data?:string|null;verified_at?:string;expires_at:string};
export type OffchainChannelCheck={chat_type?:"channel"|"supergroup";username:string;status:"verified"|"bot_required"|"not_owner"|"unavailable";title?:string;chat_id?:string};
export type OffchainAsset={chat_type?:"channel"|"supergroup";chat_id:string;username:string;title:string;state:"draft"|"listed"|"delisted"|"suspended";price_nano:string|null;payout_wallet:string|null;checked_at:string;reason:string|null};
export type OffchainOrder={id:string;chat_id:string;username:string;recipient_username:string;recipient_verified:boolean;price_nano:string;reserve_nano:string;fee_bps:number;state:"pilot_locked"|"reserved"|"cancelled"|"expired"|"invalidated"|"awaiting_delivery"|"cancel_review"|"delivery_review"|"refund_review"|"disputed"|"settled"|"refunded"|"split_settled";funded_at?:string|null;cancellation_notice_at?:string|null;created_at:string;expires_at:string;side:"buyer"|"seller"};
export type OffchainPilotOffer={chat_id:string;username:string;title:string;recipient_username:string;price_nano:string};
export type ChannelAppeal={id:string;side:string;message:string;created_at:string;image_base64:string|null;outcome:string|null;decision_message:string|null;decided_at:string|null};
export type ChannelAgreements={v2_review_eligible?:boolean;deadline:string|null;proposals:{id:string;kind:string;proposer:string;extension_days:number|null;buyer_principal:string|null;seller_principal:string|null;reason:string;created_at:string;expires_at:string;buyer_accept:boolean|null;seller_accept:boolean|null;approved:boolean|null;decision_reason:string|null;new_deadline:string|null}[]};
export type LinkedTelegramAccount={telegram_id:string;username:string|null;display_name:string|null};
export type LinkedChannelAsset=Pick<OffchainAsset,"chat_type"|"chat_id"|"username"|"title"|"state"|"price_nano">&{telegram_id:string};
export type LinkedWalletAssets={wallet:string;current_telegram_id:string;accounts:LinkedTelegramAccount[];assets:LinkedChannelAsset[]};
export type PurchaseIntent={id:string;chat_id:string;purchase_epoch?:string;username:string;recipient_username:string;recipient_verified:boolean;price_nano:string;reserve_nano:string;fee_bps:number;expires_at:string;status:"recipient_pending"|"prepared"|"expired"|"invalidated"|"unavailable";payment_enabled:false;may_broadcast:false};
export type RecipientIntentPreview=Pick<PurchaseIntent,"chat_id"|"username"|"recipient_username"|"expires_at"|"payment_enabled"|"may_broadcast">;
type Result={status?:string;intent_id?:string;review_id?:string;expires_at?:string;may_sign?:boolean;intent?:PurchaseIntent;recipient_code?:string;recipient_preview?:RecipientIntentPreview;confirmed?:boolean;may_broadcast?:boolean;group_trade_enabled?:boolean;native_import_enabled?:boolean;wallet_assets?:LinkedWalletAssets;agreements?:ChannelAgreements;appeals?:ChannelAppeal[];pilot_offers?:OffchainPilotOffer[];orders?:OffchainOrder[];order_id?:string;payment_enabled?:boolean;success:boolean;available:boolean;identity?:Identity|null;url?:string;bot_username?:string;channels?:OffchainChannelCheck[];assets?:OffchainAsset[];saved?:boolean};
export class LoginFailure extends Error {}
const observedTelegramAuthority=createObservedTelegramAuthority<Identity>();
export async function call(body:Record<string,unknown>,existingOnly=false):Promise<Result>{
 // The callback must use the same existing anonymous browser session; never
 // create a new actor while consuming a one-time Telegram authorization code.
 const session=existingOnly||body.action==="finish"||body.action==="logout"
  ?(await anonymousSupabase.auth.getSession()).data.session:await ensureAnonymousSession();
 if(!session?.user.is_anonymous)throw new LoginFailure("SESSION_REQUIRED");
 if(body.action==="status")return callBound(body,session);
 return invokeWithToken(body,session.access_token);
}
// Preserve the exact server timestamp string, including PostgreSQL microseconds.
export function telegramIdentityAction(action:"logout"|"refresh-avatar",identity:Identity|null):Promise<Result>{
 if(!identity||! /^[1-9][0-9]{0,19}$/.test(identity.telegram_id)||typeof identity.verified_at!=="string"||!Number.isFinite(Date.parse(identity.verified_at)))throw new LoginFailure("IDENTITY_REVISION_REQUIRED");
 const body={action,telegram_id:identity.telegram_id,verified_at:identity.verified_at};
 return observedTelegramAuthority.run(identity,readAnonymousScopeSession,()=>true,Date.now,token=>invokeWithToken(body,token));
}
// Bind all scoped business calls to a status observation, not the identity
// that happens to be current when the Edge request arrives.
export function callObservedTelegram(body:Record<string,unknown>,identity:Identity|null,live:()=>boolean=()=>true):Promise<Result>{
 if(!identity||typeof identity.verified_at!=="string")throw new LoginFailure("IDENTITY_REVISION_REQUIRED");
 const request={...body,expected_telegram_id:identity.telegram_id,expected_verified_at:identity.verified_at};
 return observedTelegramAuthority.run(identity,readAnonymousScopeSession,live,Date.now,token=>invokeWithToken(request,token));
}
// Other scoped business endpoints reuse the exact in-memory observation and
// captured native bearer. No session creation, replacement or automatic retry.
export function runObservedTelegramRequest<T>(identity:Identity,live:()=>boolean,dispatch:(token:string)=>Promise<T>):Promise<T>{
 return observedTelegramAuthority.run(identity,readAnonymousScopeSession,live,Date.now,dispatch);
}
export function r6SessionBinding(session:unknown,identity:unknown){return telegramPageKey(session,identity,Date.now())}
export function sameR6SessionBinding(before:unknown,identity:unknown,after:unknown,current:unknown){
 const key=r6SessionBinding(before,identity);return key!==null&&key===r6SessionBinding(after,current);
}
async function invokeWithToken(body:Record<string,unknown>,token:string):Promise<Result>{
 const {data,error}=await anonymousSupabase.functions.invoke("v4-telegram-login",{
  body,headers:{Authorization:"Bearer "+token}
 });
 if(error||data?.success!==true){
  let code=typeof data?.code==="string"?data.code:"";
  const ctx=(error as {context?:unknown}|null)?.context;
  if(ctx instanceof Response){try{const payload=await ctx.clone().json();if(typeof payload?.code==="string")code=payload.code}catch{/* response unavailable */}}
  throw new LoginFailure(/^[A-Z0-9_]{1,80}$/.test(code)?code:ctx instanceof Response?"HTTP_"+ctx.status:"NETWORK_OR_SESSION");
 }
 return data as Result;
}
async function readAnonymousScopeSession(){
 const r=await anonymousSupabase.auth.getSession();
 if(r.error)throw new LoginFailure("SESSION_STATUS_UNAVAILABLE");
 return r.data.session;
}
// Never retry a scoped write, switch to a replacement bearer, or create a session.
export async function callBound(body:Record<string,unknown>,before:unknown,live:()=>boolean=()=>true):Promise<Result>{
 const result=await runBoundAnonymous(before,readAnonymousScopeSession,live,Date.now,token=>invokeWithToken(body,token));
 if(body.action==="status"&&result.available&&result.identity&&!observedTelegramAuthority.remember(result.identity,before,Date.now()))throw new LoginFailure("IDENTITY_REVISION_REQUIRED");
 return result;
}
// Only the two initial page snapshot reads may establish a fresh scope.
// All later requests must carry the scope of the displayed snapshot.
export function callTelegramPage(body:Record<string,unknown>,expected:string|null,live:()=>boolean){
 if(expected===null&&body.action!=="my-offchain-channels"&&body.action!=="my-offchain-orders")throw Error("Telegram snapshot required");
 const read=async()=>{
  const native=await readAnonymousScopeSession();
  const r=await callBound({action:"status"},native,live);
  const identity=r.available?r.identity??null:null;
  const key=telegramPageKey(native,identity,Date.now());
  if(!key||!identity||!live())throw Error("Telegram snapshot unavailable");
  return {key,native,identity};
 };
 return runBoundTelegramPage(expected,read,live,(_native,scope)=>callObservedTelegram(body,scope.identity,live));
}
export function failureCode(e:unknown){return e instanceof LoginFailure?e.message:"NETWORK_OR_SESSION"}

// Announce only that the server-verified status may have changed; never trust an
// identity delivered through a browser event or local storage.
export const telegramIdentityChanged="marketplace-telegram-identity-changed";
export function notifyTelegramIdentityChanged(){window.dispatchEvent(new Event(telegramIdentityChanged))}
export async function readExistingTelegramIdentity():Promise<Identity|null>{
 const {data,error}=await anonymousSupabase.auth.getSession();
 if(error)throw new LoginFailure("SESSION_STATUS_UNAVAILABLE");
 if(!data.session?.user.is_anonymous)return null;
 const r=await callBound({action:"status"},data.session);
 const identity=r.available?r.identity??null:null;
 return identity&&Date.parse(identity.expires_at)>Date.now()?identity:null;
}

export const telegramPopupChannel="marketplace-telegram-popup-v1";
const popupMarker="marketplace-telegram-popup-state";
export function markTelegramPopup(popup:Window,state:string){popup.sessionStorage.setItem(popupMarker,state)}
export function telegramPopupState():string|null{
 try{return sessionStorage.getItem(popupMarker)}catch{return null}
}
export function finishTelegramPopup(state:string,success:boolean){
 if(telegramPopupState()!==state)return;
 try{sessionStorage.removeItem(popupMarker)}catch{/* storage unavailable */}
 const message={type:"telegram-popup-result",state,success};
 try{if(window.opener&&!window.opener.closed)window.opener.postMessage(message,window.location.origin)}catch{/* opener may be isolated */}
 try{const channel=new BroadcastChannel(telegramPopupChannel);channel.postMessage(message);channel.close()}catch{/* parent can refresh status */}
 try{window.close()}catch{/* browsers can restrict scripted close */}
}
export async function beginTelegramAuthorization():Promise<URL>{
 const r=await call({action:"start"});
 if(!r.available||!r.url)throw new LoginFailure("LOGIN_DISABLED");
 const u=new URL(r.url);
 if(u.origin!=="https://oauth.telegram.org"||u.pathname!=="/auth"||!/^[A-Za-z0-9_-]{43}$/.test(u.searchParams.get("state")??""))throw new LoginFailure("INVALID_AUTHORIZATION_URL");
 return u;
}

export async function completeTelegramPopupCallback(expectedState:string,params:URLSearchParams):Promise<void>{
 const code=params.get("code"),state=params.get("state");
 // Remove the one-time authorization code from the visible URL before exchange.
 window.history.replaceState(window.history.state,"",window.location.pathname);
 let success=false;
 try{
  if(params.has("error")||!code||state!==expectedState)return;
  const result=await call({action:"finish",code,state},true);
  success=result.success===true&&result.available===true;
 }catch{/* fail closed; the parent independently verifies the session */}
 finally{finishTelegramPopup(expectedState,success)}
}
