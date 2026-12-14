import {supabase} from "./supabase";
import {retryAdminRead,withAdminReadDeadline} from "./admin-session-recovery";
export async function adminProducts(body:Record<string,unknown>){
 const load=()=>supabase.functions.invoke("admin-product-management",{body});
 const {data,error}=await (["list","overview","v4-controls","v4-negotiation-overview","v4-incentive-list"].includes(String(body.action))?retryAdminRead(()=>withAdminReadDeadline(load,8000)):load());
 if(error){let msg=error.message;try{const ctx=(error as {context?:Response}).context;if(ctx){const p=await ctx.clone().json();if(typeof p?.error==="string")msg=p.error}}catch{/* retain message */}throw Error(msg)}
 if(!data||data.success!==true)throw Error(data?.error??"后台接口不可用");
 if(body.action==="list"&&(!Array.isArray(data.products)||!Number.isSafeInteger(data.total)||data.total<0||!Number.isSafeInteger(data.pageSize)||data.pageSize<1))throw Error("商品列表返回格式异常，请刷新重试。");
 return data;
}
