// Candidate client contract for role C. No UI route, server deployment or
// permission activation. Never fall back to legacy admin-product-management.
import {supabase} from "./supabase";
export type OfficialAdmissionKind="username"|"phone_number"|"gift"|"channel"|"group"|"bot";
export type OfficialAdminAction="request_admission"|"read_admission"|"submit_media"|"save_drafts"|"read_drafts"|"reserve_listing"|"cancel_reservation"|"publish_listing"|"read_listings";
export async function w04OfficialProducts(action:OfficialAdminAction,items:Record<string,unknown>[]){
  // Do not retry mutations, including unknown commit results. Reconcile via
  // exact asset-key read instead; never route to the legacy sale method.
  const {data,error}=await supabase.functions.invoke("w04-official-product-admin",{body:{action,items}});
  if(error){let message="官方商品操作未确认，请查询状态";try{const context=(error as {context?:Response}).context;const payload=context?await context.clone().json():null;if(typeof payload?.error==="string")message=payload.error}catch{/* safe generic error */}throw Error(message)}
  if(data?.success!==true||!Array.isArray(data.items))throw Error(typeof data?.error==="string"?data.error:"官方商品接口不可用");
  return data.items as unknown[];
}
export function requestOfficialAdmission(items:{assetKey:string;kind:OfficialAdmissionKind}[]){
  return w04OfficialProducts("request_admission",items);
}
export async function submitOfficialMedia(assetKey:string,file:File){
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size<12||file.size>262144)throw Error("仅允许 256 KiB 内的 PNG/JPEG/WebP 图片");
  const bytes=new Uint8Array(await file.arrayBuffer());let binary="";
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return w04OfficialProducts("submit_media",[{assetKey,contentType:file.type,contentBase64:btoa(binary)}]);
}
