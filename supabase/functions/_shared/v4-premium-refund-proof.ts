import {verifyEvmInvoice} from "./v4-premium-evm-proof.ts";
import {verifyTronInvoice} from "./v4-premium-tron-proof.ts";
import {verifyTonInvoice} from "./v4-premium-ton-proof.ts";
import {Address} from "npm:@ton/core@0.63.1";
const ABC="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
async function tronAddress(hex:string){
 if(!/^41[0-9a-f]{40}$/i.test(hex))throw Error("Invalid original TRON sender");
 const data=Uint8Array.from(hex.match(/../g)!,x=>parseInt(x,16));
 const one=await crypto.subtle.digest("SHA-256",data),two=new Uint8Array(await crypto.subtle.digest("SHA-256",one));
 const all=new Uint8Array(25);all.set(data);all.set(two.slice(0,4),21);
 let n=0n;for(const b of all)n=n*256n+BigInt(b);let out="";
 while(n){out=ABC[Number(n%58n)]+out;n/=58n}return out;
}
type Invoice={network:string;currency:string;receiver:string;token_identifier:string;amount_micros:string|number;created_at:string;expires_at:string};
export async function verifyPremiumRefund(i:Invoice,r:{original_sender:string;reviewed_at:string;network:string;state:string},tx:string){
 if(r.state!=="approved"||r.network!==i.network||!r.reviewed_at||!Number.isFinite(Date.parse(r.reviewed_at)))throw Error("Refund not approved");
 const reverse={...i,created_at:r.reviewed_at,expires_at:new Date().toISOString(),receiver:i.network==="TRX"?await tronAddress(r.original_sender):r.original_sender};
 if(!/^(?:0x)?[0-9a-f]{64}$/i.test(tx))throw Error("Invalid refund transaction");
 const h=tx.toLowerCase().replace(/^0x/,"");
 if(i.network==="TRX"){
  const proof=await verifyTronInvoice(reverse,h);
  if(await tronAddress(proof.sender)!==i.receiver)throw Error("Wrong refund source");
  return proof;
 }
 if(i.network==="TON"){
  const proof=await verifyTonInvoice(reverse,h);
  if(Address.parse(proof.sender).toRawString()!==Address.parse(i.receiver).toRawString())throw Error("Wrong refund source");
  return proof;
 }
 const proof=await verifyEvmInvoice(reverse,"0x"+h);
 if(proof.sender!==i.receiver.toLowerCase())throw Error("Wrong refund source");
 return proof;
}
