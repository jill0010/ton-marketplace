// Separate read/notification worker; never handles wallet keys or customer payments.
import {pathToFileURL} from "node:url";
const labels={urgent:"Urgent Freegment operations task / Freegment 紧急待办",assignment:"Freegment assigned task / Freegment 已分配待办"};
export function noticePayload(row){
 if(!Object.hasOwn(labels,row?.kind)||!/^[1-9][0-9]{0,19}$/.test(row.chat_id))throw Error("Invalid notice");
 const prefix=row.template?["en","zh"].map(lang=>{const v=row.template[row.kind+"_"+lang];if(typeof v!=="string"||v.length<10||v.length>160||!v.includes("Freegment")||/[\x00-\x1f\x7f<>@0-9{}\u202a-\u202e\u2066-\u2069]/.test(v)||/(https?:\/\/|www\.|\.[a-z]{2,})/i.test(v))throw Error("Invalid template");return v}).join(" / "):labels[row.kind];
 return {chat_id:row.chat_id,text:prefix+"\nSign in to review / 登录后台核查\nhttps://ton-marketplace-cvj.pages.dev/admin/tasks",link_preview_options:{is_disabled:true}};
}
export async function runOpsBots(env=process.env,fetcher=fetch){
 if(env.V4_OPS_BOT_WORKER_ENABLED!=="true")return {enabled:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)throw Error("Missing configuration");
 const rpc=async(name,args={})=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(args),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("Operations RPC failed");return r.json();
 };
 const tokenOk=t=>/^\d+:[A-Za-z0-9_-]{20,}$/.test(t??"");
 const telegram=async(token,method,body={})=>{
  const res=await fetcher("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  return {status:res.status,body:await res.json()};
 };
 const tokens={internal:env.V4_OPS_INTERNAL_BOT_TOKEN,customer:env.V4_OPS_CUSTOMER_BOT_TOKEN};
 const expected={internal:"nfttzbot",customer:"fgmtbot"},health={};
 for(const kind of ["internal","customer"]){
  let ok=false;try{if(tokenOk(tokens[kind])){const r=await telegram(tokens[kind],"getMe");ok=r.status===200&&r.body?.ok===true&&r.body.result?.is_bot===true&&r.body.result?.username?.toLowerCase()===expected[kind]}}catch{}
  health[kind]=ok;await rpc("v4_ops_bot_health",{p_kind:kind,p_healthy:ok});
 }
 if(!health.internal)return {enabled:true,health,sent:false};
 const row=await rpc("v4_ops_bot_claim");if(!row)return {enabled:true,health,sent:false};
 let result="uncertain",message=null;
 try{
  const payload=noticePayload(row);
  const chat=await telegram(tokens.internal,"getChat",{chat_id:row.chat_id});
  if(chat.status!==200||chat.body?.ok!==true||chat.body.result?.type!=="private"||String(chat.body.result.id)!==row.chat_id)result="failed";
  else if(await rpc("v4_ops_bot_authorize_send",{p_id:row.id,p_lease:row.lease})!==true)result="failed";
  else{
   const res=await telegram(tokens.internal,"sendMessage",payload);
   if(res.status===200&&res.body?.ok===true&&Number.isSafeInteger(res.body.result?.message_id)&&res.body.result.message_id>0){result="sent";message=String(res.body.result.message_id)}
   else if([400,401,403,404,429].includes(res.status)&&res.body?.ok===false)result="failed";
  }
 }catch{}
 if(await rpc("v4_ops_bot_finish",{p_id:row.id,p_lease:row.lease,p_result:result,p_message:message})!==true)throw Error("Notice reconciliation required");
 return {enabled:true,health,sent:result==="sent",result};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await runOpsBots()))}catch{console.error("Freegment operations bot worker unavailable");process.exitCode=1}}
