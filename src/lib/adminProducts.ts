import {supabase} from "./supabase";
export async function adminProducts(body:Record<string,unknown>){
 const {data,error}=await supabase.functions.invoke("admin-product-management",{body});
 if(error){let msg=error.message;try{const ctx=(error as {context?:Response}).context;if(ctx){const p=await ctx.clone().json();if(typeof p?.error==="string")msg=p.error}}catch{/* retain message */}throw Error(msg)}
 if(!data||data.success!==true)throw Error(data?.error??"后台接口不可用");
 return data;
}
