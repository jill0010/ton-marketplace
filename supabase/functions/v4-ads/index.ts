import {offlineCopy,reviewedCopy,blockedCopy,displayCopy} from "../_shared/v4-ads-localization.ts";
import {verifyGuest,guestNetwork,guestActorProof} from "../_shared/v4-ads-guest.ts";
import {legacyWalletAdmission} from "../_shared/admin-wallet-business.ts";
import {adsAdminRead} from "../_shared/admin-wallet-business-policy.ts";
import {parseOfficialDigests,officialDigestAllowed} from "../_shared/v4-ads-local-media.ts";
import {checkUrl} from "../_shared/v4-ads-external-policy.ts";
import {validateAdMedia,reviewAdMedia} from "../_shared/v4-ads-image-policy.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {Address,beginCell} from "npm:@ton/core@0.63.1";
import {AD_LANGUAGES,AD_PLACEMENTS,UUID,contentFields,amountNano,safeTarget,adsTransferText,verifyAdsTransfer,ADS_SIGN_DOMAIN} from "../_shared/v4-ads-policy.ts";
const ADMIN_UID="0744f173-3f36-438f-b265-9cb3be95ad78";
const origins=new Set(["https://ton-marketplace-cvj.pages.dev","https://freegment.com","http://localhost:5173"]);
function wallet(v:unknown){if(typeof v!=="string")throw Error("Invalid wallet");const a=Address.parse(v);if(a.workChain!==0)throw Error("Workchain zero required");return a.toRawString().toLowerCase();}
const uuid=(v:unknown)=>typeof v==="string"&&UUID.test(v);
const price=(v:unknown)=>v==="0"?"0":amountNano(v);
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 if(!origins.has(origin))return new Response("Forbidden",{status:403});
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{success:false});
 try{
  const raw=await req.text();if(raw.length>300000)return reply(413,{success:false});
  const b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b))return reply(400,{success:false});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret||Deno.env.get("V4_ADS_STAGED_ENABLED")!=="true")return reply(503,{success:false,error:"Ads not released"});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const localOfficialMode=Deno.env.get("V4_ADS_LOCAL_OFFICIAL_MODE")==="true";
  const officialDigests=parseOfficialDigests(Deno.env.get("V4_ADS_OFFICIAL_MEDIA_SHA256")??"");
  const officialLocalReady=localOfficialMode&&officialDigests.size>0&&!!Deno.env.get("V4_ADS_WEB_RISK_API_KEY");
  const mediaReady=!localOfficialMode&&Deno.env.get("V4_ADS_IMAGE_UPLOAD_ENABLED")==="true"&&!!Deno.env.get("V4_ADS_CSAM_API_KEY")&&!!Deno.env.get("V4_ADS_OPENAI_API_KEY");
  const curatedAdminReady=officialLocalReady&&Deno.env.get("V4_ADS_CURATED_MEDIA_ENABLED")==="true";
  const curatedReady=async()=>{if(!curatedAdminReady||Deno.env.get("V4_ADS_MODERATION_WORKER_ENABLED")!=="true")return false;const r=await db.from("ads_moderation_settings").select("external_enabled,enforce_unsafe_url,mode").eq("id",1).single();return !r.error&&r.data?.external_enabled===true&&r.data?.enforce_unsafe_url===true&&["manual","hybrid","automatic"].includes(r.data.mode);};
  const fixedPublic=Deno.env.get("V4_ADS_FIXED_ENABLED")==="true";
  const fixedAcceptance=Deno.env.get("V4_ADS_FIXED_ACCEPTANCE_ENABLED")==="true";
  let fixedScope:{owner:string;campaign:string}|null=null;
  if(fixedAcceptance){try{
   const owner=wallet(Deno.env.get("V4_ADS_FIXED_ACCEPTANCE_WALLET"));
   const campaign=Deno.env.get("V4_ADS_FIXED_ACCEPTANCE_CAMPAIGN")??"";
   if(!uuid(campaign))throw Error("Invalid fixed scope");
   fixedScope={owner,campaign};
  }catch{/* fail closed */}}
  const fixedEnabled=fixedAcceptance?!!fixedScope:fixedPublic;
  const viewerSecret=Deno.env.get("V4_ADS_VIEWER_KEY")??"";
  const cpcAcceptance=Deno.env.get("V4_ADS_CPC_ACCEPTANCE_ENABLED")==="true";
  // CPC receipts do not sign an Ads transfer domain. Allow both exact production origins;
  // keep transfer and fixed booking authorization unchanged.
  const cpcOrigin=origin==="https://freegment.com"||origin==="https://"+ADS_SIGN_DOMAIN;
  const cpcTestRate="1000000";
  let cpcScope:{owner:string;viewer:string;campaign:string}|null=null;
  if(cpcAcceptance&&cpcOrigin){try{
   const owner=wallet(Deno.env.get("V4_ADS_CPC_ACCEPTANCE_OWNER")),viewer=wallet(Deno.env.get("V4_ADS_CPC_ACCEPTANCE_VIEWER")),campaign=Deno.env.get("V4_ADS_CPC_ACCEPTANCE_CAMPAIGN")??"";
   if(owner===viewer||!uuid(campaign))throw Error("Invalid CPC scope");
   cpcScope={owner,viewer,campaign:campaign.toLowerCase()};
  }catch{/* fail closed */}}
  const cpcEnabled=viewerSecret.length>=48&&(cpcAcceptance?!!cpcScope&&(!fixedAcceptance||!!fixedScope):!fixedAcceptance&&Deno.env.get("V4_ADS_CPC_ENABLED")==="true");
  const guestSecret=Deno.env.get("V4_ADS_GUEST_EDGE_SECRET")??"";
  const guestGate=await db.from("ads_billing_settings").select("enabled,guest_cpc_enabled").eq("id",1).maybeSingle();
  const guestPolicyReady=!guestGate.error&&guestGate.data?.guest_cpc_enabled===true;
  const guestEnabled=cpcEnabled&&!cpcAcceptance&&!fixedAcceptance&&origin==="https://freegment.com"&&guestSecret.length>=48&&guestPolicyReady&&guestGate.data?.enabled===true;
  const cpcScopeReady=async()=>{
   if(!cpcScope)return false;
   const r=await db.from("ads_campaigns").select("wallet_raw,mode,status,image_png,placement,languages").eq("id",cpcScope.campaign).maybeSingle();
   return !r.error&&r.data?.wallet_raw===cpcScope.owner&&r.data.mode==="cpc"&&r.data.status==="approved"&&r.data.image_png===null&&(r.data.placement==="L2"||r.data.placement==="shared")&&Array.isArray(r.data.languages)&&r.data.languages.length===1&&r.data.languages[0]==="zh";
  };
  const ratesAdmin=Deno.env.get("V4_ADS_RATE_ADMIN_ENABLED")==="true";
  const transferPublic=Deno.env.get("V4_ADS_TRANSFER_ENABLED")==="true"&&origin==="https://"+ADS_SIGN_DOMAIN;
  const transferAcceptance=Deno.env.get("V4_ADS_TRANSFER_ACCEPTANCE_ENABLED")==="true";
  let transferScope:{from:string;to:string;amount:string;id:string}|null=null;
  if(transferAcceptance&&origin==="https://"+ADS_SIGN_DOMAIN){try{
   const from=wallet(Deno.env.get("V4_ADS_TRANSFER_ACCEPTANCE_FROM")),to=wallet(Deno.env.get("V4_ADS_TRANSFER_ACCEPTANCE_TO")),amount=amountNano(Deno.env.get("V4_ADS_TRANSFER_ACCEPTANCE_AMOUNT_NANO")),id=Deno.env.get("V4_ADS_TRANSFER_ACCEPTANCE_ID")??"";
   if(from===to||!uuid(id))throw Error("Invalid acceptance scope");
   transferScope={from,to,amount,id:id.toLowerCase()};
  }catch{/* fail closed */}}
  const acceptanceMode=Deno.env.get("V4_ADS_DEPOSIT_ACCEPTANCE_ENABLED")==="true";
  let acceptanceWallet:string|null=null,acceptanceAmount:string|null=null;
  const replacementPrior=Deno.env.get("V4_ADS_DEPOSIT_ACCEPTANCE_REPLACE_ID")??"";
  if(acceptanceMode){try{
   acceptanceWallet=wallet(Deno.env.get("V4_ADS_DEPOSIT_ACCEPTANCE_WALLET"));
   acceptanceAmount=amountNano(Deno.env.get("V4_ADS_DEPOSIT_ACCEPTANCE_AMOUNT_NANO"));
   if(BigInt(acceptanceAmount)<100000000n||(replacementPrior&&!uuid(replacementPrior)))throw Error("Invalid acceptance scope");
  }catch{acceptanceWallet=null;acceptanceAmount=null;}}
  let depositTreasury:string|null=null;
  // Deposit intents use the verified wallet and on-chain receipt, not Ads signData.
  // Both exact production origins are allowed; localhost cannot initiate deposits.
  const depositOrigin=origin==="https://freegment.com"||origin==="https://"+ADS_SIGN_DOMAIN;
  if((acceptanceMode?!!acceptanceWallet&&!!acceptanceAmount:Deno.env.get("V4_ADS_DEPOSIT_ACCEPT_NEW")==="true")&&depositOrigin){
   try{depositTreasury=wallet(Deno.env.get("V4_ADS_TREASURY_RAW"));}catch{/* fail closed */}
  }
  const depositReady=async(owner:string,actor:string)=>{
   if(!depositTreasury||owner===depositTreasury)return false;
   if(acceptanceMode&&owner!==acceptanceWallet)return false;
   const {data,error}=acceptanceMode?(replacementPrior?await db.rpc("ads_acceptance_replacement_available",{p_prior:replacementPrior,p_wallet:owner,p_treasury:depositTreasury,p_amount:acceptanceAmount,p_actor:actor}):await db.rpc("ads_acceptance_deposit_available",{p_wallet:owner})):await db.rpc("ads_deposit_ready");
   return !error&&data===true;
  };
  // Public delivery is curated content plus paid, active fixed bookings.
  // CPC remains closed until trusted receipt verification is wired.
  if(b.action==="display"){
   if(!AD_LANGUAGES.some(x=>x===b.language))return reply(400,{success:false});
   const now=new Date().toISOString();
   const {data,error}=await db.from("ads_official_content").select("id,placement,kind,title,description,target_url,sort_order,ends_at,image_png").eq("enabled",true).contains("languages",[b.language]).lte("starts_at",now).or("ends_at.is.null,ends_at.gt."+now).order("sort_order").order("id").limit(100);
   if(error)throw Error("Display unavailable");
   const official=await Promise.all((data??[]).filter(x=>{try{safeTarget(x.target_url,true);return true}catch{return false}}).map(async x=>({...x,image_png:localOfficialMode&&x.image_png&&!await officialDigestAllowed(x.image_png,officialDigests)?null:x.image_png})));
   const commercial:{id:string;placement:string;kind:string;target_url:string;campaign_id?:string;title:string;description:string;copy_status?:"translated"|"original"|"blocked"}[]=[];
   for(const [enabled,rpc] of [[fixedEnabled,"ads_fixed_display"],[cpcEnabled,"ads_cpc_display"]] as const){
    if(!enabled||rpc==="ads_cpc_display"&&cpcAcceptance&&!await cpcScopeReady())continue;
    const result=await db.rpc(rpc,{p_language:b.language});
    if(!result.error&&Array.isArray(result.data))commercial.push(...result.data.filter(x=>{try{safeTarget(x.target_url);return (!fixedAcceptance||(rpc==="ads_fixed_display"?x.campaign_id===fixedScope?.campaign:cpcAcceptance))&&(!cpcAcceptance||rpc!=="ads_cpc_display"||x.id===cpcScope?.campaign&&x.placement==="L2"&&b.language==="zh")}catch{return false}}));
   }
   const ids=[...new Set(commercial.filter(x=>x.kind==="cpc").map(x=>x.id))];
   const capped=new Set<string>();
   if(ids.length&&!cpcAcceptance){const meta=await db.rpc("ads_delivery_metadata",{p_ids:ids,p_language:b.language});if(!meta.error&&Array.isArray(meta.data)){const map=new Map(meta.data.map(x=>[x.id,x]));for(const x of commercial){if(x.kind!=="cpc")continue;const m=map.get(x.id);if(!m||m.delivery_available!==true)capped.add(x.id);if(m)Object.assign(x,{delivery_pin:m.delivery_pin,delivery_interval:m.delivery_interval,ctr:m.ctr,anonymous_cpc_enabled:guestEnabled&&m.anonymous_cpc_enabled===true});}}else for(const id of ids)capped.add(id);}
   const copyIds=[...new Set(commercial.map(x=>x.campaign_id??x.id))];
   const copyResult=copyIds.length?await db.rpc("ads_reviewed_copy",{p_ids:copyIds,p_lang:b.language}):null;
   const copies=new Map((Array.isArray(copyResult?.data)?copyResult.data:[]).map(x=>[x.id,x]));
   for(const x of commercial){Object.assign(x,copyResult?.error?{copy_status:"blocked"}:displayCopy(x.title,x.description,copies.get(x.campaign_id??x.id),b.language));}
    const deliverable=commercial.filter(x=>x.copy_status!=="blocked"&&(x.kind!=="cpc"||!capped.has(x.id)));
   for(const x of official){const localized=offlineCopy(x.title,x.description,b.language);if(localized)Object.assign(x,localized);}
   const reserved=new Set(deliverable.filter(x=>x.kind==="fixed").map(x=>x.placement));
   return reply(200,{success:true,items:[...official.filter(x=>!reserved.has(x.placement)||x.kind!=="free"),...deliverable],commercialBillingEnabled:deliverable.length>0});
  }
  // Signed ads-only guests never create an auth.users row and can never access wallet/admin actions.
  if(["guest-session","guest-view-start","guest-view-visible","guest-click"].includes(b.action)){
   const denied=(code:string,status=403)=>reply(status,{success:false,error:code});
   if(!guestEnabled)return denied("guest_release_unavailable");
   const network=req.headers.get("x-ads-guest-network")??"";
   const signedActor=req.headers.get("x-ads-guest-actor");
   const attested=signedActor===null?null:guestActorProof(signedActor);
   const legacyToken=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
   if(signedActor!==null&&!attested||!attested&&(!legacyToken||b.action==="guest-session"))return denied("guest_session_required",401);
   if(!await verifyGuest(guestSecret,network,req.headers.get("x-ads-guest-time")??"",req.headers.get("x-ads-guest-signature")??"",attested??legacyToken!,raw))return denied("guest_signature_rejected");
   let guestActor:string;
   if(attested&&signedActor)guestActor=signedActor;
   else{
    // Preserve the prior wallet-linked identity exclusion for cached JWT clients.
    const {data:guestIdentity,error:guestError}=await db.auth.getUser(legacyToken!);
    if(guestError||!guestIdentity.user?.id||!guestIdentity.user.is_anonymous)return denied("guest_identity_rejected");
    guestActor=guestIdentity.user.id;
    const linked=await db.rpc("get_current_ton_wallet_identity",{p_auth_user_id:guestActor});
    if(linked.error||!Array.isArray(linked.data)||linked.data.length!==0)return denied("guest_identity_rejected");
   }
   if(b.action==="guest-session")return reply(200,{success:true});
   if(b.action==="guest-view-start"){
    if(!uuid(b.id)||!AD_LANGUAGES.includes(b.language)||!AD_PLACEMENTS.includes(b.placement))return denied("guest_request_rejected",400);
    const key=await guestNetwork(viewerSecret,guestActor.replaceAll("-",""));
    const r=await db.rpc("ads_guest_issue",{p_campaign:b.id,p_actor:guestActor,p_key:key,p_network:network,p_language:b.language,p_placement:b.placement});
    if(r.error){console.warn("Ads guest receipt unavailable",r.error.code);return denied("guest_receipt_unavailable",503);}
    return reply(200,{success:true,receipt:r.data??null});
   }
   if(!uuid(b.receipt))return denied("guest_request_rejected",400);
   const r=await db.rpc("ads_guest_event",{p_receipt:b.receipt,p_actor:guestActor,p_network:network,p_click:b.action==="guest-click"});
   if(r.error){console.warn("Ads guest event unavailable",r.error.code);return denied("guest_event_unavailable",503);}
   return reply(200,{success:true,accepted:r.data===true});
  }
  const token=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
  if(!token)return reply(401,{success:false,error:"Login required"});
  const {data:identity,error:ae}=await db.auth.getUser(token);
  if(ae||!identity.user?.id)return reply(401,{success:false,error:"Invalid session"});
  const actor=identity.user.id;
  if(typeof b.action==="string"&&b.action.startsWith("admin-")){
   if(actor!==ADMIN_UID||identity.user.is_anonymous)return reply(403,{success:false,error:"Admin required"});
   const {data:claims,error:ce}=await db.auth.getClaims(token);
   if(ce||claims?.claims.sub!==actor)return reply(403,{success:false,error:"Admin required"});
   if(claims.claims.aal!=="aal2"&&!await legacyWalletAdmission(url,token,!adsAdminRead(b.action)))return reply(403,{success:false,error:"Admin MFA required"});
   if(b.action==="admin-curated-list"){
    if(!curatedAdminReady)return reply(200,{success:true,available:false,rows:[]});
    const {data,error}=await db.from("ads_curated_media").select("id,title,created_at,revoked_at,revoke_reason").order("created_at",{ascending:false}).limit(100);
    if(error)throw Error("Library unavailable");
    return reply(200,{success:true,available:true,rows:data??[]});
   }
   if(b.action==="admin-curated-register"){
    if(!curatedAdminReady||b.confirmation!=="REGISTER ORIGINAL GRAPHIC"||typeof b.title!=="string"||typeof b.reason!=="string")return reply(403,{success:false});
    const media=validateAdMedia(b.media);
    if(!await officialDigestAllowed(media,officialDigests))return reply(403,{success:false,error:"Original graphic not enrolled"});
    const {data,error}=await db.rpc("ads_register_curated_media",{p_actor:actor,p_title:b.title,p_media:media,p_reason:b.reason});
    if(error)throw Error("Registration rejected");
    return reply(200,{success:true,id:data});
   }
   if(b.action==="admin-curated-revoke"){
    if(!uuid(b.id)||b.confirmation!=="REVOKE CURATED MEDIA"||typeof b.reason!=="string")return reply(400,{success:false});
    const {error}=await db.rpc("ads_revoke_curated_media",{p_actor:actor,p_id:b.id,p_reason:b.reason});
    if(error)throw Error("Revocation rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-guest-release"){
    if(typeof b.enabled!=="boolean"||b.confirmation!=="SET GUEST CPC RELEASE"||typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.length>500)return reply(400,{success:false});
    if(b.enabled&&(!cpcEnabled||cpcAcceptance||fixedAcceptance||guestSecret.length<48))return reply(403,{success:false,error:"Guest signing key or public CPC not ready"});
    const result=await db.rpc("ads_set_guest_release",{p_actor:actor,p_enabled:b.enabled,p_reason:b.reason.trim()});
    if(result.error||result.data!==true)throw Error("Guest release rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-release-readiness"){
    const [billing,heartbeat,moderation,library,bookings]=await Promise.all([
     db.rpc("ads_billing_snapshot"),db.rpc("ads_deposit_ready"),
     db.from("ads_moderation_settings").select("mode,external_enabled,enforce_unsafe_url").eq("id",1).single(),
     db.from("ads_curated_media").select("id",{count:"exact",head:true}).is("revoked_at",null),
     db.from("ads_fixed_bookings").select("id",{count:"exact",head:true}).lte("starts_at",new Date().toISOString()).gt("ends_at",new Date().toISOString())
    ]);
    if([billing,heartbeat,moderation,library,bookings].some(r=>r.error))throw Error("Release status unavailable");
    return reply(200,{success:true,release:{
     publicFixed:fixedPublic&&!fixedAcceptance,
     publicCpc:!cpcAcceptance&&!fixedAcceptance&&cpcEnabled,
     publicTransfer:transferPublic&&!transferAcceptance,
     publicDeposit:!acceptanceMode&&!!depositTreasury&&heartbeat.data===true,
     fixedAcceptance,cpcAcceptance,transferAcceptance,depositAcceptance:acceptanceMode,
     fixedDelivery:fixedEnabled,cpcEnvironment:cpcEnabled,depositObserverReady:heartbeat.data===true,
     depositTreasuryConfigured:!!depositTreasury,viewerKeyReady:viewerSecret.length>=48,guestKeyReady:guestSecret.length>=48,guestPolicyReady,guestReleased:guestEnabled,
     billingEnabled:billing.data?.enabled===true,rateAdmin:ratesAdmin,
     moderationWorkerConfigured:Deno.env.get("V4_ADS_MODERATION_WORKER_ENABLED")==="true",
     externalReview:moderation.data?.external_enabled===true,unsafeUrlStop:moderation.data?.enforce_unsafe_url===true,
     moderationMode:moderation.data?.mode??"unknown",curatedMedia:await curatedReady(),
     activeMedia:library.count??0,unexpiredFixedBookings:bookings.count??0,
     compensation:Deno.env.get("V4_ADS_FIXED_COMPENSATION_ENABLED")==="true",
     rawCustomerMedia:false
    }});
   }
   if(b.action==="admin-billing-status"){
    if(!ratesAdmin)return reply(200,{success:true,available:false});
    const {data,error}=await db.rpc("ads_billing_snapshot");
    if(error||!data)throw Error("Billing settings unavailable");
    return reply(200,{success:true,available:true,rates:data,fixedReleased:fixedEnabled,cpcReleased:cpcEnabled});
   }
   if(b.action==="admin-billing-save"){
    if(!ratesAdmin||b.confirmation!=="SET RATES"||typeof b.enabled!=="boolean")return reply(403,{success:false});
    const desktop=price(b.desktop_nano),mobile=price(b.mobile_nano),fixed=price(b.fixed_nano);
    if(fixedAcceptance&&(!fixedScope||desktop!==(cpcAcceptance&&cpcScope?cpcTestRate:"0")||mobile!=="0"||(b.enabled&&fixed!=="10000000")))return reply(403,{success:false,error:"Outside fixed acceptance rates"});
    const mediaRates={p_image_desktop_nano:price(b.image_desktop_nano),p_image_mobile_nano:price(b.image_mobile_nano),p_image_fixed_nano:price(b.image_fixed_nano),p_gif_desktop_nano:price(b.gif_desktop_nano),p_gif_mobile_nano:price(b.gif_mobile_nano),p_gif_fixed_nano:price(b.gif_fixed_nano)};
    if(fixedAcceptance&&Object.values(mediaRates).some(v=>v!=="0"))return reply(403,{success:false,error:"Outside fixed acceptance rates"});
    if(cpcAcceptance&&(!cpcScope||!b.enabled||desktop!==cpcTestRate||mobile!=="0"||fixed!=="10000000"||Object.values(mediaRates).some(v=>v!=="0")))return reply(403,{success:false,error:"Outside CPC acceptance rates"});
    const {error}=await db.rpc("ads_configure_media_billing",{p_actor:actor,p_enabled:b.enabled,p_desktop:desktop,p_mobile:mobile,p_fixed:fixed,...mediaRates});
    if(error)throw Error("Billing settings rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-accounts"){
    const after=b.after?wallet(b.after):"";
    const {data,error}=await db.rpc("ads_account_export",{p_after:after,p_paid_only:b.paid_only===true});
    if(error)throw Error("Export unavailable");
    return reply(200,{success:true,rows:data??[]});
   }
   if(b.action==="admin-list"){
    const [content,campaigns]=await Promise.all([db.from("ads_official_content").select("*").order("sort_order").limit(100),db.from("ads_campaigns").select("id,wallet_raw,title,description,target_url,languages,mode,placement,status,created_at,moderation_version,external_verdict,external_checked_at,auto_approved_at,image_png,curated_media_id").order("created_at",{ascending:false}).limit(100)]);
    if(content.error||campaigns.error)throw Error("Admin data unavailable");
    // Show customer creative previews only after the current version passes screening.
    const imageIds=(campaigns.data??[]).filter(c=>c.image_png!=null).map(c=>c.id);
    const clear=new Set<string>();
    if(imageIds.length){const [attempts,settings]=await Promise.all([db.from("ads_external_review_attempts").select("campaign_id,version,policy_revision,image_result,ai_result,url_result,finished_at").in("campaign_id",imageIds).eq("applied",true).order("finished_at",{ascending:false}).limit(500),db.from("ads_moderation_settings").select("policy_revision,review_hours").eq("id",1).single()]);
     if(!attempts.error&&!settings.error&&settings.data){const seen=new Set<string>();for(const a of attempts.data??[]){const c=campaigns.data?.find(c=>c.id===a.campaign_id);if(!c||c.moderation_version!==a.version||seen.has(a.campaign_id))continue;seen.add(a.campaign_id);if(a.policy_revision===settings.data.policy_revision&&a.image_result==="clear"&&a.ai_result==="clear"&&a.url_result==="clear"&&Date.parse(a.finished_at)>Date.now()-settings.data.review_hours*3600000)clear.add(a.campaign_id);}}
    }
    const curatedIds=(campaigns.data??[]).filter(c=>c.curated_media_id).map(c=>c.curated_media_id);
    if(curatedIds.length&&curatedAdminReady){const r=await db.from("ads_curated_media").select("id,media").in("id",curatedIds).is("revoked_at",null);if(!r.error)for(const c of campaigns.data??[]){const m=r.data?.find(m=>m.id===c.curated_media_id);if(m&&m.media===c.image_png&&await officialDigestAllowed(m.media,officialDigests))clear.add(c.id);}}
    const delivery=campaigns.data?.length?await db.from("ads_campaigns").select("id,delivery_pin,delivery_interval,delivery_daily_impressions").in("id",campaigns.data.map(c=>c.id)):null;
    const deliveryMap=new Map((delivery?.data??[]).map(x=>[x.id,x]));
    const translations=campaigns.data?.length?await db.rpc("ads_reviewed_copy",{p_ids:campaigns.data.map(c=>c.id),p_lang:"zh"}):null;
    const translationMap=new Map((Array.isArray(translations?.data)?translations.data:[]).map(x=>[x.id,x]));
    return reply(200,{success:true,content:content.data,campaigns:(campaigns.data??[]).map(c=>({...c,...deliveryMap.get(c.id),chinese_copy:blockedCopy(c.title,c.description,translationMap.get(c.id))?null:reviewedCopy(c.title,c.description,translationMap.get(c.id))??offlineCopy(c.title,c.description,"zh"),chinese_copy_blocked:blockedCopy(c.title,c.description,translationMap.get(c.id)),has_media:c.image_png!=null,image_png:clear.has(c.id)?c.image_png:null})),imageUploadEnabled:mediaReady||officialLocalReady,officialLocalMode:localOfficialMode});
   }
   if(b.action==="admin-grant"){
    if(b.confirmation!=="GRANT"||!uuid(b.request_id)||!["gift","coupon"].includes(b.kind)||typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.length>500)return reply(400,{success:false,error:"Invalid grant"});
    const {data,error}=await db.rpc("ads_grant_credit",{p_request:b.request_id,p_wallet:wallet(b.wallet),p_kind:b.kind,p_amount:amountNano(b.amount_nano),p_expiry:b.kind==="coupon"?b.expires_at:null,p_actor:actor,p_reason:b.reason});
    if(error)throw Error("Grant rejected");
    return reply(200,{success:true,id:data,realDeposit:false,transferable:false});
   }
   // Creation and review audit use one transaction in a separate RPC below.
   if(b.action==="admin-content"){
    const f=contentFields(b,true);
    if(!["hero","notice",...AD_PLACEMENTS].includes(b.placement)||!["official","urgent","promotion","free"].includes(b.kind)||typeof b.enabled!=="boolean"||!Number.isInteger(b.sort_order)||b.sort_order<0||b.sort_order>10000||b.id&&!uuid(b.id))return reply(400,{success:false,error:"Invalid official content"});
    let image_png:string|null|undefined;
    let prior:{image_png:string|null;enabled:boolean;title:string;description:string}|null=null;
    if(b.id){const old=await db.from("ads_official_content").select("image_png,enabled,title,description").eq("id",b.id).single();if(old.error||!old.data)throw Error("Official content unavailable");prior=old.data;}
    if(b.image_png!==undefined)image_png=b.image_png===null?null:validateAdMedia(b.image_png);
    const next=image_png===undefined?prior?.image_png:image_png;
    if(localOfficialMode&&next&&b.enabled){
     if(!officialLocalReady||!await officialDigestAllowed(next,officialDigests))return reply(403,{success:false,error:"Official media not enrolled"});
     // An internal path is first-party; external URLs are screened with Web Risk.
     if(!f.target_url.startsWith("/")&&await checkUrl(f.target_url,Deno.env.get("V4_ADS_WEB_RISK_API_KEY")??"")!=="clear")return reply(422,{success:false,error:"Official link review not cleared"});
    }
    if(localOfficialMode&&next&&next!==prior?.image_png&&(!officialLocalReady||!await officialDigestAllowed(next,officialDigests)))return reply(403,{success:false,error:"Official media not enrolled"});
    if(!localOfficialMode&&next&&(next!==prior?.image_png||b.enabled&&(!prior?.enabled||prior.title!==f.title||prior.description!==f.description))){
     if(!mediaReady)return reply(403,{success:false,error:"Image upload not released"});
     const verdict=await reviewAdMedia(next,f.title,f.description,Deno.env.get("V4_ADS_CSAM_API_KEY")??"",Deno.env.get("V4_ADS_OPENAI_API_KEY")??"");
     if(verdict!=="clear")return reply(422,{success:false,error:"Media safety review not cleared"});
    }
    const {data,error}=await db.rpc("ads_save_official",{p_actor:actor,p_id:b.id??null,p_data:{...f,...(image_png!==undefined?{image_png}:{}),placement:b.placement,kind:b.kind,enabled:b.enabled,sort_order:b.sort_order,starts_at:b.starts_at??new Date().toISOString(),ends_at:b.ends_at??null}});
    if(error)throw Error("Content not saved");
    return reply(200,{success:true,id:data});
   }
   if(b.action==="admin-moderation-list"){
    const [settings,reports]=await Promise.all([db.from("ads_moderation_settings").select("*").eq("id",1).single(),db.from("ads_reports").select("id,campaign_id,version,category,detail,created_at").order("created_at",{ascending:false}).limit(200)]);
    if(settings.error||reports.error)throw Error("Moderation unavailable");
    return reply(200,{success:true,settings:settings.data,reports:reports.data});
   }
   if(b.action==="admin-moderation-save"){
    if(!["manual","shadow","hybrid","automatic","paused"].includes(b.mode)||!Array.isArray(b.hosts)||b.hosts.length>100||b.hosts.some((h:unknown)=>typeof h!=="string"||h.length>253)||!Number.isInteger(b.hours)||b.hours<1||b.hours>168)return reply(400,{success:false});
    const {error}=await db.rpc("ads_configure_moderation",{p_actor:actor,p_mode:b.mode,p_hosts:b.hosts,p_hours:b.hours});
    if(error)throw Error("Moderation settings rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-trusted-hosts"){
    if(!Array.isArray(b.hosts)||b.hosts.length>100||b.hosts.some((h:unknown)=>typeof h!=="string"||h.length>253))return reply(400,{success:false});
    const {error}=await db.rpc("ads_configure_trusted_hosts",{p_actor:actor,p_hosts:b.hosts});
    if(error)throw Error("Trusted hosts rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-fixed-compensation-list"){
    const {data,error}=await db.rpc("ads_fixed_compensation_list");
    if(error)throw Error("Compensation records unavailable");
    return reply(200,{success:true,rows:data??[],enabled:Deno.env.get("V4_ADS_FIXED_COMPENSATION_ENABLED")==="true"});
   }
   if(b.action==="admin-fixed-compensation-decide"){
    if(Deno.env.get("V4_ADS_FIXED_COMPENSATION_ENABLED")!=="true"||b.confirmation!=="DECIDE COMPENSATION"||!uuid(b.id)||typeof b.approve!=="boolean"||typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.length>500)return reply(403,{success:false});
    const expected=price(b.expected_nano);if(!b.approve&&expected!=="0")return reply(400,{success:false});
    const {data,error}=await db.rpc("ads_decide_fixed_compensation",{p_actor:actor,p_booking:b.id,p_approve:b.approve,p_expected:expected,p_reason:b.reason.trim()});
    if(error||data!==true)throw Error("Compensation decision rejected");
    return reply(200,{success:true,mayBroadcast:false});
   }
   if(b.action==="admin-appeals"){
    const {data,error}=await db.from("ads_appeals").select("*").order("created_at",{ascending:false}).limit(100);
    if(error)throw Error("Appeals unavailable");
    return reply(200,{success:true,rows:data});
   }
   if(b.action==="admin-appeal-decision"){
    if(!uuid(b.id)||typeof b.reopen!=="boolean"||typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.length>500)return reply(400,{success:false});
    const {error}=await db.rpc("ads_decide_appeal",{p_actor:actor,p_id:b.id,p_reopen:b.reopen,p_reason:b.reason.trim()});
    if(error)throw Error("Appeal decision rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-external-review-save"){
    if(typeof b.enabled!=="boolean"||typeof b.enforce!=="boolean"||!Number.isInteger(b.limit)||b.limit<1||b.limit>500||(b.enforce&&!b.enabled))return reply(400,{success:false});
    const {error}=await db.rpc("ads_configure_external_review",{p_actor:actor,p_enabled:b.enabled,p_enforce:b.enforce,p_limit:b.limit});
    if(error)throw Error("External review settings rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-external-review-history"){
    const {data,error}=await db.from("ads_external_review_attempts").select("id,campaign_id,version,started_at,finished_at,ai_result,url_result,image_result,applied").order("started_at",{ascending:false}).limit(100);
    if(error)throw Error("Review history unavailable");
    return reply(200,{success:true,rows:data});
   }
   if(b.action==="admin-moderation-recheck"){
    const {data,error}=await db.rpc("ads_recheck_moderation",{p_limit:50});
    if(error)throw Error("Recheck failed");
    return reply(200,{success:true,count:data});
   }
   if(b.action==="admin-delivery"){
    if(b.daily_impressions!=null&&(!Number.isInteger(b.daily_impressions)||b.daily_impressions<1||b.daily_impressions>10000000))return reply(400,{success:false});
    if(!uuid(b.id)||!(b.pin===null||AD_PLACEMENTS.some(x=>x===b.pin))||!(b.interval===null||Number.isInteger(b.interval)&&b.interval>=20&&b.interval<=120)||typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.length>500)return reply(400,{success:false});
    const {error}=await db.rpc("ads_set_delivery",{p_actor:actor,p_id:b.id,p_pin:b.pin,p_interval:b.interval,p_reason:b.reason.trim(),p_daily_impressions:b.daily_impressions??null});if(error)throw Error("Delivery policy rejected");return reply(200,{success:true});
   }
   if(b.action==="admin-review"){
    if(!uuid(b.id)||!["approved","rejected","paused"].includes(b.status))return reply(400,{success:false});
    if(b.status==="approved"){const c=await db.from("ads_campaigns").select("curated_media_id,image_png").eq("id",b.id).single();if(c.error)throw Error("Campaign unavailable");if(c.data.curated_media_id&&(!await curatedReady()||!await officialDigestAllowed(c.data.image_png,officialDigests)))return reply(403,{success:false,error:"Curated review unavailable"});}
    const {error}=await db.rpc("ads_review_campaign",{p_actor:actor,p_id:b.id,p_status:b.status});
    if(error)throw Error("Review rejected");
    return reply(200,{success:true,commercialBillingEnabled:false});
   }
   if(b.action==="admin-penalty-history"){
    const {data,error}=await db.rpc("ads_account_penalty_snapshot",{p_wallet:wallet(b.wallet)});if(error)throw Error("Penalty history unavailable");
    return reply(200,{success:true,penalty:data});
   }
   if(b.action==="admin-penalty-appeals"){
    const {data,error}=await db.rpc("ads_admin_penalty_appeals");if(error)throw Error("Account appeals unavailable");
    return reply(200,{success:true,rows:data??[]});
   }
   if(b.action==="admin-penalty-decision"){
    if(!uuid(b.id)||typeof b.accept!=="boolean"||typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.length>500||b.confirmation!=="DECIDE ACCOUNT APPEAL")return reply(400,{success:false});
    const {error}=await db.rpc("ads_decide_account_penalty_appeal",{p_actor:actor,p_id:b.id,p_accept:b.accept,p_reason:b.reason.trim()});if(error)throw Error("Account appeal rejected");
    return reply(200,{success:true});
   }
   if(b.action==="admin-freeze"){
    if(typeof b.frozen!=="boolean"||typeof b.reason!=="string"||b.reason.trim().length<5||b.reason.length>500)return reply(400,{success:false});
    const hours=b.hours??null;
    if(hours!==null&&(!b.frozen||!Number.isInteger(hours)||hours<1||hours>8760))return reply(400,{success:false,error:"Invalid suspension duration"});
    const {error}=await db.rpc("ads_set_account_penalty",{p_actor:actor,p_wallet:wallet(b.wallet),p_frozen:b.frozen,p_reason:b.reason.trim(),p_hours:hours});
    if(error)throw Error("Freeze rejected");
    return reply(200,{success:true});
   }
   return reply(400,{success:false});
  }
  const {data:proof,error:pe}=await db.rpc("get_current_ton_wallet_identity",{p_auth_user_id:actor});
  if(pe||!Array.isArray(proof)||proof.length!==1||proof[0].network!=="-239"||!(Date.parse(proof[0].proof_expires_at)>Date.now()))return reply(403,{success:false,error:"Fresh TON Proof required"});
  const owner=wallet(proof[0].wallet_address);
  if(wallet(b.wallet)!==owner)return reply(403,{success:false,error:"Wallet changed"});
  const transferEnabled=transferAcceptance?transferScope?.from===owner:transferPublic;
  // This separate, expiring first-deposit pilot is limited to a DB-approved
  // wallet and campaign, never inferred from client input or an old gate.
  let pilotScoped=false,pilotReady=false,pilotTreasury:string|null=null;
  if(depositOrigin&&["snapshot","deposit-prepare","deposit-resume"].includes(b.action)){
   const result=await db.rpc("v4_growth_ads_pilot_status",{p_wallet:owner});
   pilotScoped=!result.error&&result.data?.scoped===true;
   if(pilotScoped&&origin==="https://freegment.com"&&result.data?.ready===true){
    try{pilotTreasury=wallet(Deno.env.get("V4_ADS_TREASURY_RAW"));pilotReady=pilotTreasury!==owner;}catch{/* fail closed */}
   }
  }
  if(b.action==="report"){
   if(!uuid(b.id)||!["scam","adult","misleading","impersonation","malicious","other"].includes(b.category)||typeof b.detail!=="string"||b.detail.length>500)return reply(400,{success:false});
   const {data,error}=await db.rpc("ads_report_campaign",{p_campaign:b.id,p_wallet:owner,p_category:b.category,p_detail:b.detail.trim()});
   if(error)throw Error("Report rejected");
   return reply(200,{success:true,created:data===true});
  }
  if(b.action==="appeal"){
   if(!uuid(b.id)||typeof b.reason!=="string"||b.reason.trim().length<10||b.reason.length>500)return reply(400,{success:false});
   const {data,error}=await db.rpc("ads_submit_appeal",{p_wallet:owner,p_campaign:b.id,p_reason:b.reason.trim()});
   if(error)throw Error("Appeal rejected");
   return reply(200,{success:true,id:data});
  }
  if(b.action==="penalty-appeal"){
   if(!uuid(b.id)||typeof b.reason!=="string"||b.reason.trim().length<10||b.reason.length>500)return reply(400,{success:false,error:"Invalid appeal"});
   const {data,error}=await db.rpc("ads_appeal_account_penalty",{p_wallet:owner,p_penalty:b.id,p_reason:b.reason.trim()});if(error)throw Error("Account appeal rejected");
   return reply(200,{success:true,id:data});
  }
  if(b.action==="curated-list"){
   if(!await curatedReady())return reply(200,{success:true,available:false,rows:[]});
   const {data,error}=await db.from("ads_curated_media").select("id,title").is("revoked_at",null).order("created_at",{ascending:false}).limit(100);
   if(error)throw Error("Library unavailable");return reply(200,{success:true,available:true,rows:data??[]});
  }
  if(b.action==="curated-preview"){
   if(!uuid(b.id)||!await curatedReady())return reply(403,{success:false});
   const {data,error}=await db.from("ads_curated_media").select("media").eq("id",b.id).is("revoked_at",null).single();
   if(error||!data||!await officialDigestAllowed(data.media,officialDigests))return reply(404,{success:false,error:"Media unavailable"});
   return reply(200,{success:true,media:data.media});
  }
  if(b.action==="snapshot"){
   const {data,error}=await db.rpc("ads_customer_snapshot",{p_wallet:owner});
   if(error)throw Error("Account unavailable");
   const appeals=await db.rpc("ads_customer_appeals",{p_wallet:owner});if(appeals.error)throw Error("Appeals unavailable");
   const penalty=await db.rpc("ads_account_penalty_snapshot",{p_wallet:owner});if(penalty.error)throw Error("Penalty status unavailable");
   let fixed={enabled:false,daily_nano:"0",bookings:[]};
   {
    const result=await db.rpc("ads_fixed_snapshot",{p_wallet:owner});
    if(result.error||!result.data)throw Error("Booking snapshot unavailable");
    fixed={...result.data,enabled:fixedEnabled&&result.data.enabled===true&&(!fixedAcceptance||fixedScope?.owner===owner)};
   }
   const depositConfigured=Deno.env.get("V4_ADS_DEPOSIT_HISTORY_ENABLED")==="true"||!!depositTreasury||pilotScoped;
   let deposits=[];
   if(depositConfigured){
    const result=await db.rpc("ads_deposit_snapshot",{p_wallet:owner});
    if(result.error||!Array.isArray(result.data))throw Error("Deposit history unavailable");
    deposits=result.data;
   }
   let cpc=null;
   if(cpcEnabled&&(!cpcAcceptance||owner===cpcScope?.owner&&await cpcScopeReady())){
    const result=await db.rpc("ads_cpc_snapshot",{p_wallet:owner});
    if(result.error||!result.data)throw Error("CPC settings unavailable");cpc=cpcAcceptance?{...result.data,campaigns:result.data.campaigns.filter((x:{id:string})=>x.id===cpcScope?.campaign),guestEnabled:false}:{...result.data,guestEnabled};
   }
   return reply(200,{success:true,wallet:owner,account:{...data,appeals:appeals.data,penalty:penalty.data},imageUploadEnabled:false,curatedMediaEnabled:await curatedReady(),fixed,cpc,transferEnabled,depositEnabled:pilotScoped?pilotReady:await depositReady(owner,actor),depositPilot:pilotScoped,deposits,commercialBillingEnabled:fixed.enabled||cpc?.rates?.enabled===true});
  }
  if(b.action==="submit"){
   const f=contentFields(b);
   if(b.mode!=="cpc"||b.placement!=="shared")return reply(400,{success:false,error:"Invalid placement"});
   if(b.image_png!==undefined&&b.image_png!==null)return reply(403,{success:false,error:"Raw customer media prohibited"});
   const payload={...f,mode:b.mode,placement:b.placement};
   if(b.curated_media_id!=null){
    if(!uuid(b.curated_media_id)||!await curatedReady())return reply(403,{success:false,error:"Curated media unavailable"});
    const m=await db.from("ads_curated_media").select("media").eq("id",b.curated_media_id).is("revoked_at",null).single();
    if(m.error||!m.data||!await officialDigestAllowed(m.data.media,officialDigests))return reply(403,{success:false,error:"Curated media unavailable"});
   }
   const {data,error}=b.curated_media_id!=null?await db.rpc("ads_submit_curated_campaign",{p_wallet:owner,p_data:payload,p_media:b.curated_media_id,p_policy:b.media_policy_version,p_accepted:b.media_policy_accepted===true}):await db.rpc("ads_submit_campaign_with_policy",{p_wallet:owner,p_data:{...payload,image_png:null},p_policy:null,p_accepted:false});
   if(error)throw Error("Application rejected");
   const row=await db.from("ads_campaigns").select("status").eq("id",data).eq("wallet_raw",owner).single();if(row.error)throw Error("Campaign status unavailable");
   return reply(200,{success:true,id:data,status:row.data.status,commercialBillingEnabled:false});
  }
  if(b.action==="cpc-budget"){
   if(!cpcEnabled||!uuid(b.id)||typeof b.enabled!=="boolean"||b.confirmation!=="AUTHORIZE CPC")return reply(403,{success:false});
   if(cpcAcceptance&&(!cpcScope||owner!==cpcScope.owner||b.id!==cpcScope.campaign||b.enabled&&(!await cpcScopeReady()||b.daily_nano!==cpcTestRate||b.total_nano!==cpcTestRate||b.desktop_nano!==cpcTestRate||b.mobile_nano!=="0")))return reply(403,{success:false,error:"Outside CPC acceptance budget"});
   if(b.anonymous_cpc===true&&!guestEnabled)return reply(403,{success:false,error:"Guest CPC not released"});
   const {error}=await db.rpc("ads_authorize_cpc_guest",{p_campaign:b.id,p_wallet:owner,p_daily:b.enabled?amountNano(b.daily_nano):"0",p_total:b.enabled?amountNano(b.total_nano):"0",p_desktop:b.enabled?price(b.desktop_nano):"0",p_mobile:b.enabled?price(b.mobile_nano):"0",p_enabled:b.enabled,p_guest:b.enabled&&b.anonymous_cpc===true});
   if(error)throw Error("CPC budget rejected");
   return reply(200,{success:true});
  }
  if(["cpc-view-start","cpc-view-visible","cpc-click"].includes(b.action)){
   if(!cpcEnabled||!cpcOrigin||!identity.user.is_anonymous)return reply(403,{success:false});
   if(cpcAcceptance&&(!cpcScope||owner!==cpcScope.viewer||!await cpcScopeReady()))return reply(403,{success:false,error:"Outside CPC acceptance viewer"});
   if(b.action==="cpc-view-start"){
    if(!uuid(b.id)||!AD_LANGUAGES.includes(b.language)||!AD_PLACEMENTS.includes(b.placement))return reply(400,{success:false});
    if(cpcAcceptance&&(b.id!==cpcScope?.campaign||b.language!=="zh"||b.placement!=="L2"))return reply(403,{success:false,error:"Outside CPC acceptance placement"});
    if(cpcAcceptance){const r=await db.rpc("ads_cpc_price",{p_campaign:b.id,p_language:b.language,p_placement:b.placement});if(r.error||String(r.data)!==cpcTestRate)return reply(200,{success:true,receipt:null});}
    const encoder=new TextEncoder(),key=await crypto.subtle.importKey("raw",encoder.encode(viewerSecret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode("v4-ads:"+owner)));
    const viewerKey=Array.from(bytes,v=>v.toString(16).padStart(2,"0")).join("");
    const {data,error}=await db.rpc("ads_issue_view",{p_campaign:b.id,p_viewer:owner,p_key:viewerKey,p_actor:actor,p_language:b.language,p_placement:b.placement});
    if(error)throw Error("View receipt unavailable");
    return reply(200,{success:true,receipt:data??null});
   }
   if(!uuid(b.receipt))return reply(400,{success:false});
   if(cpcAcceptance){const r=await db.from("ads_view_receipts").select("campaign_id,viewer_wallet,viewer_actor,price_nano,language,placement").eq("id",b.receipt).maybeSingle();if(r.error||!r.data||r.data.campaign_id!==cpcScope?.campaign||r.data.viewer_wallet!==owner||r.data.viewer_actor!==actor||String(r.data.price_nano)!==cpcTestRate||r.data.language!=="zh"||r.data.placement!=="L2")return reply(403,{success:false,error:"Outside CPC acceptance receipt"});}
   const {data,error}=await db.rpc(b.action==="cpc-click"?"ads_click_verified":"ads_confirm_view",{p_receipt:b.receipt,p_viewer:owner,p_actor:actor});
   if(error)throw Error("Event rejected");
   return reply(200,{success:true,accepted:data===true});
  }
  // Re-open only the original unexpired unpaid intent; never create a second acceptance order.
  if(b.action==="deposit-resume"){
   if(pilotScoped)return reply(409,{success:false,error:"Pilot intent cannot be resumed; contact support if already paid"});
   if(!depositTreasury||!uuid(b.id)||b.confirmation!=="NOT_SENT"||owner===depositTreasury||!depositOrigin)return reply(403,{success:false});
   if(acceptanceMode&&owner!==acceptanceWallet)return reply(403,{success:false});
   const ready=await db.rpc("ads_deposit_ready");
   if(ready.error||ready.data!==true)return reply(503,{success:false,error:"Deposit observer unavailable"});
   const {data:d,error}=await db.from("ads_deposits").select("id,wallet_raw,treasury_raw,amount_nano,expires_at,tx_hash,paid_at").eq("id",b.id).eq("wallet_raw",owner).eq("actor",actor).maybeSingle();
   if(error||!d||d.tx_hash!==null||d.paid_at!==null||d.treasury_raw!==depositTreasury)return reply(409,{success:false,error:"Existing payment cannot be resumed"});
   const amount=amountNano(String(d.amount_nano)),validUntil=Math.floor(Date.parse(d.expires_at)/1000);
   if(!Number.isSafeInteger(validUntil)||validUntil<=Math.floor(Date.now()/1000)+60||(acceptanceMode&&amount!==acceptanceAmount))return reply(409,{success:false,error:"Original payment window expired or acceptance scope changed"});
   const account=await db.from("ads_accounts").select("frozen").eq("wallet_raw",owner).single();
   if(account.error||account.data.frozen!==false)return reply(403,{success:false});
   return reply(200,{success:true,id:d.id,treasury:depositTreasury,amount_nano:amount,valid_until:validUntil,payload:beginCell().storeUint(0,32).storeStringTail("v4-ads-deposit:"+d.id).endCell().toBoc().toString("base64")});
  }
  if(b.action==="deposit-prepare"){
   const treasury=pilotScoped?pilotTreasury:depositTreasury;
   if(!treasury||!(pilotScoped?pilotReady:await depositReady(owner,actor)))return reply(503,{success:false,error:"Deposit observer unavailable"});
   if(!uuid(b.request_id)||b.confirmation!=="NONREFUNDABLE")return reply(400,{success:false});
   const amount=amountNano(b.amount_nano);
   if(BigInt(amount)<100000000n||owner===treasury)return reply(400,{success:false,error:"Invalid deposit"});
   if(pilotScoped&&amount!=="100000000")return reply(403,{success:false,error:"Pilot deposit is exactly 0.1 TON"});
   if(!pilotScoped&&acceptanceMode&&(owner!==acceptanceWallet||amount!==acceptanceAmount))return reply(403,{success:false,error:"Outside acceptance scope"});
   const params={p_wallet:owner,p_treasury:treasury,p_amount:amount,p_actor:actor,p_request:b.request_id};
   const {data,error}=pilotScoped?await db.rpc("v4_growth_ads_pilot_prepare",params):acceptanceMode&&replacementPrior?await db.rpc("ads_prepare_acceptance_replacement",{...params,p_prior:replacementPrior}):await db.rpc(acceptanceMode?"ads_prepare_acceptance_deposit":"ads_prepare_deposit",params);
   if(error||!data||!uuid(data.id))throw Error("Deposit unavailable");
   if(data.created!==true)return reply(409,{success:false,error:"Existing intent: do not send again"});
   const validUntil=Math.floor(Date.parse(data.expires_at)/1000);
   if(validUntil<=Math.floor(Date.now()/1000)+60)throw Error("Insufficient payment window");
   return reply(200,{success:true,id:data.id,treasury,amount_nano:amount,valid_until:validUntil,payload:beginCell().storeUint(0,32).storeStringTail("v4-ads-deposit:"+data.id).endCell().toBoc().toString("base64")});
  }
  if(b.action==="transfer-status"){
   if(!uuid(b.request_id))return reply(400,{success:false});
   const {data,error}=await db.from("ads_transfers").select("id").eq("id",b.request_id).eq("from_wallet",owner).eq("actor",actor).maybeSingle();
   if(error)throw Error("Transfer status unavailable");
   return reply(200,{success:true,completed:!!data});
  }
  if(b.action==="transfer-prepare"||b.action==="transfer-commit"){
   if(!transferEnabled)return reply(503,{success:false,error:"Transfers not released"});
   if(!uuid(b.request_id))return reply(400,{success:false});
   const to=wallet(b.to),amount=amountNano(b.amount_nano);
   if(transferAcceptance&&(!transferScope||transferScope.from!==owner||transferScope.to!==to||transferScope.amount!==amount||(b.action==="transfer-commit"&&b.request_id!==transferScope.id)))return reply(403,{success:false,error:"Outside transfer acceptance scope"});
   const expires=b.action==="transfer-prepare"?Math.floor(Date.now()/1000)+180:b.expires;
   const intent={id:transferAcceptance&&transferScope?transferScope.id:String(b.request_id).toLowerCase(),actor,from:owner,to,amount,expires};
   const text=adsTransferText(intent);
   if(b.action==="transfer-prepare"){
    if(transferAcceptance){const existing=await db.from("ads_transfers").select("id").eq("id",intent.id).maybeSingle();if(existing.error||existing.data)return reply(409,{success:false,error:"Acceptance transfer already recorded or unavailable"});}
    const {data,error}=await db.rpc("ads_customer_snapshot",{p_wallet:owner});
    if(error||!data||data.frozen||BigInt(data.paid_nano)<BigInt(amount))throw Error("Insufficient transferable credit");
    return reply(200,{success:true,request_id:intent.id,to,amount_nano:amount,expires,text});
   }
   const digest=await verifyAdsTransfer(intent,b.proof,b.state_init);
   const {data,error}=await db.rpc("ads_transfer_paid",{p_id:intent.id,p_from:owner,p_to:to,p_amount:amount,p_actor:actor,p_signature_digest:digest});
   if(error||data!==true)throw Error("Transfer rejected");
   return reply(200,{success:true,id:intent.id});
  }
  if(b.action==="book-fixed"){
   if(!fixedAcceptance)return reply(410,{success:false,error:"New fixed bookings are retired"});
   if(!fixedEnabled)return reply(503,{success:false,error:"Fixed ads not released"});
   if(!uuid(b.id)||!uuid(b.request_id)||!Number.isInteger(b.days)||b.days<1||b.days>90||b.confirmation!=="BOOK")return reply(400,{success:false});
   const expected=amountNano(b.expected_nano);
   if(fixedAcceptance&&(!fixedScope||origin!=="https://"+ADS_SIGN_DOMAIN||owner!==fixedScope.owner||b.id!==fixedScope.campaign||b.days!==1||expected!=="10000000"))return reply(403,{success:false,error:"Outside fixed acceptance scope"});
   const {data,error}=await db.rpc(fixedAcceptance?"ads_book_fixed_acceptance":"ads_book_fixed",{p_id:b.request_id,p_campaign:b.id,p_wallet:owner,p_days:b.days,p_expected:expected,p_actor:actor});
   if(error||data!==true)throw Error("Booking rejected or quote changed");
   return reply(200,{success:true,id:b.request_id});
  }
  if(b.action==="pause"){
   if(!uuid(b.id))return reply(400,{success:false});
   const {data,error}=await db.from("ads_campaigns").update({status:"paused"}).eq("wallet_raw",owner).eq("id",b.id).in("status",["pending","approved"]).select("id").maybeSingle();
   if(error||!data)throw Error("Pause rejected");
   return reply(200,{success:true});
  }
  return reply(400,{success:false,error:"Payment and transfer not released"});
 }catch{return reply(400,{success:false,error:"Ads request rejected or unavailable"});}
});
