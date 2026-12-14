import {Buffer} from "node:buffer";
import {keyPairFromSeed,sha256,sign} from "npm:@ton/crypto";
import {WalletContractV4} from "npm:@ton/ton";
import {beginCell,storeStateInit} from "npm:@ton/core";
import {verifyAdminSignData} from "./verify.ts";
Deno.test("real Ed25519 text signData binds state-init, wallet, domain, text and time",async()=>{
 const keys=keyPairFromSeed(Buffer.alloc(32,7));
 const wallet=WalletContractV4.create({workchain:0,publicKey:keys.publicKey});
 const init=beginCell().store(storeStateInit(wallet.init)).endCell().toBoc().toString("base64");
 const now=1700000000,expected={wallet:wallet.address.toRawString(),domain:"freegment.com",text:"Freegment Admin challenge: "+"a".repeat(64),issuedAt:now};
 const domain=Buffer.from(expected.domain),data=Buffer.from(expected.text),wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8),len=Buffer.alloc(4);
 dl.writeUInt32BE(domain.length);ts.writeBigUInt64BE(BigInt(now));len.writeUInt32BE(data.length);
 const hash=await sha256(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect/sign-data/"),wc,wallet.address.hash,dl,domain,ts,Buffer.from("txt"),len,data]));
 const result={address:expected.wallet,domain:expected.domain,timestamp:now,payload:{type:"text",text:expected.text},signature:sign(Buffer.from(hash),keys.secretKey).toString("base64")};
 if(!await verifyAdminSignData(result,init,expected,now))throw Error("valid proof rejected");
 for(const bad of [{...result,domain:"example.com"},{...result,payload:{type:"text",text:"changed"}},{...result,timestamp:now-181},{...result,signature:Buffer.alloc(64).toString("base64")},{...result,address:"0:"+"e".repeat(64)}])if(await verifyAdminSignData(bad,init,expected,now))throw Error("altered proof accepted");
 if(await verifyAdminSignData(result,init,expected,now+181)||await verifyAdminSignData(result,"invalid",expected,now))throw Error("invalid state-init or expired proof accepted");
});
