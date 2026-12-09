// Never fetch the advertiser's URL. It is data passed to fixed provider endpoints.
export type AiResult="clear"|"flagged"|"unavailable";
export type UrlResult="clear"|"unsafe"|"unavailable";
export async function checkAi(title:string,description:string,key:string,request:typeof fetch=fetch,png?:string):Promise<AiResult>{
 if(!key||title.length>80||description.length>180)return "unavailable";
 try{
  const r=await request("https://api.openai.com/v1/moderations",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify({model:"omni-moderation-latest",input:png?[{type:"text",text:title+"\n"+description},{type:"image_url",image_url:{url:"data:image/png;base64,"+png}}]:title+"\n"+description})});
  if(!r.ok)return "unavailable";
  const j=await r.json();if(!Array.isArray(j?.results)||j.results.length!==1||typeof j.results[0]?.flagged!=="boolean")return "unavailable";
  return j.results[0].flagged?"flagged":"clear";
 }catch{return "unavailable"}
}
export async function checkUrl(target:string,key:string,request:typeof fetch=fetch):Promise<UrlResult>{
 if(!key||target.length>1024)return "unavailable";
 try{
  const link=new URL(target);if(link.protocol!=="https:"||link.username||link.password||link.port)return "unavailable";
  const u=new URL("https://webrisk.googleapis.com/v1/uris:search");
  for(const t of ["MALWARE","SOCIAL_ENGINEERING","UNWANTED_SOFTWARE"])u.searchParams.append("threatTypes",t);
  u.searchParams.set("uri",link.href);u.searchParams.set("key",key);
  const r=await request(u,{redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!r.ok)return "unavailable";
  const j=await r.json();if(!j||typeof j!=="object"||Array.isArray(j))return "unavailable";
  if(Object.keys(j).length===0)return "clear";
  const types=j.threat?.threatTypes;
  if(!Array.isArray(types)||!types.length||!types.every((t:unknown)=>typeof t==="string"&&["MALWARE","SOCIAL_ENGINEERING","UNWANTED_SOFTWARE"].includes(t)))return "unavailable";
  if(typeof j.threat.expireTime!=="string"||!(Date.parse(j.threat.expireTime)>Date.now()))return "unavailable";
  return "unsafe";
 }catch{return "unavailable"}
}
