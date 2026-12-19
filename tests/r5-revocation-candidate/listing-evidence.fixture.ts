import {Buffer} from "node:buffer";
import {Cell,beginCell,contractAddress,storeStateInit} from "@ton/core";
import {listingFixtureDomain,verifyListingFixtureProof} from "./listing-proof.review.ts";
import {listingFixturePayload,reviewListingEvidence,reportBytes,type ListingIntent,type ObserverReport,type SignedReport} from "./listing-evidence.review.ts";
// Canonical wallet code BOCs from ton-org/ton, MIT, Copyright (c) Whales Corp.
// https://github.com/ton-org/ton/blob/main/LICENSE
const v4=Cell.fromBase64("te6ccgECFAEAAtQAART/APSkE/S88sgLAQIBIAIDAgFIBAUE+PKDCNcYINMf0x/THwL4I7vyZO1E0NMf0x/T//QE0VFDuvKhUVG68qIF+QFUEGT5EPKj+AAkpMjLH1JAyx9SMMv/UhD0AMntVPgPAdMHIcAAn2xRkyDXSpbTB9QC+wDoMOAhwAHjACHAAuMAAcADkTDjDQOkyMsfEssfy/8QERITAubQAdDTAyFxsJJfBOAi10nBIJJfBOAC0x8hghBwbHVnvSKCEGRzdHK9sJJfBeAD+kAwIPpEAcjKB8v/ydDtRNCBAUDXIfQEMFyBAQj0Cm+hMbOSXwfgBdM/yCWCEHBsdWe6kjgw4w0DghBkc3RyupJfBuMNBgcCASAICQB4AfoA9AQw+CdvIjBQCqEhvvLgUIIQcGx1Z4MesXCAGFAEywUmzxZY+gIZ9ADLaRfLH1Jgyz8gyYBA+wAGAIpQBIEBCPRZMO1E0IEBQNcgyAHPFvQAye1UAXKwjiOCEGRzdHKDHrFwgBhQBcsFUAPPFiP6AhPLassfyz/JgED7AJJfA+ICASAKCwBZvSQrb2omhAgKBrkPoCGEcNQICEekk30pkQzmkD6f+YN4EoAbeBAUiYcVnzGEAgFYDA0AEbjJftRNDXCx+AA9sp37UTQgQFA1yH0BDACyMoHy//J0AGBAQj0Cm+hMYAIBIA4PABmtznaiaEAga5Drhf/AABmvHfaiaEAQa5DrhY/AAG7SB/oA1NQi+QAFyMoHFcv/ydB3dIAYyMsFywIizxZQBfoCFMtrEszMyXP7AMhAFIEBCPRR8qcCAHCBAQjXGPoA0z/IVCBHgQEI9FHyp4IQbm90ZXB0gBjIywXLAlAGzxZQBPoCFMtqEssfyz/Jc/sAAgBsgQEI1xj6ANM/MFIkgQEI9Fnyp4IQZHN0cnB0gBjIywXLAlAFzxZQA/oCE8tqyx8Syz/Jc/sAAAr0AMntVA==");
const v5=Cell.fromBoc(Buffer.from("b5ee9c7241021401000281000114ff00f4a413f4bcf2c80b01020120020d020148030402dcd020d749c120915b8f6320d70b1f2082106578746ebd21821073696e74bdb0925f03e082106578746eba8eb48020d72101d074d721fa4030fa44f828fa443058bd915be0ed44d0810141d721f4058307f40e6fa1319130e18040d721707fdb3ce03120d749810280b99130e070e2100f020120050c020120060902016e07080019adce76a2684020eb90eb85ffc00019af1df6a2684010eb90eb858fc00201480a0b0017b325fb51341c75c875c2c7e00011b262fb513435c280200019be5f0f6a2684080a0eb90fa02c0102f20e011e20d70b1f82107369676ebaf2e08a7f0f01e68ef0eda2edfb218308d722028308d723208020d721d31fd31fd31fed44d0d200d31f20d31fd3ffd70a000af90140ccf9109a28945f0adb31e1f2c087df02b35007b0f2d0845125baf2e0855036baf2e086f823bbf2d0882292f800de01a47fc8ca00cb1f01cf16c9ed542092f80fde70db3cd81003f6eda2edfb02f404216e926c218e4c0221d73930709421c700b38e2d01d72820761e436c20d749c008f2e09320d74ac002f2e09320d71d06c712c2005230b0f2d089d74cd7393001a4e86c128407bbf2e093d74ac000f2e093ed55e2d20001c000915be0ebd72c08142091709601d72c081c12e25210b1e30f20d74a111213009601fa4001fa44f828fa443058baf2e091ed44d0810141d718f405049d7fc8ca0040048307f453f2e08b8e14038307f45bf2e08c22d70a00216e01b3b0f2d090e2c85003cf1612f400c9ed54007230d72c08248e2d21f2e092d200ed44d0d2005113baf2d08f54503091319c01810140d721d70a00f2e08ee2c8ca0058cf16c9ed5493f2c08de20010935bdb31e1d74cd0b4d6c35e","hex"))[0];
export const now=1800000000;
const hash=async(x:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",Uint8Array.from(x)));
export function assert(ok:unknown){if(!ok)throw Error("Assertion failed")}
async function fixture(version:"V4"|"V5",intent:ListingIntent,time:number,plugins=false){
 const kp=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 const key=Buffer.from(await crypto.subtle.exportKey("raw",kp.publicKey)),data=beginCell();
 if(version==="V5")data.storeBit(true);
 data.storeUint(0,32).storeUint(version==="V5"?2147483409:698983191,32).storeBuffer(key).storeBit(plugins);
 const init={code:version==="V5"?v5:v4,data:data.endCell()},addr=contractAddress(0,init);
 const exact={...intent,wallet:addr.toRawString()},payload=await listingFixturePayload(exact);
 const wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8);dl.writeUInt32LE(Buffer.byteLength(listingFixtureDomain));ts.writeBigUInt64LE(BigInt(time));
 const digest=await hash(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect"),await hash(Buffer.concat([Buffer.from("ton-proof-item-v2/"),wc,addr.hash,dl,Buffer.from(listingFixtureDomain),ts,Buffer.from(payload)]))]));
 const signature=Buffer.from(await crypto.subtle.sign("Ed25519",kp.privateKey,digest)).toString("base64");
 return {intent:exact,body:{network:"-239",address:addr.toRawString(),state_init:beginCell().store(storeStateInit(init)).endCell().toBoc().toString("base64"),public_key:key.toString("hex"),proof:{timestamp:time,domain:{lengthBytes:Buffer.byteLength(listingFixtureDomain),value:listingFixtureDomain},payload,signature}}};
}

export const raw=(ch:string)=>"0:"+ch.repeat(64);
export const id=()=>crypto.randomUUID();
export async function setup(kind:ListingIntent["kind"]="username",version:"V4"|"V5"="V4",options:{time?:number;index?:string;item?:string}={}){
 const now=options.time??1800000000;
 const initial:ListingIntent={actor:id(),session:id(),request:id(),proofId:id(),observationId:id(),wallet:raw("a"),network:-239,kind,item:options.item??raw("b"),collection:raw("c"),index:options.index??"7",termsHash:"d".repeat(64),nonce:"e".repeat(64),issuedAt:now-1,expiresAt:now+100};
 const {intent,body}=await fixture(version,initial,now);
 const keys=await Promise.all([0,1].map(()=>crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as Promise<CryptoKeyPair>));
 const pins=keys.map((k,n)=>({source:"fixture-observer-"+n,key:k.publicKey}));
 const p=await verifyListingFixtureProof(body,now,await listingFixturePayload(intent));
 const report:ObserverReport={source:pins[0].source,intentHash:p.payload.slice("r5-listing-fixture-v1:".length),network:-239,kind,item:intent.item,collection:intent.collection,index:intent.index,owner:intent.wallet,walletKey:p.publicKey,walletCodeHash:p.walletCodeHash,itemCodeHash:"a".repeat(64),blockHash:"b".repeat(64),observedAt:now,active:true,initialized:true};
 async function signed(n:number,change:Partial<ObserverReport>={}):Promise<SignedReport>{const r={...report,source:pins[n].source,...change};return {report:r,signature:new Uint8Array(await crypto.subtle.sign("Ed25519",keys[n].privateKey,reportBytes(r)))}}
 let reports=[await signed(0),await signed(1)],authority:{actor:string;session:string}|null={actor:intent.actor,session:intent.session},time=now,calls=0,seen=new Set<string>();
 const policy=[{kind,collection:intent.collection,itemCodeHash:report.itemCodeHash}];
 const ports={readAuthority:async()=>authority,readReports:async()=>reports,now:()=>time,admit:async(rows:{proof:Readonly<Record<string,unknown>>;observation:Readonly<Record<string,unknown>>})=>{
  calls++;assert(rows.proof.actor===intent.actor&&rows.proof.session_id===intent.session&&rows.proof.id===rows.observation.proof_id&&rows.observation.owner_wallet===intent.wallet&&rows.proof.terms_hash===intent.termsHash&&typeof rows.observation.evidence_hash==="string");
  if(seen.has(intent.request))return false;seen.add(intent.request);return true;
 }};
 return {intent,body,pins,policy,ports,signed,reports,run:(i=intent,b:Record<string,unknown>=body)=>reviewListingEvidence(i,b,pins,policy,ports),replace:(r:SignedReport[])=>{reports=r},revoke:()=>{authority=null},clock:(n:number)=>{time=n},calls:()=>calls};
}
