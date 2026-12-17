import {assetManagement} from "./assets.mjs";
import {validWalletRequest,walletAction} from "./wallet.mjs";
import {customerBotId,miniAppOrigin,miniAppPages,verifyMiniApp} from "./verify.mjs";
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","Pragma":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Vary":"Origin","Access-Control-Allow-Origin":miniAppOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type, apikey","Access-Control-Max-Age":"300"};
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers});
const discoveryPages=new Set(["marketplace","auctions"]);
const categories=new Set(["all","username","number","gift"]);
const browseCategories=new Set(["username","number","gift","offchain"]);
const browseSorts=new Set(["popular","price_asc","price_desc","newest","ending"]);
const itemSources=new Set(["product","auction","offchain","order"]);
const detailOps=new Set(["read","precheck","watch_on","watch_off"]);
const detailStates=new Set(["available","reserved","self","missing","order","closed"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const chatId=/^-[1-9][0-9]{0,19}$/;
const languages=new Set(["en","zh","zh-TW","ru","es","ja","fr","ar"]);
const supportChoices={trade:["order","delivery","refund","other"],premium:["payment","delivery","other"],ads:["deposit","review","display","other"],account:["login","identity","assets","other"],other:["general"]};
const supportCategory=k=>typeof k==="string"&&Object.hasOwn(supportChoices,k);
const supportIssue=(k,i)=>supportCategory(k)&&supportChoices[k].includes(i);
const safeSupportReply=s=>typeof s==="string"&&s.length<=300&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]|https?:\/\/|www\.|t\.me\//iu.test(s);
async function boundedJson(request){
 const size=Number(request.headers.get("content-length")??"0");if(!Number.isFinite(size)||size>16384||!request.body)throw Error("size");
 const reader=request.body.getReader();let total=0;const decoder=new TextDecoder("utf-8",{fatal:true});let s="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>16384){await reader.cancel();throw Error("size")}s+=decoder.decode(value,{stream:true})}s+=decoder.decode()}finally{reader.releaseLock()}
 return JSON.parse(s);
}
// Exact request shape; a wallet is accepted only for cryptographic proof, never reads.
/** @param {Request} request @param {Record<string,string|undefined>} env @param {typeof fetch} fetcher @param {()=>number} now @param {null|((input:Record<string,unknown>,now:number)=>Promise<{wallet:string,payload:string,timestamp:number}>)} verifyProof @param {null|((event:string)=>void)} observe */
export async function handleMiniApp(request,env,fetcher=fetch,now=()=>Math.floor(Date.now()/1000),verifyProof=null,observe=null){
 if(request.headers.get("origin")!==miniAppOrigin)return new Response(null,{status:403,headers:{"Cache-Control":"no-store","Vary":"Origin"}});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST")return json({error:"method"},405);
 if(new URL(request.url).search||!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")??""))return json({error:"request"},400);
 let body;try{body=await boundedJson(request)}catch{return json({error:"request"},400)}
 if(!body||Array.isArray(body)||typeof body!=="object"||(Object.keys(body).length!==3&&!(Object.keys(body).length===4&&(Object.hasOwn(body,"filters")||Object.hasOwn(body,"catalog")||Object.hasOwn(body,"action")||Object.hasOwn(body,"account")||Object.hasOwn(body,"wallet")||Object.hasOwn(body,"assetManagement")||Object.hasOwn(body,"subscriptions")||Object.hasOwn(body,"support")||Object.hasOwn(body,"experience")||Object.hasOwn(body,"invite")||Object.hasOwn(body,"launch"))))||!Object.hasOwn(body,"initData")||!Object.hasOwn(body,"page")||!Object.hasOwn(body,"offset")||typeof body.initData!=="string"||!miniAppPages.includes(body.page)||!Number.isInteger(body.offset)||body.offset<0||body.offset>180||body.offset%20!==0)return json({error:"request"},400);
 const filters=body.filters;
 const filtered=Object.hasOwn(body,"filters");
 if(filtered&&(!discoveryPages.has(body.page)||!filters||Array.isArray(filters)||typeof filters!=="object"||Object.keys(filters).length!==2||!Object.hasOwn(filters,"query")||!Object.hasOwn(filters,"category")||typeof filters.query!=="string"||Array.from(filters.query).length>100||filters.query!==filters.query.trim()||/[\u0000-\u001f\u007f-\u009f]/u.test(filters.query)||!categories.has(filters.category)))return json({error:"request"},400);
 const browsing=Object.hasOwn(body,"catalog"),catalog=body.catalog;
 if(browsing&&(body.page!=="marketplace"||!catalog||Array.isArray(catalog)||typeof catalog!=="object"||Object.keys(catalog).length!==4||!["category","query","listing","sort"].every(k=>Object.hasOwn(catalog,k))||!browseCategories.has(catalog.category)||typeof catalog.query!=="string"||Array.from(catalog.query).length>100||catalog.query!==catalog.query.trim()||/[\u0000-\u001f\u007f-\u009f]/u.test(catalog.query)||!browseSorts.has(catalog.sort)||(catalog.category==="offchain"?(!["all","channel","supergroup"].includes(catalog.listing)||catalog.sort==="ending"):!["all","fixed","auction"].includes(catalog.listing))))return json({error:"request"},400);
 const detailing=Object.hasOwn(body,"action"),action=body.action;
 if(detailing&&(!action||Array.isArray(action)||typeof action!=="object"||Object.keys(action).length!==3||!["kind","source","item"].every(k=>Object.hasOwn(action,k))||!detailOps.has(action.kind)||!itemSources.has(action.source)||typeof action.item!=="string"||!(action.source==="offchain"?chatId:uuid).test(action.item)||body.offset!==0||!["marketplace","auctions","orders"].includes(body.page)||(body.page==="orders")!==(action.source==="order")||(body.page==="auctions"&&action.source!=="auction")||(action.source==="order"&&action.kind!=="read")||(["watch_on","watch_off"].includes(action.kind)&&!["product","auction"].includes(action.source))))return json({error:"request"},400);
 const accounting=Object.hasOwn(body,"account"),account=body.account;
 if(accounting&&(!account||Array.isArray(account)||typeof account!=="object"||Object.keys(account).length!==2||!Object.hasOwn(account,"view")||!Object.hasOwn(account,"item")||!["summary","earnings","asset"].includes(account.view)||body.offset!==0||(account.view==="asset"?(!["assets","store"].includes(body.page)||typeof account.item!=="string"||!chatId.test(account.item)):account.item!==null)))return json({error:"request"},400);
 const walleting=Object.hasOwn(body,"wallet");
 if(walleting&&(body.offset!==0||!validWalletRequest(body.wallet)))return json({error:"request"},400);
 const managing=Object.hasOwn(body,"assetManagement");
 if(managing&&(body.page!=="assets"||body.offset!==0||body.assetManagement!=="read"))return json({error:"request"},400);
 const subscribing=Object.hasOwn(body,"subscriptions"),subscription=body.subscriptions;
 if(subscribing&&(!subscription||Array.isArray(subscription)||typeof subscription!=="object"||Object.keys(subscription).length!==2||!["action","item"].every(k=>Object.hasOwn(subscription,k))||!["status","read","enable","disable","remove"].includes(subscription.action)||(["status","read"].includes(subscription.action)?subscription.item!==null:typeof subscription.item!=="string"||!uuid.test(subscription.item))||body.offset!==0))return json({error:"request"},400);
 const supporting=Object.hasOwn(body,"support"),support=body.support;
 if(supporting&&(!support||Array.isArray(support)||typeof support!=="object"||Object.keys(support).length!==3||!["action","category","issue"].every(k=>Object.hasOwn(support,k))||!["status","read","submit"].includes(support.action)||(support.action==="submit"?!supportIssue(support.category,support.issue):(support.category!==null||support.issue!==null))||body.offset!==0))return json({error:"request"},400);
 const experiencing=Object.hasOwn(body,"experience"),experience=body.experience;
 if(experiencing&&(!experience||Array.isArray(experience)||typeof experience!=="object"||Object.keys(experience).length!==2||!["action","value"].every(k=>Object.hasOwn(experience,k))||!["language_read","language_set","share_check"].includes(experience.action)||(experience.action==="language_read"?experience.value!==null:experience.action==="language_set"?!languages.has(experience.value):body.page!=="marketplace"||typeof experience.value!=="string"||!uuid.test(experience.value))||body.offset!==0))return json({error:"request"},400);
 const inviting=Object.hasOwn(body,"invite");
 if(inviting&&(body.invite!=="read"||body.offset!==0))return json({error:"request"},400);
 const launching=Object.hasOwn(body,"launch");
 if(launching&&(body.launch!=="read"||body.page!=="marketplace"||body.offset!==0))return json({error:"request"},400);
 const identity=await verifyMiniApp(body.initData,customerBotId,env.V4_OPS_CUSTOMER_BOT_TOKEN,now());
 if(!identity)return json({error:"identity"},401);
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)return json({error:"unavailable"},503);
 // Count only an actual successful, identity-verified server response. No raw
 // request, user, link, proof, message, or result is passed to the observer.
 const observedJson=(x,status=200)=>{
  const response=json(x,status);
  if(status===200&&observe&&identity.expiresAt>now()){
   const event=inviting?(x.invite===null?"invite_unavailable":"invite_eligible"):
    experiencing?(experience.action==="share_check"?(x.shareable===true?"share_eligible":"share_unavailable"):"language"):
    supporting?"support":subscribing?"subscriptions":managing?"linked_assets":walleting?"wallet":
    accounting?"account":detailing?(action.kind==="precheck"?"listing_check":action.kind==="read"?"detail":"subscriptions"):
    (browsing&&catalog.query||filtered&&filters.query)?"search":browsing||filtered?"browse":"page_read";
   try{observe(event)}catch{/* Best-effort metrics must not change business responses. */}
  }
  return response;
 };
 try{
  if(launching){
   // Only the signed initData value can choose a launch target. The URL, request
   // and unverified SDK fields cannot select a product, version or permission.
   const parameter=identity.startParam;
   const match=typeof parameter==="string"?/^p_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_v([1-9][0-9]{0,9})$/.exec(parameter):null;
   if(!match)return json({launch:null,expiresAt:identity.expiresAt});
   const response=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app_launch",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify({p_id:identity.id,p_item:match[1],p_version:match[2],p_expires:identity.expiresAt}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)return json({error:"unavailable"},503);
   const result=await response.json();
   if(identity.expiresAt<=now()||result?.rejected===true)return json({error:"identity"},401);
   if(result?.disabled===true||result?.denied===true)return json({error:"page_disabled"},403);
   if(result?.limited===true)return json({error:"rate"},429);
   if(result?.ready!==true||!Object.hasOwn(result,"launch"))return json({error:"unavailable"},503);
   const x=result.launch;
   if(x===null)return json({launch:null,expiresAt:identity.expiresAt});
   if(!x||x.id!==match[1]||x.version!==match[2]||x.status!=="listed"||!["username","number","phone_number","gift"].includes(x.category)||typeof x.name!=="string"||x.name.length<1||x.name.length>256||typeof x.amount!=="string"||!/^\d{1,20}(?:\.\d{1,9})?$/.test(x.amount)||!/[1-9]/.test(x.amount)||typeof x.updated!=="string"||!Number.isFinite(Date.parse(x.updated)))return json({error:"unavailable"},503);
   // Launch preview is a distinct read-only surface. Do not count it as a
   // normal detail/share or infer that a customer has shared or purchased.
   return json({launch:{id:x.id,version:x.version,name:x.name,category:x.category,status:x.status,amount:x.amount,updated:x.updated},expiresAt:identity.expiresAt});
  }
  if(inviting){
   const response=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app_invite",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify({p_id:identity.id,p_page:body.page,p_expires:identity.expiresAt}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)return observedJson({error:"unavailable"},503);
   const result=await response.json(),current=now();
   if(identity.expiresAt<=current||result?.rejected===true)return observedJson({error:"identity"},401);
   if(result?.disabled===true)return observedJson({error:"disabled"},503);
   if(result?.denied===true)return observedJson({error:"page_disabled"},403);
   if(result?.limited===true)return observedJson({error:"rate"},429);
   if(result?.ready!==true||!Object.hasOwn(result,"invite"))return observedJson({error:"unavailable"},503);
   const x=result.invite;
   if(x===null)return observedJson({invite:null,expiresAt:identity.expiresAt});
   if(!x||typeof x.code!=="string"||!/^[a-f0-9]{32}$/.test(x.code)||typeof x.captured!=="string"||!/^(0|[1-9][0-9]{0,18})$/.test(x.captured)||!Number.isSafeInteger(x.validUntil)||x.validUntil<=current||x.validUntil>identity.expiresAt||x.validUntil>current+30)return observedJson({error:"unavailable"},503);
   return observedJson({invite:{code:x.code,captured:x.captured,validUntil:x.validUntil},expiresAt:identity.expiresAt});
  }
  if(experiencing){
   const response=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app_experience",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify({p_id:identity.id,p_page:body.page,p_action:experience.action,p_value:experience.value,p_expires:identity.expiresAt}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)return observedJson({error:"unavailable"},503);
   const result=await response.json();
   if(identity.expiresAt<=now()||result?.rejected===true)return observedJson({error:"identity"},401);
   if(result?.disabled===true)return observedJson({error:"disabled"},503);
   if(result?.denied===true)return observedJson({error:"page_disabled"},403);
   if(result?.limited===true)return observedJson({error:"rate"},429);
   if(result?.ready!==true)return observedJson({error:"unavailable"},503);
   if(experience.action==="share_check"){
    if(typeof result.shareable!=="boolean")return observedJson({error:"unavailable"},503);
    return observedJson({experience,shareable:result.shareable,expiresAt:identity.expiresAt});
   }
   if(!languages.has(result.language)||(experience.action==="language_set"&&result.language!==experience.value))return observedJson({error:"unavailable"},503);
   return observedJson({experience,language:result.language,expiresAt:identity.expiresAt});
  }
  if(supporting){
   const response=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app_support",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify({p_id:identity.id,p_page:body.page,p_action:support.action,p_category:support.category,p_issue:support.issue,p_expires:identity.expiresAt}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)return observedJson({error:"unavailable"},503);
   const result=await response.json();
   if(identity.expiresAt<=now()||result?.rejected===true)return observedJson({error:"identity"},401);
   if(result?.disabled===true)return observedJson({error:"disabled"},503);
   if(result?.denied===true)return observedJson({error:"page_disabled"},403);
   if(result?.limited===true)return observedJson({error:"rate"},429);
   if(result?.ready!==true||!Object.hasOwn(result,"ticket")||(support.action==="status"&&result.ticket!==null)||(support.action==="submit"&&result.ticket===null))return observedJson({error:"unavailable"},503);
   const x=result.ticket;
   if(x!==null&&(!x||typeof x.id!=="string"||!uuid.test(x.id)||!supportCategory(x.category)||(x.issue!==null&&!supportIssue(x.category,x.issue))||!["open","claimed","reviewed"].includes(x.state)))return observedJson({error:"unavailable"},503);
   return observedJson({support,ticket:x===null?null:{id:x.id,category:x.category,issue:x.issue,state:x.state,response:safeSupportReply(x.response)?x.response:null},expiresAt:identity.expiresAt});
  }
  if(subscribing){
   const response=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app_subscriptions",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify({p_id:identity.id,p_page:body.page,p_action:subscription.action,p_item:subscription.item,p_expires:identity.expiresAt}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)return observedJson({error:"unavailable"},503);
   const result=await response.json();
   if(identity.expiresAt<=now()||result?.rejected===true)return observedJson({error:"identity"},401);
   if(result?.disabled===true)return observedJson({error:"disabled"},503);
   if(result?.denied===true)return observedJson({error:"page_disabled"},403);
   if(result?.limited===true)return observedJson({error:"rate"},429);
   const read=["status","read"].includes(subscription.action);
   if(result?.ready!==true||!Array.isArray(result.items)||result.items.length>10||(subscription.action==="status"&&result.items.length!==0)||(read?result.changed!==null:typeof result.changed!=="boolean"))return observedJson({error:"unavailable"},503);
   const items=result.items.map(x=>{
    if(!x||typeof x.watch!=="string"||!uuid.test(x.watch)||typeof x.name!=="string"||x.name.length<1||x.name.length>256||typeof x.enabled!=="boolean")throw Error("subscription");
    return {watch:x.watch,name:x.name,enabled:x.enabled};
   });
   if(new Set(items.map(x=>x.watch)).size!==items.length)return observedJson({error:"unavailable"},503);
   return observedJson({subscription,items,changed:result.changed,expiresAt:identity.expiresAt});
  }
  if(managing){
   const rpc=async args=>{
    const response=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app_assets",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify(args),signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error("Unavailable");return response.json();
   };
   const result=await assetManagement(body,identity,{rpc,now});return observedJson(result.body,result.status);
  }
  if(walleting){
   const rpc=async args=>{
    const response=await fetcher(url+"/rest/v1/rpc/v4_ops_customer_mini_app_wallet",{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify(args),signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error("Unavailable");return response.json();
   };
   const result=await walletAction(body,identity,{rpc,now,verifyProof});return observedJson(result.body,result.status);
  }
  // Verify identity before any DB work. Release mode/allowlist is enforced within
  // this same RPC; obsolete Edge env flags cannot accidentally open the trial.
  const offchainEnabled=env.V4_OFFCHAIN_CATALOG_ENABLED==="true"&&env.V4_OFFCHAIN_OBSERVER_ENABLED==="true";
  const rpc=accounting?"v4_ops_customer_mini_app_account":detailing?"v4_ops_customer_mini_app_detail":browsing?"v4_ops_customer_mini_app_browse":filtered?"v4_ops_customer_mini_app_discover":"v4_ops_customer_mini_app_release";
  const r=await fetcher(url+"/rest/v1/rpc/"+rpc,{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify(accounting?{p_id:identity.id,p_page:body.page,p_view:account.view,p_item:account.item}:detailing?{p_id:identity.id,p_page:body.page,p_source:action.source,p_item:action.item,p_action:action.kind,p_offchain_enabled:offchainEnabled}:browsing?{p_id:identity.id,p_category:catalog.category,p_query:catalog.query,p_listing:catalog.listing,p_sort:catalog.sort,p_offset:body.offset,p_offchain_enabled:offchainEnabled}:{p_id:identity.id,p_page:body.page,p_offset:body.offset,...(filtered?{p_query:filters.query,p_category:filters.category}:{})}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)return observedJson({error:"unavailable"},503);
  const data=await r.json();if(data?.disabled===true)return observedJson({error:"disabled"},503);if(data?.denied===true)return observedJson({error:"page_disabled"},403);if(data?.limited===true)return observedJson({error:"rate"},429);
  if(data?.ready!==true||!Array.isArray(data.rows)||data.rows.length>20||typeof data.more!=="boolean")return observedJson({error:"unavailable"},503);
  const pages=data.pages;
  if(!Array.isArray(pages)||pages.length<1||pages.length>miniAppPages.length||new Set(pages).size!==pages.length||!pages.every(p=>miniAppPages.includes(p))||!pages.includes(body.page))return observedJson({error:"unavailable"},503);
  if(browsing&&(data.catalogNavigation!==true||typeof data.catalogClosed!=="boolean"||data.catalogClosed&&(catalog.category!=="offchain"||data.rows.length!==0||data.more)))return observedJson({error:"unavailable"},503);
  if(detailing){
   const empty=["missing","closed"].includes(data.detailState),nft=["product","auction"].includes(action.source),mutation=["watch_on","watch_off"].includes(action.kind);
   if(data.detailActions!==true||!detailStates.has(data.detailState)||data.more||data.rows.length!==(empty?0:1)||(!empty&&data.rows[0]?.id!==action.item)||
    (data.detailState==="closed"&&action.source!=="offchain")||(data.detailState==="order"&&action.source!=="order")||(!empty&&action.source==="order"&&data.detailState!=="order")||
    (["reserved","self"].includes(data.detailState)&&action.source!=="offchain")||
    (nft&&!empty?typeof data.watchEnabled!=="boolean":data.watchEnabled!==null)||
    (mutation&&!empty?typeof data.watchResult!=="boolean":data.watchResult!==null))return observedJson({error:"unavailable"},503);
   if(!empty){
    const row=data.rows[0],cats=["username","number","phone_number","gift"];
    if(typeof row.amount!=="string"||!/^\d{1,20}(?:\.\d{1,9})?$/.test(row.amount)||!/[1-9]/.test(row.amount)||
     (nft&&!cats.includes(row.category))||
     (action.source==="product"&&row.status!=="listed")||
     (action.source==="auction"&&!["active","waiting_bid"].includes(row.status))||
     (action.source==="offchain"&&(!["channel","supergroup"].includes(row.category)||row.status!==(data.detailState==="reserved"?"reserved":"listed")))||
     (action.source==="order"&&(row.category!=="offchain_order"||!["buyer","seller"].includes(row.side)||!["reserved","cancelled","expired","invalidated","pilot_locked","awaiting_delivery","cancel_review","delivery_review","refund_review","disputed","settled","refunded","split_settled","unknown"].includes(row.status)))||
     (data.watchResult===true&&data.watchEnabled!==(action.kind==="watch_on")))return observedJson({error:"unavailable"},503);
   }
  }
  let accountProjection;
  if(accounting){
   if(data.accountActions!==true||data.more||data.rows.length>(account.view==="asset"?1:0))return observedJson({error:"unavailable"},503);
   if(account.view==="summary"){
    const validCount=x=>x===null||Number.isSafeInteger(x)&&x>=0;
    if(!data.account||!validCount(data.account.registered)||!validCount(data.account.priced)||(!pages.includes("assets")&&data.account.registered!==null)||(!pages.includes("store")&&data.account.priced!==null))return observedJson({error:"unavailable"},503);
    accountProjection={registered:data.account.registered,priced:data.account.priced,profile:identity.profile};
   }else if(account.view==="earnings"){
    const a=data.account,validNano=x=>typeof x==="string"&&/^[0-9]{1,40}$/.test(x);
    if(!a||typeof a.authorized!=="boolean"||a.authorized&&![a.availableNano,a.lockedNano,a.adsCreditedNano].every(validNano))return observedJson({error:"unavailable"},503);
    accountProjection=a.authorized?{authorized:true,availableNano:a.availableNano,lockedNano:a.lockedNano,adsCreditedNano:a.adsCreditedNano}:{authorized:false};
   }else{
    if(data.account!==null)return observedJson({error:"unavailable"},503);
    const row=data.rows[0];
    if(row&&(row.id!==account.item||!/^@[A-Za-z0-9_]{1,64}$/.test(row.name??"")||!["channel","supergroup"].includes(row.category)||typeof row.status!=="string"||(row.amount!==null&&row.amount!==undefined&&(typeof row.amount!=="string"||!/^\d{1,20}(?:\.\d{1,9})?$/.test(row.amount)))))return observedJson({error:"unavailable"},503);
    accountProjection=null;
   }
  }
  if(filtered&&data.discovery!==true)return observedJson({error:"unavailable"},503);
  if(identity.expiresAt<=now())return observedJson({error:"identity"},401);
  // Project only documented fields again: a later DB change cannot leak an entire row.
  const rows=data.rows.map(row=>{
   if(!row||typeof row.id!=="string"||typeof row.name!=="string"||row.name.length>256||typeof row.status!=="string")throw Error("row");
   const v={id:row.id,name:row.name,status:row.status};
   for(const field of ["category","amount","side","updated","ends"])if(typeof row[field]==="string")v[field]=row[field];
   return v;
  });
  return observedJson({page:body.page,pages,language:languages.has(data.language)?data.language:"en",expiresAt:identity.expiresAt,rows,more:data.more&&body.offset<180,...(discoveryPages.has(body.page)&&data.discovery===true?{discovery:true}:{}),...(pages.includes("marketplace")&&data.catalogNavigation===true?{catalogNavigation:true}:{}),...(data.detailActions===true?{detailActions:true}:{}),...(data.accountActions===true?{accountActions:true}:{}),...(accounting?{accountRequest:account,account:accountProjection}:{}),...(detailing?{action,detailState:data.detailState,watchEnabled:data.watchEnabled,watchResult:data.watchResult}:{}),...(browsing?{catalogClosed:data.catalogClosed,catalog}: {})});
 }catch{return observedJson({error:"unavailable"},503)}
}

