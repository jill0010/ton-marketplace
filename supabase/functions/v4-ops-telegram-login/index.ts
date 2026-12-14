import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {createRemoteJWKSet,jwtVerify} from "npm:jose@6.1.0";
import {base64url,pkceChallenge} from "../v4-telegram-login/pkce.ts";
const origins=new Set(["https://ton-marketplace-cvj.pages.dev","https://freegment.com"]),issuer="https://oauth.telegram.org";
const jwks=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks.json"),{timeoutDuration:8000});
const random=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 if(!origins.has(origin))return new Response("Forbidden",{status:403});
 const redirect=origin+"/telegram-login";
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers});
 const fail=(status:number,code:string)=>reply(status,{success:false,code});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return fail(405,"METHOD_NOT_ALLOWED");
 try{
  const clientId=Deno.env.get("V4_TELEGRAM_CLIENT_ID")??"",clientSecret=Deno.env.get("V4_TELEGRAM_CLIENT_SECRET")??"";
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(Deno.env.get("V4_TELEGRAM_LOGIN_ENABLED")!=="true"||!/^\d+$/.test(clientId)||!clientSecret||!url||!anon||!secret)return fail(503,"LOGIN_DISABLED");
  const authorization=req.headers.get("authorization")??"";
  if(!/^Bearer [A-Za-z0-9._-]+$/.test(authorization)||authorization.length>10000)return fail(401,"SESSION_REQUIRED");
  const raw=await req.text();if(raw.length>8192)return fail(413,"REQUEST_TOO_LARGE");
  const body=JSON.parse(raw);
  if(!["start","finish"].includes(body.action))return fail(400,"INVALID_ACTION");
  const userDb=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const ctx=await userDb.rpc("v4_ops_bot_identity_context");
  if(ctx.error||!ctx.data)return fail(403,"ADMIN_SESSION_REQUIRED");
  const c=ctx.data;const scope={p_actor:c.actor,p_session:c.session,p_wallet:c.wallet,p_revision:c.revision};
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  if(body.action==="start"){
   const state=random(),verifier=random(),nonce=random();
   const r=await db.rpc("v4_ops_bot_oidc_start",{...scope,p_state:state,p_verifier:verifier,p_nonce:nonce});
   if(r.error||r.data!==true)return fail(403,"ADMIN_TELEGRAM_NOT_READY");
   const target=new URL(issuer+"/auth");target.search=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:"code",scope:"openid profile",state,nonce,code_challenge:await pkceChallenge(verifier),code_challenge_method:"S256"}).toString();
   return reply(200,{success:true,url:target.href});
  }
  if(typeof body.state!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(body.state)||typeof body.code!=="string"||!body.code||body.code.length>4096)return fail(400,"INVALID_CALLBACK");
  const r=await db.rpc("v4_ops_bot_oidc_claim",{...scope,p_state:body.state});
  if(r.error||!Array.isArray(r.data)||r.data.length!==1)return fail(403,"CHALLENGE_EXPIRED_OR_USED");
  const challenge=r.data[0];
  const res=await fetch(issuer+"/token",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Content-Type":"application/x-www-form-urlencoded","Authorization":"Basic "+btoa(clientId+":"+clientSecret)},body:new URLSearchParams({grant_type:"authorization_code",code:body.code,redirect_uri:redirect,client_id:clientId,code_verifier:challenge.verifier})});
  if(!res.ok)return fail(502,"TELEGRAM_TOKEN_REJECTED");
  const data=await res.json();if(typeof data.id_token!=="string"||data.id_token.length>32768)return fail(400,"INVALID_ID_TOKEN");
  const {payload}=await jwtVerify(data.id_token,jwks,{issuer,audience:clientId,algorithms:["RS256"],requiredClaims:["sub","iat","exp","nonce"],maxTokenAge:"5m",clockTolerance:10});
  if(payload.nonce!==challenge.nonce||typeof payload.sub!=="string"||!payload.sub||payload.sub.length>128)return fail(403,"IDENTITY_CLAIMS_INVALID");
  const id=typeof payload.id==="number"&&Number.isSafeInteger(payload.id)?String(payload.id):typeof payload.id==="string"?payload.id:"";
  if(!/^[1-9][0-9]{0,19}$/.test(id))return fail(403,"TELEGRAM_ID_MISSING");
  const username=typeof payload.preferred_username==="string"&&/^[A-Za-z0-9_]{1,32}$/.test(payload.preferred_username)?payload.preferred_username:null;
  // Revalidate the actual user bearer after the external exchange, including live MFA/proof/revision.
  const again=await userDb.rpc("v4_ops_bot_identity_context");
  if(again.error||!again.data||again.data.actor!==c.actor||again.data.session!==c.session||again.data.wallet!==c.wallet||again.data.revision!==c.revision)return fail(403,"ADMIN_SESSION_CHANGED");
  const done=await db.rpc("v4_ops_bot_oidc_finish",{...scope,p_state:body.state,p_id:id,p_username:username});
  if(done.error||done.data!==true)return fail(403,"TELEGRAM_ID_NOT_AUTHORIZED");
  return reply(200,{success:true});
 }catch{return fail(400,"ADMIN_TELEGRAM_LOGIN_FAILED")}
});
