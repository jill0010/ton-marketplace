// Independent HTTP observations, not a cryptographic light-client proof.
// Only fixed TESTNET read endpoints, no signing or broadcast.
import {Buffer} from "node:buffer";
import {Cell} from "@ton/core";
import {r5WalletData,type R5WalletVersion} from "./test-wallet-layout.ts";
type Read=typeof fetch;
function state(code:unknown,data:unknown,encoding:"base64"|"hex",pub:string,walletId:number,version:R5WalletVersion){
 if(typeof code!=="string"||typeof data!=="string"||code.length>32768||data.length>32768)throw Error("Invalid account");
 const decode=(s:string)=>{
  if(encoding==="hex"){if(!/^(?:[0-9a-fA-F]{2})+$/.test(s))throw Error("Invalid hex");return Cell.fromBase64(Buffer.from(s,"hex").toString("base64"))}
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(s))throw Error("Invalid BOC");return Cell.fromBase64(s);
 };
 const c=decode(code),d=decode(data);
 const actual=r5WalletData(c,d,version==="v5r1",false);
 if(actual.version!==version||actual.walletId!==walletId||actual.pub.toString("hex")!==pub)throw Error("Account key or version mismatch");
 return d.hash().toString("hex");
}
export async function checkTestnetWalletAccount(wallet:string,pub:string,walletId:number,read:Read=fetch,version:R5WalletVersion="v4r2"):Promise<boolean>{
 try{
  if(!/^0:[0-9a-f]{64}$/.test(wallet)||! /^[0-9a-f]{64}$/.test(pub)||!Number.isInteger(walletId)||walletId<0||walletId>0xffffffff)return false;
  const endpoints=["https://testnet.toncenter.com/api/v2/getAddressInformation?address="+encodeURIComponent(wallet),"https://testnet.tonapi.io/v2/blockchain/accounts/"+encodeURIComponent(wallet)];
  const responses=await Promise.all(endpoints.map(url=>read(url,{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(5000),headers:{Accept:"application/json"}})));
  const values=await Promise.all(responses.map(async r=>{if(!r.ok)throw Error("Account unavailable");const s=await r.text();if(s.length>131072)throw Error("Oversized response");return JSON.parse(s)}));
  const [center,api]=values,c=center?.result;
  if(center?.ok!==true||c?.state!=="active"||c?.suspended===true||api?.status!=="active"||api?.address!==wallet)return false;
  const now=Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(c.sync_utime)||c.sync_utime>now+5||c.sync_utime<now-60)return false;
  // Require same observed account data, rejecting concurrent changes until a new proof.
  return state(c.code,c.data,"base64",pub,walletId,version)===state(api.code,api.data,"hex",pub,walletId,version);
 }catch{return false}
}
