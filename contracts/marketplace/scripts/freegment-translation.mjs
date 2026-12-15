import {pathToFileURL} from "node:url";
import {runCloudflareTranslation} from "./freegment-translation-cloudflare.mjs";
const langs={en:"en",zh:"zh-Hans","zh-TW":"zh-Hant",ru:"ru",ar:"ar",ja:"ja",fr:"fr",es:"es"};
export async function runTranslation(env=process.env,fetcher=fetch){
 if(env.V4_TRANSLATION_WORKER_ENABLED!=="true")return {enabled:false};
 if(env.V4_TRANSLATION_PROVIDER==="cloudflare_free")return runCloudflareTranslation(env,fetcher);
 if(env.V4_TRANSLATION_PROVIDER&&env.V4_TRANSLATION_PROVIDER!=="azure_f0")return {enabled:true,verified:false};
 const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:key,V4_AZURE_RESOURCE_ID:rid,V4_AZURE_ARM_TOKEN:arm,V4_AZURE_TRANSLATOR_KEY:azure,V4_AZURE_RESOURCE_REGION:region}=env;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key||!arm||!azure||!region||!/^\/subscriptions\/[0-9a-f-]{36}\/resourceGroups\/[A-Za-z0-9_.()-]+\/providers\/Microsoft\.CognitiveServices\/accounts\/[a-z0-9-]{2,64}$/i.test(rid??""))return {enabled:true,verified:false};
 const name=rid.split("/").at(-1).toLowerCase();
 const resp=await fetcher("https://management.azure.com"+rid+"?api-version=2024-10-01",{headers:{Authorization:"Bearer "+arm},redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!resp.ok)return {enabled:true,verified:false};
 const resource=await resp.json();
 if(resource.id?.toLowerCase()!==rid.toLowerCase()||resource.kind!=="TextTranslation"||resource.sku?.name!=="F0"||resource.properties?.provisioningState!=="Succeeded"||resource.properties?.customSubDomainName?.toLowerCase()!==name||resource.location?.toLowerCase()!==region.toLowerCase())return {enabled:true,verified:false};
 const rpc=async(fn,body={})=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+fn,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Translation RPC failed");return r.json();
 };
 await rpc("ads_queue_reviewed_copy");
 const job=await rpc("v4_translation_claim");if(!job)return {enabled:true,verified:true,claimed:false};
 let title=null,description=null,failed=true;
 try{
  if(!Object.hasOwn(langs,job.lang)||typeof job.title!=="string"||typeof job.description!=="string"||job.title.length>80||job.description.length>180)throw Error("Invalid job");
  const texts=[{Text:job.title},...(job.description?[{Text:job.description}]:[])];
  const endpoint="https://"+name+".cognitiveservices.azure.com/translator/text/v3.0/translate?api-version=3.0&to="+encodeURIComponent(langs[job.lang]);
  const result=await fetcher(endpoint,{method:"POST",redirect:"error",headers:{"Ocp-Apim-Subscription-Key":azure,"Ocp-Apim-Subscription-Region":region,"Content-Type":"application/json"},body:JSON.stringify(texts),signal:AbortSignal.timeout(15000)});
  if(!result.ok)throw Error("Translation unavailable");
  const data=await result.json();
  if(!Array.isArray(data)||data.length!==texts.length||data.some(x=>x.translations?.length!==1||x.translations[0].to!==langs[job.lang]||typeof x.translations[0].text!=="string"))throw Error("Invalid response");
  title=data[0].translations[0].text;description=job.description?data[1].translations[0].text:"";failed=false;
 }catch{/* No retry or paid fallback. Quota remains reserved. */}
 if(await rpc("v4_translation_finish",{p_id:job.id,p_lease:job.lease,p_title:title,p_description:description,p_failed:failed})!==true)throw Error("Translation reconciliation required");
 return {enabled:true,verified:true,claimed:true,received:!failed};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await runTranslation()))}catch{console.error("Translation worker unavailable");process.exitCode=1}}
