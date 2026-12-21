// Candidate client contract for role C. No UI route, server deployment or
// permission activation. Never fall back to legacy admin-product-management.
import {supabase} from "./supabase";
export type OfficialProductKind="username"|"phone_number"|"gift"|"channel"|"group"|"bot";
type OfficialAdminAction="upload_products"|"read_listings"|"resolve_identifiers";
async function w04OfficialProducts(action:OfficialAdminAction,items:Record<string,unknown>[]){
  // Do not retry mutations, including unknown commit results. Reconcile via
  // exact asset-key read instead; never route to the legacy sale method.
  const {data,error}=await supabase.functions.invoke("w04-official-product-admin",{body:{action,items}});
  if(error){let message="官方商品操作未确认，请查询状态";try{const context=(error as {context?:Response}).context;const payload=context?await context.clone().json():null;if(typeof payload?.error==="string")message=payload.error}catch{/* safe generic error */}throw Error(message)}
  if(data?.success!==true||!Array.isArray(data.items))throw Error(typeof data?.error==="string"?data.error:"官方商品接口不可用");
  return data.items as unknown[];
}
export type OfficialUploadItem={assetKey:string;kind:OfficialProductKind;identifier?:string;metadata:{description:string;price:{mode:"fixed_gram"|"anchored_usdt";amount:string}}};
export function resolveOfficialProductIdentifiers(items:{kind:OfficialProductKind;identifier:string}[]){
  return w04OfficialProducts("resolve_identifiers",items);
}
export function uploadOfficialProducts(items:OfficialUploadItem[]){
  return w04OfficialProducts("upload_products",items);
}
export function readOfficialListings(assetKeys:string[]){
  return w04OfficialProducts("read_listings",assetKeys.map(assetKey=>({assetKey})));
}
