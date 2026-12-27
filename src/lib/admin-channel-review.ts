import type {AdminReviewContext} from "../components/useAdminWalletConfirmation";
import {runBoundAdmin} from "./admin-operation-scope";
import {supabase} from "./supabase";
import {withAdminReadDeadline} from "./admin-session-recovery";
type ReviewRead="v4_channel_admin_appeals"|"v4_channel_admin_agreements";
type ReviewWrite="v4_channel_admin_decide_appeal"|"v4_channel_admin_decide_agreement";
// Explicitly limited endpoints. No retries, no service key, no money operations.
async function rpc(name:ReviewRead|ReviewWrite,args:Record<string,unknown>,token:string):Promise<unknown>{
 const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(args),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("审核接口未确认，请刷新核对。");
 return r.json();
}
export function readChannelReview(c:AdminReviewContext,name:ReviewRead,orderId:string){
 return runBoundAdmin(c.expected,async()=>{const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session},c.live,Date.now,token=>rpc(name,{p_order:orderId},token));
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function writeChannelReview(name:ReviewWrite,args:Readonly<Record<string,unknown>>,token:string){
 const child=name==="v4_channel_admin_decide_appeal"?args.p_appeal:name==="v4_channel_admin_decide_agreement"?args.p_agreement:null;
 if(typeof args.p_order!=="string"||!uuid.test(args.p_order)||typeof child!=="string"||!uuid.test(child)||typeof args.p_request!=="string"||!uuid.test(args.p_request))throw Error("审核订单及对象未绑定");
 return rpc(name,args,token);
}

async function controlRequest(body:Record<string,unknown>,token:string):Promise<unknown>{
 const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/functions/v1/admin-product-management",{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 const data=await r.json();
 if(!r.ok||data?.success!==true)throw Error("控制状态或操作未确认，请刷新核对。");
 return data;
}
export function readBoundAdminControls(c:AdminReviewContext){
 return runBoundAdmin(c.expected,async()=>{const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session},c.live,Date.now,token=>controlRequest({action:"v4-controls"},token));
}
export function writeBoundAdminControl(body:Readonly<{action:string}>,token:string){
 if(body.action!=="v4-set-control")throw Error("Invalid control action");
 return controlRequest(body,token);
}
