import type {AdminNativeScope} from "./admin-native-scope.ts";
import {runAdminWalletStep,runBoundAdmin} from "./admin-operation-scope.ts";
import {W04DefiniteRefusal} from "./w04-write-hold.ts";
import {createOfficialProductApi} from "./w04OfficialProducts.ts";
import {W04_FORMAL_URL,w04PublicAuthKey} from "../../supabase/functions/_shared/w04-unified-target.mjs";

type Admission={actor?:string;address?:string;sessionKey?:string;sessionAal?:string;fast?:boolean;walletOnly?:boolean};
export function nativeW04Admission(a:Admission|null|undefined){
 return a?.fast===true&&a.walletOnly===false&&a.sessionAal==="aal2"&&!!a.actor&&!!a.sessionKey&&!!a.address;
}
type Scope={target:{url:string;key:string};expected:AdminNativeScope;read:()=>Promise<unknown>;live:()=>boolean;now:()=>number;fetcher:typeof fetch};
function targetAllowed(d:Scope){
 return d.target.url===W04_FORMAL_URL&&w04PublicAuthKey(d.target.key)&&d.expected.aal==="aal2"&&d.live();
}
async function post(d:Scope,path:string,token:string,body:unknown,ms:number){
 if(!targetAllowed(d))throw Error("FORBIDDEN");
 const response=await d.fetcher(W04_FORMAL_URL+path,{method:"POST",headers:{authorization:"Bearer "+token,apikey:d.target.key,"content-type":"application/json"},
  body:JSON.stringify(body),redirect:"error",cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(ms)});
 if(response.redirected)throw Error("OPERATION_UNAVAILABLE_HOLD");
 const result=await response.json();
 if(!response.ok){
  const code=result?.error;
  const allowed=["FORBIDDEN","OWNERSHIP_OR_SALE_RIGHT_HOLD","UPLOAD_OR_INVENTORY_CONFLICT","BOT_OWNERSHIP_HOLD","IDENTIFIER_RESOLUTION_HOLD","COMMIT_UNKNOWN_HOLD","INVALID_REQUEST"];
  if(result&&Object.keys(result).length===2&&result.success===false&&
    ((response.status===400&&code==="INVALID_REQUEST")||(response.status===403&&code==="FORBIDDEN")||
      (response.status===409&&allowed.includes(code)&&!["FORBIDDEN","INVALID_REQUEST","COMMIT_UNKNOWN_HOLD"].includes(code))))
   throw new W04DefiniteRefusal(code);
  throw Error(allowed.includes(code)&&code==="COMMIT_UNKNOWN_HOLD"?code:"OPERATION_UNAVAILABLE_HOLD");
 }
 return result;
}
export async function confirmW04NativeWallet(d:Scope&{admission:Admission;address:string;stateInit:string;sign:(text:string)=>Promise<unknown>}){
 if(!targetAllowed(d)||!nativeW04Admission(d.admission)||d.expected.actor!==d.admission.actor||
    d.expected.key!==d.admission.sessionKey||d.address!==d.admission.address||!d.stateInit)throw Error("FORBIDDEN");
 const receipt=await runAdminWalletStep({expected:d.expected,read:d.read,live:d.live,now:d.now,mode:"wallet",address:d.address,allowExisting:true,
  status:token=>post(d,"/rest/v1/rpc/v4_ops_wallet_step_status",token,{},10000),
  challenge:token=>post(d,"/rest/v1/rpc/v4_ops_wallet_step_challenge",token,{},10000),sign:d.sign,
  submit:(token,nonce,result)=>post(d,"/functions/v1/v4-ops-wallet-step",token,{nonce,result,state_init:d.stateInit},10000)});
 const expires=Date.parse(receipt.expires_at??""),now=d.now();
 if(!d.live()||receipt.mode!=="wallet"||receipt.verified!==true||!Number.isSafeInteger(expires)||expires<=now||expires>now+300000)throw Error("FORBIDDEN");
 return expires;
}
export function createW04UnifiedApi(d:Scope&{receiptExpires:number}){
 if(!targetAllowed(d)||!Number.isSafeInteger(d.receiptExpires)||d.receiptExpires>d.now()+300000||d.receiptExpires<=d.now())throw Error("FORBIDDEN");
 const live=()=>d.live()&&d.now()<d.receiptExpires;
 return createOfficialProductApi(async(action,items)=>{
  if(!live()||(action!=="check_access"&&action!=="list_admin_products"))throw Error("FORBIDDEN");
  // Phase-one read-only contract; no generic dispatch and no legacy or payment API.
  return runBoundAdmin(d.expected,d.read,live,d.now,async token=>{
   const data=await post({...d,live},"/functions/v1/w04-official-product-admin",token,{action,items},120000);
   if(!data||Object.keys(data).length!==2||data.success!==true||!Array.isArray(data.items))throw Error("OPERATION_UNAVAILABLE_HOLD");
   return data.items;
  });
 });
}
