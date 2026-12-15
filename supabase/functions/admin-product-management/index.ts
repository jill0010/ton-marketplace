import {productAdminRead} from "../_shared/admin-wallet-business-policy.ts";
import {legacyRootAccess} from "../_shared/admin-wallet-business.ts";
import {legacyWalletAdmission} from "../_shared/admin-wallet-business.ts";
import {validControlScope} from "../_shared/v4-admin-control-policy.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {actionAllowed,isUnboundManual,validPrice} from "../_shared/admin-product-management-policy.ts";
import {saleDurationSeconds,newListingPricePolicy} from "../_shared/marketplace-v4-sale-terms.ts";
import {cachedV4Rate} from "../_shared/v4-cached-rate.ts";
import {toNano} from "npm:@ton/core";
import {getV4MainnetBinding,v4MainnetReleaseReady} from "../_shared/marketplace-v4-release.ts";
const ADMIN_UID="0744f173-3f36-438f-b265-9cb3be95ad78";
const ORIGINS=new Set(["https://ton-marketplace-cvj.pages.dev", "https://freegment.com","http://localhost:5173"]);
const FIELDS="id,name,type,price,currency,image_url,status,created_at,delivery_mode,listing_kind,nft_item_address,marketplace_contract_address,marketplace_product_id,marketplace_query_id,escrow_id,seller_wallet_raw,product_metadata";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 if(!ORIGINS.has(origin))return new Response("Forbidden",{status:403});
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
 const reply=(data:Record<string,unknown>,status=200)=>Response.json(data,{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({success:false,error:"Method not allowed"},405);
 try{
  const token=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1],url=Deno.env.get("SUPABASE_URL");
  const key=Deno.env.get("SUPABASE_ANON_KEY")??JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")??"{}").default;
  const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!token)return reply({success:false,error:"请重新登录"},401);
  if(!url||!key||!secret)return reply({success:false,error:"服务配置不可用"},503);
  const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:identity,error:authError}=await auth.auth.getUser(token);
  if(authError||identity.user?.id!==ADMIN_UID||identity.user.is_anonymous)return reply({success:false,error:"管理员权限不足"},403);
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json();
  if(!body||typeof body!=="object")return reply({success:false,error:"无效请求"},400);
  if(!await legacyRootAccess(url,token,!productAdminRead(body.action)))return reply({success:false,error:"管理会话失效或需要钱包签名复核"},403);
  if(body.action==="v4-controls"){
   const [state,audit]=await Promise.all([
    db.from("v4_admin_controls").select("revision,paused,updated_at").eq("id",1).single(),
    db.from("v4_admin_control_audit").select("scope,paused,reason,revision,created_at").order("revision",{ascending:false}).limit(30)
   ]);
   if(state.error||!state.data||audit.error)throw Error("V4 control storage unavailable");
   return reply({success:true,state:state.data,audit:audit.data??[]});
  }
  if(body.action==="v4-set-control"){
   if(!validControlScope(body.scope)||typeof body.paused!=="boolean"||
    typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500||
    !Number.isSafeInteger(body.revision)||body.revision<0||
    typeof body.requestId!=="string"||!UUID.test(body.requestId)||
    body.confirmation!==(body.paused?"PAUSE":"RESUME"))return reply({success:false,error:"控制操作参数无效"},400);
   const {data:claims,error:claimsError}=await auth.auth.getClaims(token);
   if(claimsError||claims?.claims.sub!==identity.user.id||(claims.claims.aal!=="aal2"&&!await legacyWalletAdmission(url,token,true)))
    return reply({success:false,error:"请先完成管理员双因素验证"},403);
   const {data,error}=await db.rpc("v4_set_admin_control",{
    p_actor:identity.user.id,p_scope:body.scope,p_paused:body.paused,p_reason:body.reason.trim(),
    p_revision:body.revision,p_request:body.requestId
   });
   if(error)return reply({success:false,error:"控制状态已变化或操作未确认，请刷新审计记录后再操作"},409);
   return reply({success:true,revision:data});
  }
  if(["v4-incentive-list","v4-incentive-decide","v4-incentive-report"].includes(body.action)){
   const binding=getV4MainnetBinding();
   if(!binding)return reply({success:false,error:"V4 正式合约尚未绑定，奖励功能未开放"},503);
   const {Address}=await import("npm:@ton/core@0.63.1");
   const market=Address.parse(binding.marketplace).toRawString(),treasury=Address.parse(binding.treasury).toRawString();
   if(body.action==="v4-incentive-list"){
    const page=body.page??0,filter=body.filter??"all",category=body.category??"all";
    if(!Number.isSafeInteger(page)||page<0||page>10000||!["all","eligible","approved","declined","reported","other"].includes(filter)||!["all","username","number","gift"].includes(category))return reply({success:false,error:"筛选参数无效"},400);
    let q=db.from("v4_negotiation_incentive_candidates").select("*",{count:"exact"}).eq("marketplace_raw",market).eq("treasury_raw",treasury);
    if(category!=="all")q=q.eq("category",category);
    if(filter==="eligible")q=q.eq("eligibility","eligible").is("decision",null);
    if(filter==="other")q=q.neq("eligibility","eligible").is("decision",null);
    if(filter==="approved")q=q.eq("decision","approved").is("reported_tx_hash",null);
    if(filter==="declined")q=q.eq("decision","declined");
    if(filter==="reported")q=q.not("reported_tx_hash","is",null);
    const {data,error,count}=await q.order("paid_at",{ascending:false,nullsFirst:false}).order("unlock_id").range(page*30,page*30+29);
    if(error||count===null)throw Error("Incentive records unavailable");
    return reply({success:true,rows:data??[],count,treasury});
   }
   const {data:claims,error:claimsError}=await auth.auth.getClaims(token);
   if(claimsError||claims?.claims.sub!==identity.user.id||(claims.claims.aal!=="aal2"&&!await legacyWalletAdmission(url,token,true)))return reply({success:false,error:"请先完成管理员双因素验证"},403);
   if(!v4MainnetReleaseReady(k=>Deno.env.get(k))||Deno.env.get("V4_NEGOTIATION_INCENTIVES_APPROVED")!=="true")return reply({success:false,error:"奖励审批功能尚未正式放行"},503);
   if(body.action==="v4-incentive-decide"){
    if(typeof body.unlock_id!=="string"||!UUID.test(body.unlock_id)||typeof body.reward_nano!=="string"||!/^(0|[1-9][0-9]{0,9})$/.test(body.reward_nano)||BigInt(body.reward_nano)>1000000000n||typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500||body.confirmation!==(body.reward_nano==="0"?"DECLINE":"APPROVE"))return reply({success:false,error:"奖励参数无效"},400);
    const {data,error}=await db.rpc("v4_decide_negotiation_incentive",{p_unlock:body.unlock_id,p_marketplace:market,p_treasury:treasury,p_reward:body.reward_nano,p_reason:body.reason.trim(),p_actor:identity.user.id});
    if(error||!data)return reply({success:false,error:"不可分配或已审核，请刷新"},409);
    return reply({success:true,reward_id:data,transactionSubmitted:false});
   }
   if(typeof body.reward_id!=="string"||!UUID.test(body.reward_id)||typeof body.tx_hash!=="string"||!/^[0-9a-f]{64}$/.test(body.tx_hash)||body.confirmation!=="REPORT")return reply({success:false,error:"交易记录无效"},400);
   const {data,error}=await db.rpc("v4_report_negotiation_incentive",{p_id:body.reward_id,p_marketplace:market,p_treasury:treasury,p_tx:body.tx_hash,p_actor:identity.user.id});
   if(error||data!==true)return reply({success:false,error:"记录冲突或已登记，请刷新"},409);
   return reply({success:true,verified:false,transactionSubmitted:false});
  }
  if(body.action==="v4-negotiation-overview"){
   const filter=body.status??"all";
   if(!["all","pending","paid","review"].includes(filter))return reply({success:false,error:"无效状态"},400);
   const [paid,pending,review,expired]=await Promise.all([
    ...["paid","pending","review"].map(state=>db.from("v4_negotiation_unlocks").select("id",{count:"exact",head:true}).eq("state",state)),
    db.from("v4_negotiation_unlocks").select("id",{count:"exact",head:true}).eq("state","pending").lt("expires_at",new Date().toISOString())
   ]);
   let q=db.from("v4_negotiation_unlocks").select("id,product_id,buyer_raw,state,created_at,expires_at,paid_at,tx_hash").order("created_at",{ascending:false}).limit(100);
   if(filter!=="all")q=q.eq("state",filter);
   const rows=await q;
   if([paid,pending,review,expired].some(r=>r.error||r.count===null)||rows.error)throw Error("Negotiation statistics unavailable");
   return reply({success:true,paid:paid.count,pending:pending.count,review:review.count,expired:expired.count,grossTon:String(paid.count),orders:rows.data??[]});
  }
  if(body.action==="overview"){
   const results=await Promise.all([
    db.from("products").select("id",{count:"exact",head:true}),
    ...["listed","sold","delisted"].map(status=>db.from("products").select("id",{count:"exact",head:true}).eq("status",status)),
    db.from("manual_product_orders").select("id",{count:"exact",head:true}).in("status",["payment_confirmed","delivery_pending"]),
    db.from("marketplace_orders").select("id",{count:"exact",head:true}).eq("status","manual_review"),
   ]);
   if(results.some(r=>r.error||r.count===null))throw Error("Overview unavailable");
   return reply({success:true,counts:results.map(r=>r.count),v4Binding:!!getV4MainnetBinding(),v4Released:v4MainnetReleaseReady(k=>Deno.env.get(k)),observedAt:new Date().toISOString()});
  }
  if(body.action==="list"){
   const search:string=typeof body.search==="string"?body.search.trim():"",category=body.category??"all",status=body.status??"all",page=Number(body.page??0),size=30;
   if(search.length>120||!["all","username","number","gift"].includes(category)||!["all","listed","delisted","draft","sold"].includes(status)||!Number.isSafeInteger(page)||page<0||page>100000)return reply({success:false,error:"筛选条件无效"},400);
   let q=db.from("products").select(FIELDS,{count:"exact"}).order("created_at",{ascending:false}).order("id",{ascending:true});
   if(category==="number")q=q.in("type",["phone_number","number"]);else if(category!=="all")q=q.eq("type",category);
   if(status!=="all")q=q.eq("status",status);
   if(search){if(UUID.test(search))q=q.eq("id",search);else if(/^(?:0:[0-9a-f]{64}|[EU]Q[A-Za-z0-9_-]{46})$/i.test(search))q=q.eq("nft_item_address",search);else q=q.ilike("name","%"+search.replace(/[%_\\]/g,(c:string)=>"\\"+c)+"%");}
   const {data,error,count}=await q.range(page*size,page*size+size-1);
   if(error||count===null)throw Error("Product query failed");
   return reply({success:true,products:data??[],total:count,page,pageSize:size});
  }
  if(!["delist","delete","edit"].includes(body.action)||typeof body.id!=="string"||!UUID.test(body.id))return reply({success:false,error:"无效操作"},400);
  const {data:p,error:readError}=await db.from("products").select(FIELDS).eq("id",body.id).maybeSingle();
  if(readError)throw readError;
  if(!p)return reply({success:false,error:"商品已不存在，请刷新"},404);
  if(!isUnboundManual(p))return reply({success:false,error:"链上托管、拍卖或已绑定商品必须通过对应合约流程处理"},409);
  const [orders,intents]=await Promise.all([db.from("manual_product_orders").select("id",{count:"exact",head:true}).eq("product_id",p.id),db.from("marketplace_v3_mainnet_purchase_intents").select("id",{count:"exact",head:true}).eq("catalog_product_id",p.id)]);
  if(orders.error||intents.error||orders.count===null||intents.count===null)throw Error("Order history unavailable");
  if(!actionAllowed(p,body.action,orders.count>0||intents.count>0))return reply({success:false,error:"存在历史订单、购买意图或状态不允许此操作；保留历史记录"},409);
  const guard={id:p.id,status:p.status,delivery_mode:"manual",listing_kind:"fixed_price"};
  if(body.action==="delete"){
   if(body.confirmName!==p.name)return reply({success:false,error:"商品名称确认不一致"},400);
   const {data,error}=await db.from("products").delete().match(guard).is("marketplace_contract_address",null).is("marketplace_product_id",null).is("marketplace_query_id",null).is("escrow_id",null).is("seller_wallet_raw",null).select("id");
   if(error?.code==="23503")return reply({success:false,error:"商品有关联订单，数据库已保护历史记录"},409);
   if(error||data?.length!==1)return reply({success:false,error:"商品状态已变化或删除失败；未删除图片"},409);
   console.info("admin-product-management",JSON.stringify({actor:identity.user.id,action:"delete",productId:p.id,at:new Date().toISOString()}));
   return reply({success:true,message:"商品记录已删除；图片保留以免影响其他商品"});
  }
  let update:Record<string,unknown>={status:"delisted"};
  if(body.action==="edit"){
   if(!validPrice(body.price))return reply({success:false,error:"售价无效"},400);
   let duration:number;try{duration=saleDurationSeconds(body.duration)}catch{return reply({success:false,error:"出售周期无效"},400)}
   if(!["TON","GRAM"].includes(p.currency))return reply({success:false,error:"不支持的商品币种"},400);
   const quote=await cachedV4Rate();
   const policy=newListingPricePolicy({priceNano:toNano(body.price),rateMicros:quote.micros,mode:"fixed",durationSeconds:duration});
   if(policy)return reply({success:false,code:policy,error:policy==="LISTING_BELOW_MINIMUM"?"最低售价为 6.15 USD 等值":"高于 8,001 USD 等值的固定价商品出售期限最长 30 天"},400);
   update={price:body.price,product_metadata:{...(p.product_metadata??{}),admin_sale_cycle_seconds:duration}};
  }
  const {data,error}=await db.from("products").update(update).match(guard).eq("price",p.price).is("marketplace_contract_address",null).is("marketplace_product_id",null).is("marketplace_query_id",null).is("escrow_id",null).is("seller_wallet_raw",null).select("id");
  if(error||data?.length!==1)return reply({success:false,error:"商品已变化或操作失败，请刷新"},409);
  console.info("admin-product-management",JSON.stringify({actor:identity.user.id,action:body.action,productId:p.id,at:new Date().toISOString()}));
  return reply({success:true,message:body.action==="delist"?"商品已下架，历史资料保留":"商品设置已保存"});
 }catch(e){console.error("admin-product-management",e instanceof Error?e.message:"request failed");return reply({success:false,error:"后台请求失败，未确认操作结果，请刷新"},503);}
});
