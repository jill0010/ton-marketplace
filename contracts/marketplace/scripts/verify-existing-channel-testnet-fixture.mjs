// Exact previously funded synthetic fixture only. No wallet, signing, or DB.
import {Address,Cell,Dictionary,beginCell,contractAddress,loadAccount} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {isAbsolute} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {fetchHistoricalTestnetBlock,fetchCurrentTestnetVaultProof} from "./v3-testnet-live-proof-acquire.mjs";
import {verifyTestnetShardAccount,parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {verifyTestnetMasterchainAnchor} from "./v3-testnet-masterchain-proof.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {authenticatedBlockGenUtime} from "./v3-testnet-current-vault-proof.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {inspectChannelPaymentCells} from "./channel-escrow-candidate.mjs";
import {inspectChannelFundedPostState} from "./channel-payment-proof.mjs";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
const P=Object.freeze({"runId":"48514785071","jobId":"149041944694","commit":"f03e97326851ed9baf0b9c93c6e5405b2f31f006","networkGlobalId":-3,"vault":"0:1a9a05edf72cff648fc0ff863d5bed7823d6c9bd1a476ebe1c851e35c7044ef2","codeHash":"bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e","initialDataHash":"ae15a66878099d695582a4ab6cc938e82188372589d6b5b402e1afc48d6a4de4","order":"48514785071","fundedAt":1796895015,"deadline":1796895303,"buyer":"0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0","seller":"0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu","priceNano":"10000000","reserveNano":"200000000","operatorDepositNano":"200000000","workflowConclusion":"success","independentFinality":false,"settlementCompleted":false});
const hash=c=>c.hash().toString("hex"),raw=s=>Address.parse(s).toRawString();
const assert=(x,m)=>{if(!x)throw Error(m)};
const hex=s=>{assert(typeof s==="string","Missing hash");if(/^[0-9a-f]{64}$/i.test(s))return s.toLowerCase();const b=Buffer.from(s,"base64");assert(b.length===32&&b.toString("base64")===s,"Invalid hash");return b.toString("hex")};
function blockParts(id){const m=/^\((-?\d+),([0-9A-F]{16}),(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(id);assert(m,"Invalid block");return {seqno:Number(m[3]),rootHash:m[4].toLowerCase(),fileHash:m[5].toLowerCase()}}
export function reconstructFixture(code){
 assert(hash(code)===P.codeHash,"Compiled fixture code changed");
 const buyer=Address.parse(P.buyer),seller=Address.parse(P.seller),nonce=BigInt(P.order);
 const commitment=beginCell().storeUint(0x43484631,32).storeUint(nonce,128).endCell().hash();
 const parties=beginCell().storeAddress(buyer).storeAddress(seller).storeAddress(buyer).endCell();
 const terms=beginCell().storeUint(nonce,128).storeBuffer(commitment).storeCoins(10000000n).storeCoins(200000000n).storeUint(0,16).storeUint(P.deadline,64).storeInt(-3,32).endCell();
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 ["91583129736447748137358088811709055138823580345195037503481727538127505440433","86538561694385596698203718321630176019928528025319316782943817652228733931955","21426681939528249340441595822601297168026381293261918731440585434661929731111"].forEach((x,i)=>keys.set(i,BigInt(x)));
 const data=beginCell().storeRef(parties).storeRef(terms).storeDict(keys).storeUint(0,8).storeUint(0,64).storeUint(0,256).endCell();
 const stateInit={code,data};
 assert(hash(data)===P.initialDataHash&&contractAddress(0,stateInit).toRawString()===P.vault,"Pinned fixture StateInit mismatch");
 const id=nonce.toString(16).padStart(32,"0");
 const orderId=id.slice(0,8)+"-"+id.slice(8,12)+"-"+id.slice(12,16)+"-"+id.slice(16,20)+"-"+id.slice(20);
 const body=beginCell().storeUint(0x43480101,32).storeUint(nonce,128).endCell();
 return {orderId,networkGlobalId:-3,vault:P.vault,buyer:buyer.toRawString(),seller:seller.toRawString(),priceNano:P.priceNano,reserveNano:P.reserveNano,totalNano:"210000000",payUntil:P.deadline,codeHash:P.codeHash,stateInit,bodyHash:hash(body),mayBroadcast:false};
}
export async function reviewExistingFixtureState({binary,config,historicalLocators,rawProofSnapshot,acquireLive}){
 assert(isAbsolute(binary)&&isAbsolute(config),"Absolute pinned Testnet Lite Client/config required");
 const reader=createFixtureLocatorReader({snapshot:historicalLocators});
 const get=reader.get;
 const rawReader=createFixtureRawReader({snapshot:rawProofSnapshot});
 const receipt=await get("/api/v3/transactions",{account:P.vault,start_utime:P.fundedAt-1,end_utime:P.fundedAt+1,limit:10});
 const rows=receipt.transactions?.filter(t=>t.now===P.fundedAt&&raw(t.account)===P.vault&&t.in_msg?.source&&raw(t.in_msg.source)===raw(P.buyer)&&String(t.in_msg.value)==="210000000");
 assert(rows?.length===1,"Exact fixture receipt missing or ambiguous");
 const vt=rows[0],msg=hex(vt.in_msg.hash);
 const dispatch=await get("/api/v3/transactionsByMessage",{msg_hash:msg,direction:"out",limit:10});
 const src=dispatch.transactions?.filter(t=>raw(t.account)===raw(P.buyer));
 assert(src?.length===1,"Exact buyer transaction missing or ambiguous");
 async function lookup(workchain,shard,seqno){
  assert(Number.isSafeInteger(seqno)&&seqno>0,"Invalid block height");
  const signed=BigInt.asIntN(64,BigInt("0x"+shard)).toString();
  const j=await get("/api/v2/lookupBlock",{workchain,shard:signed,seqno});
  assert(j.ok===true&&j.result?.workchain===workchain&&j.result.seqno===seqno,"Lookup mismatch");
  return parseLiteBlockId("("+workchain+","+shard+","+seqno+"):"+hex(j.result.root_hash)+":"+hex(j.result.file_hash),workchain);
 }
 async function acquire(t,account){
  assert(t.block_ref?.workchain===0&&/^[0-9a-f]{16}$/i.test(t.block_ref.shard)&&typeof t.lt==="string"&&/^[1-9][0-9]{0,19}$/.test(t.lt),"Malformed transaction locator");
  const mc=await lookup(-1,"8000000000000000",t.mc_block_seqno),shard=await lookup(0,t.block_ref.shard,t.block_ref.seqno);
  const m=blockParts(mc);
  const a=verifyTestnetShardAccount({binary,config,account,shardBlock:shard,masterchainSeqno:m.seqno,masterchainRootHash:m.rootHash,masterchainFileHash:m.fileHash});
  assert(a.networkGlobalId===-3&&a.shardDescriptorChecked===true&&a.masterchainBlock===mc&&a.shardBlock===shard,"Shard not authenticated");
  const bytes=await fetchHistoricalTestnetBlock({blockId:shard,fetcher:rawReader.fetcher});
  const exact=getExactTransactionCellFromBlock(bytes,{account,lt:t.lt,hash:hex(t.hash),shardBlock:shard,networkGlobalId:-3});
  return {...exact,masterchainBlock:mc,mcSeqno:m.seqno};
 }
 const buyer=await acquire(src[0],raw(P.buyer)),vault=await acquire(vt,P.vault);
 // The live Account proof must still contain the exact funded transaction.
 const liveOptions={account:P.vault,minMasterchainSeqno:Math.max(buyer.mcSeqno,vault.mcSeqno)};
 const live=acquireLive?await acquireLive(liveOptions):await fetchCurrentTestnetVaultProof({...liveOptions,fetcher:rawReader.fetcher});
 const m=blockParts(live.masterchainBlock);
 const anchor=verifyTestnetMasterchainAnchor({binary,config,...m});
 assert(anchor.masterchainProofVerified===true&&anchor.masterchainBlock===live.masterchainBlock,"Current MC not authenticated");
 assert(verifyRefundShardDescriptor(live.masterchainBytes,live.masterchainBlock,live.shardBlock,P.vault).exactDescriptorMatched===true,"Current shard descriptor mismatch");
 const timestamp=authenticatedBlockGenUtime(live.masterchainBytes,live.masterchainBlock);
 assert(Math.abs(Math.floor(Date.now()/1000)-timestamp)<=600,"Current proof expired during review");
 const roots=Cell.fromBoc(live.accountStateBytes);assert(roots.length===1,"Wrong account BOC");
 const s=roots[0].beginParse();assert(s.loadBit(),"Missing Account");const account=loadAccount(s);s.endParse();
 assert(account.storage.state.type==="active"&&account.storage.state.state.code,"Missing active code");
 const candidate=reconstructFixture(account.storage.state.state.code);
 const payment=inspectChannelPaymentCells(candidate,buyer.transactionCell,vault.transactionCell);
 assert(payment.messageHash===msg&&vault.transaction.now===P.fundedAt,"Payment mismatch");
 const post=inspectChannelFundedPostState(candidate,vault.transaction,live.accountStateBytes);
 const membership=verifyNativeAccountProof({proof:live.accountProofBytes,accountBoc:live.accountStateBytes,shardBlock:live.shardBlock,account:P.vault,expectedAccountHash:post.postStateHash,expectedCodeHash:P.codeHash,expectedLastTransactionHash:payment.vaultTransactionHash,expectedLastTransactionLt:vault.locator.lt});
 assert(membership.blockToStateRootVerified===true&&membership.shardStateToAccountDictionaryPathVerified===true,"Current account inclusion failed");
 const result={runId:P.runId,networkGlobalId:-3,vault:P.vault,orderId:candidate.orderId,amountNano:payment.amountNano,buyerTransactionHash:payment.buyerTransactionHash,vaultTransactionHash:payment.vaultTransactionHash,messageHash:msg,fundedAt:post.fundedAt,postStateHash:post.postStateHash,masterchainBlock:live.masterchainBlock,buyerMasterchainBlock:buyer.masterchainBlock,vaultMasterchainBlock:vault.masterchainBlock,currentShardBlock:live.shardBlock,authenticatedPayment:true,unchangedFundedStateAtAuthenticatedHead:true,syntheticFixtureOnly:true,maySign:false,mayBroadcast:false,mayMarkPaid:false};
 return {report:{...result,evidenceHash:createHash("sha256").update(JSON.stringify(result)).digest("hex")},candidate,historicalLocators:reader.exportSnapshot(),rawProofSnapshot:rawReader.exportSnapshot(),authenticatedHeadTime:timestamp};
}
export async function reviewExistingFixture(options){
 return (await reviewExistingFixtureState(options)).report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [binary,config]=process.argv.slice(2);
 if(process.argv.length!==4||!binary||!config)throw Error("Usage: node scripts/verify-existing-channel-testnet-fixture.mjs /absolute/lite-client /absolute/testnet-config.json");
 console.log(JSON.stringify(await reviewExistingFixture({binary,config}),null,2));
}
