// REVIEW ONLY — derived from the checked-in Mini App TON Proof verifier at bc3e8609d914622c895e2e3d3447c52f880570e0.
// Isolated .invalid domain and purpose; never accept a real website proof or request a wallet signature.
import {Buffer} from "node:buffer";
import {Address,Cell,contractAddress,loadStateInit} from "@ton/core";
export const listingFixtureDomain="r5-listing.invalid";
const domainBytes=Buffer.from(listingFixtureDomain,"utf8");
const codes:Record<string,string>={
 "feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0":"V4R2",
 "20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f":"V5R1",
};
const hash=async(x:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",Uint8Array.from(x)));
export async function verifyListingFixtureProof(input:Record<string,unknown>,now:number,expectedPayload:string){
 const p=input.proof as Record<string,unknown>|null,domain=p?.domain as Record<string,unknown>|null;
 if(input.network!=="-239"||typeof input.address!=="string"||!/^0:[0-9a-f]{64}$/.test(input.address)||
 typeof input.state_init!=="string"||input.state_init.length>6144||!p||!domain||domain.value!==listingFixtureDomain||domain.lengthBytes!==domainBytes.length||
 typeof p.payload!=="string"||!/^r5-listing-fixture-v1:[0-9a-f]{64}$/.test(p.payload)||p.payload!==expectedPayload||typeof p.timestamp!=="number"||!Number.isSafeInteger(p.timestamp)||
 !Number.isSafeInteger(now)||p.timestamp<now-120||p.timestamp>now||typeof p.signature!=="string"||p.signature.length!==88)throw Error("Invalid proof");
 const root=Cell.fromBase64(input.state_init),slice=root.beginParse(),init=loadStateInit(slice);slice.endParse();
 if(root.isExotic||!init.code||!init.data||init.code.isExotic||init.data.isExotic||init.splitDepth!=null||init.special!=null||
 (init.libraries!=null&&init.libraries.size!==0))throw Error("Invalid StateInit");
 const version=codes[init.code.hash().toString("hex")],address=Address.parseRaw(input.address);
 if(!version||!contractAddress(0,init).equals(address))throw Error("Unsupported wallet");
 const data=init.data.beginParse();
 if(version==="V5R1"&&!data.loadBit())throw Error("Signing disabled in initial state");
 if(data.loadUint(32)!==0)throw Error("Noncanonical initial seqno");
 const walletId=data.loadUint(32);
 // Interpret V5 standard client context for mainnet, workchain 0, version 0.
 // Proof identifies the fixed key/address; it does not attest live chain state.
 if(version==="V5R1"&&((((walletId ^ -239)>>>0)&0xffff8000)>>>0)!==0x80000000)throw Error("Unsupported wallet context");
 const key=data.loadBuffer(32);if(data.loadBit())throw Error("Nonempty initial extensions");data.endParse();
 if(input.public_key!=null&&input.public_key!==key.toString("hex"))throw Error("Key mismatch");
 const signature=Buffer.from(p.signature,"base64");if(signature.length!==64||signature.toString("base64")!==p.signature)throw Error("Invalid signature");
 const wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8);wc.writeInt32BE(0);dl.writeUInt32LE(domainBytes.length);ts.writeBigUInt64LE(BigInt(p.timestamp));
 const digest=await hash(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect"),await hash(Buffer.concat([Buffer.from("ton-proof-item-v2/"),wc,address.hash,dl,domainBytes,ts,Buffer.from(p.payload)]))]));
 const verifier=await crypto.subtle.importKey("raw",Uint8Array.from(key),"Ed25519",false,["verify"]);
 if(!await crypto.subtle.verify("Ed25519",verifier,Uint8Array.from(signature),digest))throw Error("Bad signature");
 return {wallet:address.toRawString(),payload:p.payload,timestamp:p.timestamp,publicKey:key.toString("hex"),walletCodeHash:init.code.hash().toString("hex")};
}
