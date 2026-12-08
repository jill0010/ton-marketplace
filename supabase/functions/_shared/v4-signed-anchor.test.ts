import {Address,Cell} from "npm:@ton/core@0.63.1";
import {keyPairFromSeed,signVerify} from "npm:@ton/crypto@3.3.0";
import {Buffer} from "node:buffer";
import {buildSignedAnchor,type AnchorQuote} from "./v4-signed-anchor.ts";
const seed=Buffer.alloc(32,7),pair=keyPairFromSeed(seed),key=BigInt("0x"+pair.publicKey.toString("hex")),now=1800000000;
const q:AnchorQuote={network:-3,marketplace:"0:"+"1".repeat(64),buyer:"0:"+"2".repeat(64),productId:2n,anchorMicros:24000000n,listingExpiry:now+600,queryId:8001n,deadline:now+60,rateMicros:4000000n,observedAt:now,feeBps:300};
Deno.test("signed body matches exact V4 ABI and verifies",()=>{
 const result=buildSignedAnchor(q,seed,key,now),s=Cell.fromBase64(result.payload).beginParse();
 if(s.loadUint(32)!==0x71b0020D||s.loadUintBig(64)!==2n||s.loadCoins()!==6000000000n||s.loadUintBig(64)!==8001n||s.loadUint(32)!==q.deadline)throw Error("Incorrect payment body");
 const quote=s.loadRef(),signature=s.loadRef().beginParse().loadBuffer(64);s.endParse();
 const x=quote.beginParse();
 if(x.loadUint(32)!==0x56345131||x.loadInt(32)!==-3||!x.loadAddress().equals(Address.parse(q.marketplace))||!x.loadAddress().equals(Address.parse(q.buyer))||x.loadUintBig(64)!==2n||x.loadUintBig(64)!==24000000n||x.loadUint(32)!==q.listingExpiry||x.loadUintBig(64)!==q.queryId||x.loadUint(32)!==q.deadline||x.loadUintBig(64)!==q.rateMicros||x.loadUint(32)!==now||x.loadUint(16)!==300)throw Error("Quote ABI mismatch");
 x.endParse();if(!signVerify(quote.hash(),signature,pair.publicKey))throw Error("Bad signature");
});
Deno.test("reject wrong key, expired quote and invalid fee",()=>{
 for(const [input,k] of [[q,1n],[{...q,deadline:now+10},key],[{...q,feeBps:501},key]] as const){let rejected=false;try{buildSignedAnchor(input,seed,k,now)}catch{rejected=true}if(!rejected)throw Error("Accepted invalid quote");}
});
