import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {createRemoteJWKSet,jwtVerify} from "npm:jose@6.1.0";
const origin="https://ton-marketplace-cvj.pages.dev", redirect=origin+"/telegram-login";
const issuer="https://oauth.telegram.org";
const jwks=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks.json"),{timeoutDuration:8000});
const random=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));
function base64url(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes)).replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"")}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.headers.get("origin")!==origin)return new Response("Forbidden",{status:403});
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{success:false});
 try{
  const clientId=Deno.env.get("V4_TELEGRAM_CLIENT_ID")??"",clientSecret=Deno.env.get("V4_TELEGRAM_CLIENT_SECRET")??"";
  if(Deno.env.get("V4_TELEGRAM_LOGIN_ENABLED")!=="true"||!/^\d+$/.test(clientId)||!clientSecret)return reply(200,{success:true,available:false});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const token=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
  if(!token)return reply(401,{success:false});
  const [user,claims]=await Promise.all([db.auth.getUser(token),db.auth.getClaims(token)]);
  const actor=user.data.user?.id,session=claims.data?.claims.session_id;
  if(user.error||claims.error||!user.data.user?.is_anonymous||!actor||claims.data?.claims.sub!==actor||typeof session!=="string"||!uuid.test(session))return reply(401,{success:false});
  const raw=await req.text();if(raw.length>8192)return reply(413,{success:false});
  const body=JSON.parse(raw),scope={p_actor:actor,p_session:session};
  if(body.action==="status"){
   const r=await db.from("v4_telegram_identities").select("telegram_id,username,display_name,verified_at,expires_at").eq("session_id",session).eq("actor",actor).gt("expires_at",new Date().toISOString()).maybeSingle();
   if(r.error)throw Error("Status unavailable");
   return reply(200,{success:true,available:true,identity:r.data});
  }
  if(body.action==="logout"){
   const r=await db.rpc("v4_telegram_login_logout",scope);if(r.error)throw Error("Logout unavailable");
   return reply(200,{success:true,available:true});
  }
  if(body.action==="start"){
   const state=random(),verifier=random(),nonce=random();
   const challenge=base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
   const r=await db.rpc("v4_telegram_login_start",{...scope,p_state:state,p_verifier:verifier,p_nonce:nonce});
   if(r.error||r.data!==true)return reply(429,{success:false,error:"Login request unavailable; retry later"});
   const target=new URL(issuer+"/auth");target.search=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:"code",scope:"openid profile",state,nonce,code_challenge:challenge,code_challenge_method:"S256"}).toString();
   return reply(200,{success:true,available:true,url:target.href});
  }
  if(body.action==="finish"){
   if(typeof body.state!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(body.state)||typeof body.code!=="string"||!body.code||body.code.length>4096)return reply(400,{success:false});
   const r=await db.rpc("v4_telegram_login_claim",{...scope,p_state:body.state});
   if(r.error||!Array.isArray(r.data)||r.data.length!==1)return reply(403,{success:false,error:"Login expired or already used"});
   const challenge=r.data[0];
   const res=await fetch(issuer+"/token",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Content-Type":"application/x-www-form-urlencoded","Authorization":"Basic "+btoa(clientId+":"+clientSecret)},body:new URLSearchParams({grant_type:"authorization_code",code:body.code,redirect_uri:redirect,client_id:clientId,code_verifier:challenge.verifier})});
   if(!res.ok)throw Error("Token exchange rejected");
   const data=await res.json();if(typeof data.id_token!=="string"||data.id_token.length>32768)throw Error("Invalid token");
   const {payload}=await jwtVerify(data.id_token,jwks,{issuer,audience:clientId,algorithms:["RS256"],requiredClaims:["sub","iat","exp","nonce"],maxTokenAge:"5m",clockTolerance:10});
   if(payload.nonce!==challenge.nonce||typeof payload.sub!=="string"||payload.sub.length>128)throw Error("Invalid identity");
   const id=typeof payload.id==="number"&&Number.isSafeInteger(payload.id)?String(payload.id):typeof payload.id==="string"?payload.id:"";
   if(!/^[1-9][0-9]{0,19}$/.test(id))throw Error("Missing Telegram ID");
   const username=typeof payload.preferred_username==="string"&&/^[A-Za-z0-9_]{1,32}$/.test(payload.preferred_username)?payload.preferred_username:null;
   const name=typeof payload.name==="string"?payload.name.slice(0,200):null;
   const done=await db.rpc("v4_telegram_login_finish",{...scope,p_state:body.state,p_id:id,p_subject:payload.sub,p_username:username,p_name:name});
   if(done.error||done.data!==true)throw Error("Login no longer valid");
   return reply(200,{success:true,available:true});
  }
  return reply(400,{success:false});
 }catch{return reply(400,{success:false,error:"Telegram login could not be confirmed. Start again."})}
});
