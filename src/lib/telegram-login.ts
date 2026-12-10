import {anonymousSupabase,ensureAnonymousSession} from "./supabase";
export type Identity={telegram_id:string;username:string|null;display_name:string|null;picture_url?:string|null;picture_data?:string|null;expires_at:string};
type Result={success:boolean;available:boolean;identity?:Identity|null;url?:string};
export class LoginFailure extends Error {}
export async function call(body:Record<string,unknown>,existingOnly=false):Promise<Result>{
 // The callback must use the same existing anonymous browser session; never
 // create a new actor while consuming a one-time Telegram authorization code.
 const session=existingOnly||body.action==="finish"||body.action==="logout"
  ?(await anonymousSupabase.auth.getSession()).data.session:await ensureAnonymousSession();
 if(!session?.user.is_anonymous)throw new LoginFailure("SESSION_REQUIRED");
 const {data,error}=await anonymousSupabase.functions.invoke("v4-telegram-login",{
  body,headers:{Authorization:"Bearer "+session.access_token}
 });
 if(error||data?.success!==true){
  let code=typeof data?.code==="string"?data.code:"";
  const ctx=(error as {context?:unknown}|null)?.context;
  if(ctx instanceof Response){try{const payload=await ctx.clone().json();if(typeof payload?.code==="string")code=payload.code}catch{/* response unavailable */}}
  throw new LoginFailure(/^[A-Z0-9_]{1,80}$/.test(code)?code:ctx instanceof Response?"HTTP_"+ctx.status:"NETWORK_OR_SESSION");
 }
 return data as Result;
}
export function failureCode(e:unknown){return e instanceof LoginFailure?e.message:"NETWORK_OR_SESSION"}

// Announce only that the server-verified status may have changed; never trust an
// identity delivered through a browser event or local storage.
export const telegramIdentityChanged="marketplace-telegram-identity-changed";
export function notifyTelegramIdentityChanged(){window.dispatchEvent(new Event(telegramIdentityChanged))}
export async function readExistingTelegramIdentity():Promise<Identity|null>{
 const {data,error}=await anonymousSupabase.auth.getSession();
 if(error||!data.session?.user.is_anonymous)return null;
 const r=await call({action:"status"},true);
 const identity=r.available?r.identity??null:null;
 return identity&&Date.parse(identity.expires_at)>Date.now()?identity:null;
}
