import {Address,Cell,contractAddress,loadStateInit} from "npm:@ton/core@0.63.1";
import {Buffer} from "node:buffer";
export const AD_LANGUAGES=["en","ru","ja","fr","es","zh","zh-TW","ar"] as const;
export const AD_PLACEMENTS=["L1","L2","L3","L4","L5","L6","R1","R2","R3","R4","R5","R6","mobile"] as const;
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function languages(v:unknown):string[]{
 if(!Array.isArray(v)||v.length<1||v.length>8||new Set(v).size!==v.length||v.some(x=>typeof x!=="string"||!AD_LANGUAGES.some(l=>l===x)))throw Error("Invalid target languages");
 return v;
}
export function safeTarget(v:unknown,allowInternal=false):string{
 if(typeof v!=="string"||v.length>1024||/[\s\\\u0000-\u001f]/u.test(v))throw Error("Invalid link");
 if(allowInternal&&["/","/ads","/premium","/assets","/about","/support"].includes(v))return v;
 const u=new URL(v);
 if(u.protocol!=="https:"||u.username||u.password||u.port||!u.hostname.includes(".")||/^\d+(?:\.\d+)+$/.test(u.hostname)||/\.(local|internal|localhost|test|invalid)$/.test(u.hostname))throw Error("HTTPS public link required");
 return u.href;
}
export function amountNano(v:unknown):string{
 if(typeof v!=="string"||!/^[1-9][0-9]{0,15}$/.test(v)||BigInt(v)>1000000000000000n)throw Error("Invalid amount");
 return v;
}
export function contentFields(v:Record<string,unknown>,official=false){
 const title=typeof v.title==="string"?v.title.trim():"",description=typeof v.description==="string"?v.description.trim():"";
 if(!title||title.length>80||description.length>180)throw Error("Invalid title or description");
 return {title,description,target_url:safeTarget(v.target_url,official),languages:languages(v.languages)};
}
export function matchesLanguage(target:string[],language:string):boolean{return AD_LANGUAGES.some(l=>l===language)&&target.includes(language);}

const rawWallet=/^0:[0-9a-f]{64}$/;
export const ADS_SIGN_DOMAIN="ton-marketplace-cvj.pages.dev";
// Standard wallet code hashes and key offsets from TON wallet specifications.
// Do not accept a caller-supplied public key or a custom wallet layout.
const walletKeyOffsets:Record<string,number>={
 "a0cfc2c48aee16a271f2cfc0b7382d81756cecb1017d077faaab3bb602f6868c":32,
 "d4902fcc9fad74698fa8e353220a68da0dcf72e32bcb2eb9ee04217c17d3062c":32,
 "587cc789eff1c84f46ec3797e45fc809a14ff5ae24f1e0c7a6a99cc9dc9061ff":32,
 "5c9a5e68c108e18721a07c42f9956bfb39ad77ec6d624b60c576ec88eee65329":32,
 "fe9530d3243853083ef2ef0b4c2908c0abf6fa1c31ea243aacaa5bf8c7d753f1":32,
 "b61041a58a7980b946e8fb9e198e3c904d24799ffa36574ea4251c41a566f581":64,
 "84dafa449f98a6987789ba232358072bc0f76dc4524002a5d0918b9a75d2d599":64,
 "feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0":64,
 "20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f":65
};
export type TransferIntent={id:string;actor:string;from:string;to:string;amount:string;expires:number};
export function adsTransferText(i:TransferIntent){
 if(!UUID.test(i.id)||!UUID.test(i.actor)||!rawWallet.test(i.from)||!rawWallet.test(i.to)||i.from===i.to||!Number.isSafeInteger(i.expires)||i.expires<1)throw Error("Invalid transfer intent");
 const n=BigInt(amountNano(i.amount));
 const value=(n/1000000000n).toString()+"."+(n%1000000000n).toString().padStart(9,"0");
 return ["NFT Market Ads: transfer prepaid advertising credit","Network: TON mainnet (-239)","From: "+i.from,"To: "+i.to,"Amount: "+value+" TON ("+i.amount+" nanoTON)","Credit is not withdrawable; no blockchain payment","Request: "+i.id,"Session: "+i.actor,"Expires UTC: "+new Date(i.expires*1000).toISOString()].join("\n");
}
export async function adsSignDigest(address:string,domain:string,timestamp:number,text:string){
 const a=Address.parseRaw(address),d=Buffer.from(domain,"utf8"),p=Buffer.from(text,"utf8");
 const wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8),pl=Buffer.alloc(4);
 wc.writeInt32BE(a.workChain);dl.writeUInt32BE(d.length);ts.writeBigUInt64BE(BigInt(timestamp));pl.writeUInt32BE(p.length);
 const bytes=Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect/sign-data/"),wc,a.hash,dl,d,ts,Buffer.from("txt"),pl,p]);
 return new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(bytes)));
}
export async function verifyAdsTransfer(i:TransferIntent,proof:unknown,stateInitB64:unknown,now=Math.floor(Date.now()/1000)){
 const text=adsTransferText(i);
 if(!proof||typeof proof!=="object"||typeof stateInitB64!=="string"||stateInitB64.length>100000)throw Error("Invalid signature");
 const p=proof as Record<string,unknown>,payload=p.payload as Record<string,unknown>|null;
 if(p.domain!==ADS_SIGN_DOMAIN||p.address!==i.from||typeof p.timestamp!=="number"||!Number.isSafeInteger(p.timestamp)||p.timestamp<now-180||p.timestamp>now+5||i.expires<now||i.expires>now+180||p.timestamp>i.expires||p.timestamp<i.expires-185||payload?.type!=="text"||payload.text!==text||typeof p.signature!=="string")throw Error("Transfer proof mismatch");
 if(payload.network!==undefined&&payload.network!=="-239")throw Error("Wrong network");
 if(payload.from!==undefined&&(typeof payload.from!=="string"||Address.parse(payload.from).toRawString()!==i.from))throw Error("Wrong signer");
 const sig=Buffer.from(p.signature,"base64");
 if(sig.length!==64||sig.toString("base64")!==p.signature)throw Error("Invalid signature encoding");
 const init=loadStateInit(Cell.fromBase64(stateInitB64).beginParse());
 if(!init.code||!init.data||contractAddress(0,init).toRawString()!==i.from)throw Error("Wallet StateInit mismatch");
 const offset=walletKeyOffsets[init.code.hash().toString("hex")];
 if(offset===undefined)throw Error("Unsupported wallet contract");
 const slice=init.data.beginParse();slice.skip(offset);const publicKey=slice.loadBuffer(32);
 const key=await crypto.subtle.importKey("raw",new Uint8Array(publicKey),{name:"Ed25519"},false,["verify"]);
 const digest=await adsSignDigest(i.from,ADS_SIGN_DOMAIN,p.timestamp,text);
 if(!await crypto.subtle.verify({name:"Ed25519"},key,new Uint8Array(sig),digest))throw Error("Invalid wallet signature");
 return Buffer.from(await crypto.subtle.digest("SHA-256",new Uint8Array(Buffer.concat([Buffer.from(digest),sig])))).toString("hex");
}
