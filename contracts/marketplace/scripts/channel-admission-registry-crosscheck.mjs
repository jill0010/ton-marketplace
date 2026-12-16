// Cross-language serialization check against the actual locally compiled code.
import {readFileSync,writeFileSync} from "node:fs";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {beginCell,Dictionary} from "@ton/core";
import {prepareAdmissionPaymentReview,assembleAdmissionPaymentReview} from "./channel-admission-payment-review.mjs";
import {signApprovedStatement,aggregateQuorum} from "./v3-independent-signing.mjs";
import assert from "node:assert/strict";
import {Address,Cell} from "@ton/core";
import {deriveAdmissionIdentity} from "./channel-admission-registry.mjs";
import {admissionTermsCell,admissionQuoteCell} from "./channel-admission-payment-review.mjs";
const log=readFileSync(process.argv[2],"utf8");
function value(key){
 const rows=[...log.matchAll(new RegExp("^ADMISSION_FIXTURE_"+key+":\\s*(\\S+)","gm"))];
 assert.equal(rows.length,1,"Missing or ambiguous "+key);return rows[0][1];
}
const hex=s=>BigInt(s).toString(16).padStart(64,"0");
const codeHash=hex(value("CODE_HASH"));
const pending=[JSON.parse(readFileSync("build/ChannelAdmissionV1.json","utf8"))],matches=[];
while(pending.length){
 const v=pending.pop();
 if(v&&typeof v==="object"){pending.push(...Object.values(v));continue;}
 if(typeof v!=="string"||v.length<16||v.length>2*1024*1024)continue;
 try{
  const h=v.startsWith("0x")?v.slice(2):v;
  const cells=Cell.fromBoc(/^[0-9a-f]+$/i.test(h)&&h.length%2===0?Buffer.from(h,"hex"):Buffer.from(v,"base64"));
  if(cells.length===1&&!cells[0].isExotic&&cells[0].hash().toString("hex")===codeHash)matches.push(cells[0]);
 }catch{/* unrelated artifact field */}
}
assert.ok(matches.length,"Exact compiled code missing");
const result=deriveAdmissionIdentity("-1001234567890",{networkGlobalId:-3,mayDeploy:false,mayBroadcast:false,codeHash,validators:["1","2","3"].map(x=>x.repeat(64))},matches[0],Buffer.alloc(32,7));
assert.equal(result.assetCommitment,"07295502748cbdd4ff0747a5de1b4a434ef5f3b0a4e77a8590f62cf60e3f20d6");
assert.equal(result.dataHash,hex(value("DATA_HASH")));
assert.equal(result.address,Address.parse(value("ADDRESS")).toRawString());
assert.equal(result.mayBroadcast,false);
console.log("P3.1 Acton/Node compiled code, StateInit data hash and address match; offline only");
const seller=Address.parse(process.env.ADMISSION_FIXTURE_SELLER).toRawString(),buyer=Address.parse(process.env.ADMISSION_FIXTURE_BUYER).toRawString();
const terms=admissionTermsCell({networkGlobalId:-3,listed:true,admission:result.address,assetCommitment:result.assetCommitment,epoch:"7",seller,priceNano:"20000000000",reserveNano:"200000000",feeBps:0});
assert.equal(terms.hash().toString("hex"),hex(value("TERMS_HASH")));
const quote=admissionQuoteCell({networkGlobalId:-3,admission:result.address,termsHash:terms.hash().toString("hex"),orderId:"12345678-1234-1234-1234-000000000005",payUntil:1700000020,buyer,recipientCommitment:"4".repeat(64),amountNano:"20200000000"});
assert.equal(quote.hash().toString("hex"),hex(value("QUOTE_HASH")));
console.log("P3.3 Acton/Node canonical terms and quote hashes match; no signing or broadcast");

// Generate CI-only test from actual Node-assembled cells and compiled code.
// Public deterministic seeds, no network, never deploy outside emulator.
const seeds=["1","2","3"].map(x=>x.repeat(64));
const validators=seeds.map(s=>createPublicKey(createPrivateKey({key:Buffer.from("302e020100300506032b657004220420"+s,"hex"),type:"pkcs8",format:"der"})).export({type:"spki",format:"der"}).subarray(-32).toString("hex"));
const emuSeller=Address.parse(value("EMU_SELLER")).toRawString(),emuBuyer=Address.parse(value("EMU_BUYER")).toRawString(),emuOther=Address.parse(value("EMU_OTHER")).toRawString();
const policy={networkGlobalId:-3,mayDeploy:false,mayBroadcast:false,codeHash,validators},namespaceKey=Buffer.alloc(32,7),recipientKey=Buffer.alloc(32,8),code=matches[0],now=1700000000;
const candidate=deriveAdmissionIdentity("-1001234567890",policy,code,namespaceKey);
const uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0"),iso=n=>new Date(n*1000).toISOString();
const termsFields={networkGlobalId:-3,listed:true,admission:candidate.address,assetCommitment:candidate.assetCommitment,epoch:"7",seller:emuSeller,priceNano:"20000000000",reserveNano:"200000000",feeBps:0};
const termsCell=admissionTermsCell(termsFields);
const chain={...termsFields,codeHash,acceptedPrincipalNano:"0",termsHash:termsCell.hash().toString("hex")};
function payment(wallet,n){
 const snapshot={registry_network:-3,payment_enabled:false,may_broadcast:false,intent_id:uid(n+10),purchase_epoch:uid(2),policy_revision:uid(3),buyer_session:uid(n+20),recipient_session:uid(n+20),buyer_id:String(n+100),seller_id:"222",recipient_id:String(n+100),recipient_username:"buyer"+n,buyer_wallet:wallet,seller_wallet:emuSeller,chat_id:candidate.chatId,admission_address:candidate.address,asset_commitment:candidate.assetCommitment,code_hash:codeHash,data_hash:candidate.dataHash,price_nano:"20000000000",reserve_nano:"200000000",fee_bps:0,expires_at:iso(now+600),buyer_wallet_expires_at:iso(now+600),recipient_verified_at:iso(now-20)};
 const review={id:uid(n),consumedAt:null,paymentEnabled:false,maySign:false,mayBroadcast:false,snapshot,observedAt:iso(now-2),createdAt:iso(now-1),expiresAt:iso(now+20)};
 const input={review,registryRecords:[candidate],policy,code,namespaceKey,recipientKey,chain,now};
 const p=prepareAdmissionPaymentReview(input),packets=seeds.map((s,i)=>signApprovedStatement(p.quote,p.report.quoteHash,i,s));
 return {p,assembled:assembleAdmissionPaymentReview(input,p,packets)};
}
const pa=payment(emuBuyer,5),pb=payment(emuOther,6);
const pubSigs=aggregateQuorum(termsCell,validators,seeds.map((s,i)=>signApprovedStatement(termsCell,termsCell.hash().toString("hex"),i,s)));
const publish=beginCell().storeUint(0x43410101,32).storeRef(termsCell).storeRef(pubSigs).endCell();
const invalid=beginCell().storeUint(0x43410102,32).storeRef(pa.p.quote).storeRef(beginCell().storeDict(Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.Cell())).endCell()).endCell();
const boc=c=>c.toBoc().toString("hex");
const data=beginCell().storeUint(BigInt("0x"+candidate.assetCommitment),256).storeInt(-3,32);
const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
validators.forEach((k,i)=>keys.set(i,BigInt("0x"+k)));
const empty=beginCell().endCell(),refund=beginCell().storeBit(false).storeBit(false).storeBit(false).storeCoins(0).storeCoins(0).storeCoins(0).storeCoins(0).endCell();
const storage=data.storeDict(keys).storeUint(0,64).storeBit(false).storeRef(empty).storeRef(empty).storeUint(0,64).storeCoins(0).storeCoins(0).storeUint(0,64).storeRef(refund).endCell();
assert.equal(storage.hash().toString("hex"),candidate.dataHash);
const generated=`// Generated from Node-assembled BOCs in CI; emulator only.
import "@acton/build"
import "@acton/fmt"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/ChannelAdmissionV1"

get fun \`test Node assembled admission payment payload executes on compiled contract\`() {
    testing.setNow(1700000000);
    val seller=testing.treasury("p33AssemblySeller").address;
    val a=testing.treasury("p33AssemblyBuyer").address;
    val b=testing.treasury("p33AssemblyOther").address;
    val state:ContractState={code:build("ChannelAdmissionV1"),data:parseCellFromHex("${boc(storage)}")};
    val dest=AutoDeployAddress {workchain:0,stateInit:state};
    val gate=dest.calculateAddress();
    expect(net.send(seller,createMessage({bounce:false,value:grams("1"),dest}))).toHaveSuccessfulDeploy({to:gate});
    expect(net.send(seller,createMessage({bounce:BounceMode.RichBounce,value:grams("0.1"),dest:gate,body:parseCellFromHex("${boc(publish)}")}))).toHaveSuccessfulTx({to:gate});
    expect(net.send(a,createMessage({bounce:BounceMode.RichBounce,value:grams("20.2"),dest:gate,body:parseCellFromHex("${boc(invalid)}")}))).toHaveFailedTx({to:gate,exitCode:851});
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(0);
    expect(net.send(a,createMessage({bounce:BounceMode.RichBounce,value:grams("20.2"),dest:gate,body:parseCellFromHex("${boc(pa.assembled.body)}")}))).toHaveSuccessfulTx({to:gate});
    expect(net.send(b,createMessage({bounce:BounceMode.RichBounce,value:grams("20.2"),dest:gate,body:parseCellFromHex("${boc(pb.assembled.body)}")}))).toHaveSuccessfulTx({to:gate});
    expect(net.send(a,createMessage({bounce:BounceMode.RichBounce,value:grams("20.2"),dest:gate,body:parseCellFromHex("${boc(pa.assembled.body)}")}))).toHaveSuccessfulTx({to:gate});
    expect(net.runGetMethod<coins>(gate,"channelAdmissionAccepted")).toEqual(grams("20.2"));
    expect(net.runGetMethod<coins>(gate,"channelAdmissionRejected")).toEqual(grams("40.4"));
    expect(net.runGetMethod<uint64>(gate,"channelAdmissionRejectedCount")).toEqual(2);
    val winner=net.runGetMethod<ChannelAdmissionReceipt?>(gate,"channelAdmissionWinner");
    assert(winner!=null) throw 900;
    expect(winner.payer).toEqual(a);
    expect(winner.orderId).toEqual(0x12345678123412341234000000000005);
}
`;
writeFileSync("tests/channel-admission-node-generated.test.tolk",generated,{flag:"wx"});
console.log("P3.3 generated complete signed Node BOCs for actual compiled emulator acceptance");
