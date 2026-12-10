import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {checkAi,checkUrl} from "../_shared/v4-ads-external-policy.ts";
import {reviewAdMedia} from "../_shared/v4-ads-image-policy.ts";
async function equal(a:string,b:string){const enc=new TextEncoder();const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",enc.encode(a)),crypto.subtle.digest("SHA-256",enc.encode(b))]);let diff=0;const xx=new Uint8Array(x),yy=new Uint8Array(y);for(let i=0;i<xx.length;i++)diff|=xx[i]^yy[i];return diff===0;}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 if(req.method!=="POST")return reply(405,{success:false});
 const token=Deno.env.get("V4_ADS_MODERATION_WORKER_TOKEN")??"",given=req.headers.get("x-v4-ads-moderation-token")??"";
 if(token.length<48||given.length>256||!await equal(token,given))return reply(403,{success:false});
 if(Deno.env.get("V4_ADS_MODERATION_WORKER_ENABLED")!=="true")return reply(503,{success:false});
 try{
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const expired=await db.rpc("ads_expire_account_penalties",{p_limit:50});if(expired.error)throw Error("Penalty expiry failed");
  const local=await db.rpc("ads_recheck_moderation",{p_limit:50});if(local.error)throw Error("Local recheck failed");
  const aiKey=Deno.env.get("V4_ADS_OPENAI_API_KEY")??"",urlKey=Deno.env.get("V4_ADS_WEB_RISK_API_KEY")??"";
  const urlOnly=Deno.env.get("V4_ADS_LOCAL_OFFICIAL_MODE")==="true";
  const providersReady=!!aiKey&&!!urlKey&&!urlOnly;
  if(!urlKey||!aiKey&&!urlOnly)return reply(200,{success:true,local:local.data,external:0,providersReady:false,urlOnly,mayBroadcast:false});
  const claim=await db.rpc("ads_claim_external_review");if(claim.error)throw Error("Claim failed");
  const c=claim.data;if(!c)return reply(200,{success:true,local:local.data,external:0,providersReady,urlOnly,mayBroadcast:false});
  if(typeof c.lease!=="string"||typeof c.title!=="string"||typeof c.description!=="string"||typeof c.target_url!=="string")throw Error("Invalid claim");
  const png=typeof c.image_png==="string"?c.image_png:null;
  const [link,ai]=await Promise.all([checkUrl(c.target_url,urlKey),urlOnly?Promise.resolve("unavailable" as const):png?reviewAdMedia(png,c.title,c.description,Deno.env.get("V4_ADS_CSAM_API_KEY")??"",aiKey):checkAi(c.title,c.description,aiKey)]);
  const finish=png?await db.rpc("ads_finish_image_review",{p_lease:c.lease,p_ai:ai,p_url:link,p_image:ai}):await db.rpc("ads_finish_external_review",{p_lease:c.lease,p_ai:ai,p_url:link});if(finish.error)throw Error("Finish failed");
  return reply(200,{success:true,local:local.data,external:finish.data===true?1:0,providersReady,urlOnly,mayBroadcast:false});
 }catch{return reply(500,{success:false,mayBroadcast:false})}
});
