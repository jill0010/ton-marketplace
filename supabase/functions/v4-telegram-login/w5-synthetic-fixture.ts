// Official W5R1 compiled code fixture from ton-blockchain/wallet-contract-v5, pinned commit 4fab977f4fae3a37c1aac216ed2b7e611a9bc2af. Synthetic keys only.
import {Buffer} from "node:buffer";
import {Cell,beginCell,storeStateInit,contractAddress} from "@ton/core";
const sha=async(x:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",Uint8Array.from(x)));
export const w5Code=Cell.fromBoc(Buffer.from("b5ee9c7241021401000281000114ff00f4a413f4bcf2c80b01020120020d020148030402dcd020d749c120915b8f6320d70b1f2082106578746ebd21821073696e74bdb0925f03e082106578746eba8eb48020d72101d074d721fa4030fa44f828fa443058bd915be0ed44d0810141d721f4058307f40e6fa1319130e18040d721707fdb3ce03120d749810280b99130e070e2100f020120050c020120060902016e07080019adce76a2684020eb90eb85ffc00019af1df6a2684010eb90eb858fc00201480a0b0017b325fb51341c75c875c2c7e00011b262fb513435c280200019be5f0f6a2684080a0eb90fa02c0102f20e011e20d70b1f82107369676ebaf2e08a7f0f01e68ef0eda2edfb218308d722028308d723208020d721d31fd31fd31fed44d0d200d31f20d31fd3ffd70a000af90140ccf9109a28945f0adb31e1f2c087df02b35007b0f2d0845125baf2e0855036baf2e086f823bbf2d0882292f800de01a47fc8ca00cb1f01cf16c9ed542092f80fde70db3cd81003f6eda2edfb02f404216e926c218e4c0221d73930709421c700b38e2d01d72820761e436c20d749c008f2e09320d74ac002f2e09320d71d06c712c2005230b0f2d089d74cd7393001a4e86c128407bbf2e093d74ac000f2e093ed55e2d20001c000915be0ebd72c08142091709601d72c081c12e25210b1e30f20d74a111213009601fa4001fa44f828fa443058baf2e091ed44d0810141d718f405049d7fc8ca0040048307f453f2e08b8e14038307f45bf2e08c22d70a00216e01b3b0f2d090e2c85003cf1612f400c9ed54007230d72c08248e2d21f2e092d200ed44d0d2005113baf2d08f54503091319c01810140d721d70a00f2e08ee2c8ca0058cf16c9ed5493f2c08de20010935bdb31e1d74cd0b4d6c35e","hex"))[0];
export const w5Id=2147483645;
export function w5Data(pub:Buffer,id=w5Id,seq=0,allowed=true,extension=false){
 return beginCell().storeBit(allowed).storeUint(seq,32).storeUint(id,32).storeBuffer(pub).storeBit(extension).endCell();
}
export async function w5Fixture(opts:{id?:number,allowed?:boolean,seq?:number,extension?:boolean,code?:Cell,domain?:string;fixturePayload?:string;fixtureNow?:number}={}){
 const now=opts.fixtureNow??1700000000,payload=opts.fixturePayload??("offchain-test-v1:"+"a".repeat(64));
 const key=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 const pub=Buffer.from(await crypto.subtle.exportKey("raw",key.publicKey));
 const init={code:opts.code??w5Code,data:w5Data(pub,opts.id??w5Id,opts.seq??0,opts.allowed??true,opts.extension??false)};
 const address=contractAddress(0,init);
 const domain=opts.domain??"freegment.com",domainBytes=Buffer.from(domain,"utf8");
 const wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8);dl.writeUInt32LE(domainBytes.length);ts.writeBigUInt64LE(BigInt(now));
 const digest=await sha(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect"),await sha(Buffer.concat([Buffer.from("ton-proof-item-v2/"),wc,address.hash,dl,domainBytes,ts,Buffer.from(payload)]))]));
 return {network:"-3",address:address.toRawString(),public_key:pub.toString("hex"),state_init:beginCell().store(storeStateInit(init)).endCell().toBoc().toString("base64"),proof:{domain:{value:domain,lengthBytes:domainBytes.length},payload,timestamp:now,signature:Buffer.from(await crypto.subtle.sign("Ed25519",key.privateKey,digest)).toString("base64")}};
}
