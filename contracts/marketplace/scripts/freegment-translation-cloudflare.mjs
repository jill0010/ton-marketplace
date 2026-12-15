import {execFileSync} from "node:child_process";
const codes={en:"en",zh:"zh","zh-TW":"zh",ru:"ru",ar:"ar",ja:"ja",fr:"fr",es:"es"};
// Prefer a verified source; never interpret an advertiser's target languages as source.
// Script detection plus conservative Latin function-word scoring. Ambiguous text goes to manual review.
export function detectSource(text){
 const c=String(text).normalize("NFC");
 const scripts=[["ja",/[\p{Script=Hiragana}\p{Script=Katakana}]/u],["ru",/\p{Script=Cyrillic}/u],["ar",/\p{Script=Arabic}/u]];
 const found=scripts.filter(([,r])=>r.test(c));
 if(found.length>1)return null;
 if(found.length===1)return found[0][0];
 if(/\p{Script=Han}/u.test(c))return "zh";
 const words=c.toLowerCase().match(/\p{Script=Latin}+/gu)??[];
 const vocab={en:"the and our your with welcome shop gifts discover explore collection buy now marketplace beautiful free shipping new special today",fr:"le la les des une notre votre avec bienvenue cadeaux découvrez explorez collection acheter maintenant livraison gratuit aujourd'hui marché",es:"el los las una nuestro nuestra con bienvenido regalos descubre explora colección comprar ahora envío gratis hoy mercado"};
 const scores=Object.entries(vocab).map(([lang,v])=>[lang,words.filter(w=>v.split(" ").includes(w)).length]).sort((a,b)=>b[1]-a[1]);
 return scores[0][1]>=2&&scores[0][1]>scores[1][1]?scores[0][0]:null;
}
function convertChinese(text,target){return execFileSync("/usr/bin/opencc",["-c",target==="zh-TW"?"s2t.json":"t2s.json"],{input:text,encoding:"utf8",timeout:3000,maxBuffer:16384}).trim()}
function safe(text){return typeof text==="string"&&text.length<=260&&!/[\p{Cc}<>@0-9{}+%$€£¥\u202a-\u202e\u2066-\u2069]/u.test(text)&&!/(https?:\/\/|www\.|\.[a-z]{2,}|Telegram|Premium|TON|GRAM|USDT|USDC|Freegment|NFT|Plush Pepe|Durov|Precious Peach|mnemonic|password|private key|seed phrase|token)/i.test(text)}
// All account-level active subscriptions must be free, with no paid, contract or unknown Workers plan.
// The explicit dashboard confirmation is also required; this is not a guarantee against concurrent external plan changes.
export function freeSubscriptions(data){
 if(data?.success!==true||!Array.isArray(data.result)||data.result_info?.total_pages>1||data.result_info?.total_count>data.result.length)return false;
 return data.result.every(s=>{
  if(!s||typeof s.state!=="string")return false;
  if(["Cancelled","Expired","Failed"].includes(s.state))return true;
  if(!["Trial","Provisioned","Paid"].includes(s.state)||typeof s.price!=="number"||s.price!==0||!s.rate_plan||typeof s.rate_plan.id!=="string"||!s.rate_plan.id||s.rate_plan.is_contract===true||s.rate_plan.externally_managed===true)return false;
  const id=s.rate_plan.id.toUpperCase(),name=String(s.rate_plan.public_name??"").toUpperCase();
  if(/WORKERS|AI GATEWAY|WORKERS AI/.test(id+" "+name))return id==="WORKERS_FREE"||id==="FREE"&&name==="WORKERS FREE";
  return true;
 });
}
export async function runCloudflareTranslation(env,fetcher=fetch,convert=convertChinese){
 const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:key,V4_CF_ACCOUNT_ID:account,V4_CF_AI_TOKEN:token,V4_CF_BILLING_READ_TOKEN:billing}=env;
 if(env.V4_CF_FREE_CONFIRMED!=="true"||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key||!/^[a-f0-9]{32}$/i.test(account??"")||!token||!billing)return {enabled:true,verified:false,reason:"configuration"};
 const root="https://api.cloudflare.com/client/v4/accounts/"+account;
 try{
  const r=await fetcher(root+"/subscriptions",{headers:{Authorization:"Bearer "+billing},redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!r.ok||!freeSubscriptions(await r.json()))return {enabled:true,verified:false,reason:"free_plan_unverified"};
 }catch{return {enabled:true,verified:false,reason:"free_plan_unverified"}}
 const rpc=async(fn,body={})=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+fn,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Translation RPC failed");return r.json();
 };
 await rpc("ads_queue_reviewed_copy");
 const job=await rpc("v4_translation_claim_cloudflare");if(!job)return {enabled:true,verified:true,claimed:false};
 let title=null,description=null,failed=true,neurons=0;
 try{
  if(!Object.hasOwn(codes,job.lang)||!safe(job.title)||!safe(job.description)||job.title.length>80||job.description.length>180)throw Error("Invalid job");
  const source=detectSource(job.title+" "+job.description);if(!source)throw Error("Ambiguous source");
  const target=codes[job.lang];
  async function translate(text){
   if(!text)return "";
   let value=text;
   if(source!==target){
    const r=await fetcher(root+"/ai/run/@cf/meta/m2m100-1.2b",{method:"POST",redirect:"error",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({text,source_lang:source,target_lang:target}),signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw Error("Translation unavailable");
    const data=await r.json(),n=data?.result?.usage?.neurons;
    if(data?.success!==true||typeof data.result?.translated_text!=="string"||!data.result.translated_text.trim()||typeof n!=="number"||!Number.isFinite(n)||n<0)throw Error("Invalid response");
    neurons+=n;value=data.result.translated_text.trim();
   }
   if(target==="zh")value=convert(value,job.lang);
   if(!value||value.length>500||/[\p{Cc}<>]/u.test(value))throw Error("Invalid text");
   return value;
  }
  title=await translate(job.title);description=await translate(job.description);failed=false;
 }catch{/* No retry, paid fallback, or release of reservations. Existing manual review remains available. */}
 if(await rpc("v4_translation_finish",{p_id:job.id,p_lease:job.lease,p_title:failed?null:title,p_description:failed?null:description,p_failed:failed})!==true)throw Error("Translation reconciliation required");
 return {enabled:true,verified:true,claimed:true,received:!failed,neurons};
}
