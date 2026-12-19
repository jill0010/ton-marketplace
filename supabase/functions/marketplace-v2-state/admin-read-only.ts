import {v4AdminReadOnlyAction} from "../_shared/v4-admin-chain-policy.ts";
import {jsonResponse} from "./http.ts";
type RecordObservation={escrowId:string;status:number;productId:string;seller:string;nft:string;custodyVerified:boolean;returnEligible:boolean};
type CustodyObservation={record:RecordObservation|null;quarantinedSeller:string|null;observedEscrowId:string|null};
export async function readOnlyAdminHttp<B,S>(request:Request,body:Record<string,unknown>,ports:{
 authorize:(token:string)=>Promise<boolean>;binding:()=>B|null;snapshot:(binding:B)=>Promise<S>;
 canonicalItem:(item:string)=>string;custody:(binding:B,item:string)=>Promise<CustodyObservation>;
}):Promise<Response>{
 const fail=(error:string,status=503)=>jsonResponse({success:false,error,mayBroadcast:false},status);
 if(!v4AdminReadOnlyAction(body.action))return fail("NO_GO: chain administration is read-only",403);
 if(!["https://ton-marketplace-cvj.pages.dev","http://localhost:5173"].includes(request.headers.get("origin")??""))return fail("Origin not allowed",403);
 const token=(request.headers.get("authorization")??"").match(/^Bearer ([A-Za-z0-9._-]+)$/)?.[1];
 if(!token||token.length>10000)return fail("Admin session unavailable",401);
 let item:string|null=null;
 if(body.action==="v4-admin-custody"){
  if(typeof body.item!=="string"||body.item.length>128)return fail("Invalid NFT address",400);
  try{item=ports.canonicalItem(body.item)}catch{return fail("Invalid NFT address",400)}
 }
 try{
  if(!await ports.authorize(token))return fail("Admin identity required",403);
  const binding=ports.binding();if(!binding)return fail("统一 V4 尚未绑定最终主网合约，禁止链上操作");
  const state=await ports.snapshot(binding);
  if(item===null)return jsonResponse({success:true,state,mayBroadcast:false});
  const observation=await ports.custody(binding,item),record=observation.record;
  if(record===null?observation.observedEscrowId!==null:record.escrowId!==observation.observedEscrowId||ports.canonicalItem(record.nft)!==item)return fail("NFT record mismatch",409);
  return jsonResponse({success:true,record,quarantinedSeller:observation.quarantinedSeller,mayBroadcast:false});
 }catch{return fail("Admin observation unavailable")}
}
