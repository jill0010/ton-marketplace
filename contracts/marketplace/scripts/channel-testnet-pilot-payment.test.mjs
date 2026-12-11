import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {reconstructPilotCandidate,parsePilotCliResult} from "./channel-testnet-pilot-payment.mjs";
import {buildChannelCandidate} from "./channel-escrow-candidate.mjs";
const raw=x=>"0:"+x.repeat(64),code=beginCell().storeUint(17,8).endCell();
const order={id:"12345678-1234-1234-1234-123456789abc",state:"pilot_locked",networkGlobalId:-3,buyerWallet:raw("a"),sellerWallet:raw("b"),chatId:"-100123",recipientTelegramId:"111",buyerTelegramId:"111",sellerTelegramId:"222",priceNano:"10000000",feeBps:0,payUntil:1700000300};
const cfg={code,reviewedCodeHash:code.hash().toString("hex"),treasury:raw("c"),validatorKeys:["1".repeat(64),"2".repeat(64),"3".repeat(64)],recipientBindingKey:Buffer.alloc(32,7),now:1700000000};
test("locked pilot derives same reviewed ABI; wrong network or code fails",()=>{
 assert.equal(buildChannelCandidate(order,cfg).totalNano,"210000000");
 assert.throws(()=>buildChannelCandidate({...order,networkGlobalId:-239},cfg));
 assert.throws(()=>reconstructPilotCandidate(order,code,Buffer.alloc(32,7),1700000000),/Candidate code not pinned/);
 assert.throws(()=>reconstructPilotCandidate({...order,state:"reserved"},code,Buffer.alloc(32,7),1700000000),/locked private/);
});

test("CLI result parser accepts only one explicit pilot result",()=>{
 assert.equal(parsePilotCliResult('[{"result":true}]'),"t");
 assert.equal(parsePilotCliResult('[{"result":false}]'),"f");
 assert.equal(parsePilotCliResult('{"rows":[{"result":{"networkGlobalId":-3}}]}'),'{"networkGlobalId":-3}');
 for(const bad of ['[]','[{"other":true}]','[{"result":null}]','[{"result":true},{"result":true}]','[{"result":true,"other":true}]','{"error":"denied"}'])assert.throws(()=>parsePilotCliResult(bad));
});

test("admitted historical anchor avoids lookupBlock but requires matching account and shard",async()=>{
 const {admittedPilotBlockLocators}=await import("./channel-testnet-pilot-payment.mjs");
 const candidate={orderId:"test-order",vault:"0:"+"a".repeat(64),buyer:"0:"+"b".repeat(64)};
 const mc={workchain:-1,shard:"8000000000000000",seqno:103429183,root_hash:"c".repeat(64),file_hash:"d".repeat(64)};
 const shard={workchain:0,shard:"8000000000000000",seqno:108000000,root_hash:"e".repeat(64),file_hash:"f".repeat(64)};
 const admitted={orderId:candidate.orderId,vault:candidate.vault,networkGlobalId:-3,paymentAuthenticated:true,syntheticFixtureOnly:false,buyerTransactionHash:"1".repeat(64),buyerMasterchainBlock:"(-1,8000000000000000,103429183):"+mc.root_hash+":"+mc.file_hash};
 const t={hash:admitted.buyerTransactionHash,mc_block_seqno:mc.seqno,block_ref:{workchain:0,shard:shard.shard,seqno:shard.seqno}};
 let calls=0;
 const fetcher=async(url)=>{calls++;assert.ok(url.includes("testnet.tonapi.io/v2/liteserver/get_account_state/"));return Response.json({id:mc,shardblk:shard})};
 const result=await admittedPilotBlockLocators({t,address:candidate.buyer,candidate,admitted,fetcher});
 assert.ok(result.shard.includes("108000000"));assert.equal(calls,1);
 await assert.rejects(()=>admittedPilotBlockLocators({t:{...t,mc_block_seqno:1},address:candidate.buyer,candidate,admitted,fetcher}));
 await assert.rejects(()=>admittedPilotBlockLocators({t:{...t,block_ref:{...t.block_ref,seqno:1}},address:candidate.buyer,candidate,admitted,fetcher}));
 await assert.rejects(()=>admittedPilotBlockLocators({t:{...t,hash:"2".repeat(64)},address:candidate.buyer,candidate,admitted,fetcher}));
});

test("V2 reconstruction requires explicit reviewed code enrollment and rejects the existing refund pilot",async()=>{
 const {reconstructV2PilotCandidate}=await import("./channel-testnet-pilot-payment.mjs");
 const p={...order,escrowVersion:2,reviewedCodeHash:code.hash().toString("hex")};
 const x=reconstructV2PilotCandidate(p,code,Buffer.alloc(32,7),1700000000);
 assert.equal(x.candidate.escrowVersion,2);
 assert.equal(x.candidate.body.beginParse().loadUint(32),0x43480201);
 for(const patch of [{escrowVersion:1},{reviewedCodeHash:"f".repeat(64)},{id:"06058983-0d06-4c8a-ae44-3544d24748fd"},{state:"reserved"}])assert.throws(()=>reconstructV2PilotCandidate({...p,...patch},code,Buffer.alloc(32,7),1700000000));
});
