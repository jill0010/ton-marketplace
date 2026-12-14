import {guestNetwork,signGuest} from "../../supabase/functions/_shared/v4-ads-guest.ts";
type Env={ADS_GUEST_EDGE_SECRET?:string;VITE_SUPABASE_PUBLISHABLE_KEY?:string};
const origin="https://freegment.com";
const endpoint="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-ads";
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export async function onRequest({request,env}:{request:Request;env:Env}){
 if(request.method!=="POST"||new URL(request.url).origin!==origin||request.headers.get("origin")!==origin)return json({success:false},403);
 const secret=env.ADS_GUEST_EDGE_SECRET??"",api=env.VITE_SUPABASE_PUBLISHABLE_KEY??"";
 const token=(request.headers.get("authorization")??"").match(/^Bearer ([A-Za-z0-9._-]{20,8192})$/)?.[1];
 // CF-Connecting-IP is supplied by Cloudflare Pages, not forwarded from the browser body.
 const ip=request.headers.get("CF-Connecting-IP")??"";
 if(secret.length<48||!api||!token||!ip)return json({success:false,error:"Guest proxy prerequisites unavailable"},503);
 try{
  const raw=await request.text();if(raw.length>2048)return json({success:false},413);
  const b=JSON.parse(raw);
  if(!b||!["guest-view-start","guest-view-visible","guest-click"].includes(b.action))return json({success:false},400);
  const body=JSON.stringify(b.action==="guest-view-start"?{action:b.action,id:b.id,language:b.language,placement:b.placement}:{action:b.action,receipt:b.receipt});
  const network=await guestNetwork(secret,ip),time=String(Date.now()),signature=await signGuest(secret,network,time,token,body);
  const r=await fetch(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),headers:{"Content-Type":"application/json","Authorization":"Bearer "+token,apikey:api,Origin:origin,"X-Ads-Guest-Network":network,"X-Ads-Guest-Time":time,"X-Ads-Guest-Signature":signature},body});
  const data=await r.json();return json(data,r.status);
 }catch{return json({success:false},503)}
}
