// Private pilot only. Local operator's PostgreSQL connection via libpq;
// no web payment endpoint, wallet keys, signature generation or send.
import {Address,Cell,beginCell,storeStateInit} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute} from "node:path";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {buildChannelCandidate,inspectChannelPaymentCells,inspectVersionedChannelPaymentCells} from "./channel-escrow-candidate.mjs";
import {buildChannelV2Candidate} from "./channel-escrow-v2.mjs";
import {inspectChannelFundedPostState} from "./channel-payment-proof.mjs";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {fetchHistoricalTestnetBlock,fetchCurrentTestnetVaultProof,normalizeLiteBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {verifyTestnetShardAccount,parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {verifyTestnetMasterchainAnchor} from "./v3-testnet-masterchain-proof.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {authenticatedBlockGenUtime} from "./v3-testnet-current-vault-proof.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
const assert=(x,m)=>{if(!x)throw Error(m)};
const CODE="bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e";
const KEYS=["91583129736447748137358088811709055138823580345195037503481727538127505440433","86538561694385596698203718321630176019928528025319316782943817652228733931955","21426681939528249340441595822601297168026381293261918731440585434661929731111"].map(x=>BigInt(x).toString(16).padStart(64,"0"));
const FIXTURE="0:1a9a05edf72cff648fc0ff863d5bed7823d6c9bd1a476ebe1c851e35c7044ef2";
const treasury=Address.parse("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0").toRawString();
const raw=x=>Address.parse(x).toRawString();
const now=()=>Math.floor(Date.now()/1000);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function hex(s){assert(typeof s==="string","Missing locator hash");if(/^[0-9a-f]{64}$/i.test(s))return s.toLowerCase();const b=Buffer.from(s,"base64");assert(b.length===32&&b.toString("base64")===s,"Invalid locator hash");return b.toString("hex")}
function parts(s){const m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(s);assert(m,"Invalid MC anchor");return {seqno:Number(m[1]),rootHash:m[2].toLowerCase(),fileHash:m[3].toLowerCase()}}
// Existing CLI login via Management API. No database password, no new grants.
// The fixed remote target and exact existing owner-only RPCs are retained.
export function parsePilotCliResult(output){
 const value=JSON.parse(output);
 const rows=Array.isArray(value)?value:value?.rows;
 assert(Array.isArray(rows)&&rows.length===1&&rows[0]&&typeof rows[0]==="object"&&Object.keys(rows[0]).length===1&&Object.hasOwn(rows[0],"result"),"Unexpected CLI query response");
 const result=rows[0].result;
 if(typeof result==="boolean")return result?"t":"f";
 if(typeof result==="string")return result;
 if(result!==null&&typeof result==="object"&&!Array.isArray(result))return JSON.stringify(result);
 throw Error("Missing pilot query result");
}
function query(sql){
 if(process.env.CHANNEL_PILOT_DB_TRANSPORT==="supabase-cli"){
  const cli=process.env.CHANNEL_PILOT_SUPABASE_CLI;
  assert(typeof cli==="string"&&isAbsolute(cli)&&lstatSync(cli).isFile(),"Absolute Supabase CLI path required");
  assert(["testnet_payment_context","prepare_testnet_payment","admit_testnet_payment"].some(name=>sql.startsWith("select public.v4_offchain_"+name+"("))&&sql.endsWith(";"),"Unexpected pilot query");
  // Management API read-only role cannot execute owner-only RPCs. Use normal
  // owner-authorized query mode only for the existing fixed pilot RPCs.
  let out;
  try{out=execFileSync(cli,["db","query",sql.slice(0,-1)+" as result;","--remote=qmvvlkierfiogituccbo","--agent=no","--output","json","--yes"],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:60000,maxBuffer:1024*1024})}
  catch{throw Error("Supabase CLI pilot query failed; inspect permissions without changing grants or retrying sends")}
  return parsePilotCliResult(out);
 }
 assert(process.env.PGSERVICE==="freegment-channel-testnet-pilot","Dedicated local libpq service or explicit Supabase CLI transport required");
 const out=execFileSync("/usr/bin/psql",["-X","-qAt","-v","ON_ERROR_STOP=1"],{input:sql+"\n",encoding:"utf8",stdio:["pipe","pipe","pipe"],timeout:30000,maxBuffer:1024*1024});
 return out.trim();
}
const jsonArg=x=>"convert_from(decode('"+Buffer.from(JSON.stringify(x)).toString("base64")+"','base64'),'UTF8')::jsonb";
export function context(id){assert(UUID.test(id),"Canonical order UUID required");const s=query("select public.v4_offchain_testnet_payment_context('"+id+"'::uuid);");assert(s,"No private locked order");return JSON.parse(s)}
export function privateFile(path,max){assert(isAbsolute(path),"Absolute local file required");const f=lstatSync(path);assert(f.isFile()&&f.uid===process.getuid()&&(f.mode&0o077)===0&&f.size>0&&f.size<=max,"Private local file required");return readFileSync(path)}
export function reconstructPilotCandidate(order,code,key,time=now()){
 assert(order?.state==="pilot_locked"&&order.networkGlobalId===-3&&order.feeBps===0&&BigInt(order.priceNano)<=1000000000n,"Only locked private Testnet pilot");
 assert(order.id!=="00000000-0000-0000-0000-000b4bb4df2f","Synthetic fixture prohibited");
 const quoteCreatedAt=order.intent?Number(order.intent.quote_created_at):time;
 const payUntil=order.intent?Number(order.intent.pay_until):quoteCreatedAt+300;
 const candidate=buildChannelCandidate({...order,payUntil},{code,reviewedCodeHash:CODE,treasury,validatorKeys:KEYS,recipientBindingKey:key,now:quoteCreatedAt});
 assert(candidate.vault!==FIXTURE,"Synthetic fixture prohibited");
 if(order.intent){
  const i=order.intent;
  assert(i.network_global_id===-3&&i.vault===candidate.vault&&i.code_hash===candidate.codeHash&&i.data_hash===candidate.dataHash&&i.body_hash===candidate.bodyHash&&i.recipient_commitment===candidate.recipientCommitment&&String(i.amount_nano)===candidate.totalNano,"Persisted intent differs");
 }
 return {candidate,quoteCreatedAt,payUntil};
}

// Explicit V2 context only, supplied by the owner-only enrollment RPC.
export function reconstructV2PilotCandidate(order,code,key,time=now()){
 assert(order?.state==="pilot_locked"&&order.networkGlobalId===-3&&order.escrowVersion===2&&order.feeBps===0&&BigInt(order.priceNano)<=1000000000n,"Only enrolled V2 pilot");
 assert(order.id!=="c6748931-ec33-4cfc-b3f3-d7f402fe973b"&&order.id!=="06058983-0d06-4c8a-ae44-3544d24748fd"&&order.id!=="3910f03d-511c-48f5-bfb4-ba430ab3c760"&&order.id!=="00000000-0000-0000-0000-000b4bb4df2f","Existing pilot prohibited");
 const quoteCreatedAt=order.intent?Number(order.intent.quote_created_at):time,payUntil=order.intent?Number(order.intent.pay_until):quoteCreatedAt+300;
 const candidate=buildChannelV2Candidate({...order,state:"reserved",payUntil},{code,reviewedCodeHash:order.reviewedCodeHash,treasury,validatorKeys:KEYS,recipientBindingKey:key,now:quoteCreatedAt});
 if(order.intent){
  const i=order.intent;
  assert(i.network_global_id===-3&&i.vault===candidate.vault&&i.code_hash===candidate.codeHash&&i.data_hash===candidate.dataHash&&i.body_hash===candidate.bodyHash&&i.recipient_commitment===candidate.recipientCommitment&&String(i.amount_nano)===candidate.totalNano,"Persisted V2 intent differs");
 }
 return {candidate,quoteCreatedAt,payUntil};
}

export async function admittedPilotBlockLocators({t,address,candidate,admitted,fetcher}){
 assert(admitted?.orderId===candidate.orderId&&admitted.vault===candidate.vault&&admitted.networkGlobalId===-3&&admitted.paymentAuthenticated===true&&admitted.syntheticFixtureOnly===false,"Invalid admitted anchor");
 const buyer=address===candidate.buyer;
 assert(buyer||address===candidate.vault,"Wrong historical account");
 assert(hex(t.hash)===(buyer?admitted.buyerTransactionHash:admitted.vaultTransactionHash),"Wrong admitted transaction");
 const mc=parseLiteBlockId(buyer?admitted.buyerMasterchainBlock:admitted.vaultMasterchainBlock,-1),m=parts(mc);
 assert(t.mc_block_seqno===m.seqno,"Indexed MC height differs from admitted anchor");
 const target="(-1,8000000000000000,"+m.seqno+","+m.rootHash.toUpperCase()+","+m.fileHash.toUpperCase()+")";
 const url="https://testnet.tonapi.io/v2/liteserver/get_account_state/"+encodeURIComponent(address)+"?target_block="+encodeURIComponent(target);
 const response=await fetcher(url,{method:"GET"});
 assert(response.ok,"Historical Testnet account locator unavailable");
 const state=await response.json();
 assert(normalizeLiteBlock(state.id,-1)===mc,"Historical MC identity mismatch");
 const shard=normalizeLiteBlock(state.shardblk,0);
 const match=/^\(0,([0-9A-F]{16}),(\d+)\):/.exec(shard);
 assert(match&&match[1].toLowerCase()===t.block_ref.shard.toLowerCase()&&Number(match[2])===t.block_ref.seqno,"Historical shard locator mismatch");
 return {mc,shard};
}

export async function verifyPilotPayment({candidate,quoteCreatedAt,binary,config,historicalLocators,rawProofSnapshot,acquireLive,admitted,captureHistorical}){
 const locators=createFixtureLocatorReader({snapshot:historicalLocators}),{get}=locators,reader=createFixtureRawReader({snapshot:rawProofSnapshot});
 async function lookup(workchain,shard,seqno){
  assert(Number.isSafeInteger(seqno)&&seqno>0,"Invalid block height");
  const j=await get("/api/v2/lookupBlock",{workchain,shard:BigInt.asIntN(64,BigInt("0x"+shard)).toString(),seqno});
  assert(j.ok===true&&j.result?.workchain===workchain&&j.result.seqno===seqno,"Block lookup mismatch");
  return parseLiteBlockId("("+workchain+","+shard+","+seqno+"):"+hex(j.result.root_hash)+":"+hex(j.result.file_hash),workchain);
 }
 async function authenticate(t,address){
  assert(raw(t.account)===address&&t.block_ref?.workchain===0&&/^[0-9a-f]{16}$/i.test(t.block_ref.shard)&&typeof t.lt==="string"&&/^[1-9][0-9]{0,19}$/.test(t.lt),"Invalid indexed transaction locator");
  const {mc,shard}=admitted?await admittedPilotBlockLocators({t,address,candidate,admitted,fetcher:reader.fetcher}):{mc:await lookup(-1,"8000000000000000",t.mc_block_seqno),shard:await lookup(0,t.block_ref.shard,t.block_ref.seqno)};
  const m=parts(mc);
  const a=verifyTestnetShardAccount({binary,config,account:address,shardBlock:shard,masterchainSeqno:m.seqno,masterchainRootHash:m.rootHash,masterchainFileHash:m.fileHash});
  assert(a.networkGlobalId===-3&&a.masterchainProofVerified===true&&a.shardDescriptorChecked===true&&a.masterchainBlock===mc&&a.shardBlock===shard,"Unauthenticated shard");
  const bytes=await fetchHistoricalTestnetBlock({blockId:shard,fetcher:reader.fetcher});
  return {...getExactTransactionCellFromBlock(bytes,{account:address,lt:t.lt,hash:hex(t.hash),shardBlock:shard,networkGlobalId:-3}),masterchainBlock:mc,mcSeqno:m.seqno,...(captureHistorical?{blockBytes:bytes}:{})};
 }
 const list=await get("/api/v3/transactions",{account:candidate.vault,start_utime:quoteCreatedAt,end_utime:candidate.payUntil,limit:20});
 const rows=list.transactions?.filter(t=>raw(t.account)===candidate.vault&&t.in_msg?.source&&raw(t.in_msg.source)===candidate.buyer&&String(t.in_msg.value)===candidate.totalNano);
 assert(rows?.length===1,"Payment missing or ambiguous; no admission");
 const v=rows[0],messageHash=hex(v.in_msg.hash);
 const sent=await get("/api/v3/transactionsByMessage",{msg_hash:messageHash,direction:"out",limit:10});
 const buyers=sent.transactions?.filter(t=>raw(t.account)===candidate.buyer);
 assert(buyers?.length===1,"Buyer transaction missing or ambiguous");
 const b=await authenticate(buyers[0],candidate.buyer),vault=await authenticate(v,candidate.vault);
 const structural=candidate.escrowVersion===2?inspectVersionedChannelPaymentCells(candidate,b.transactionCell,vault.transactionCell,2):inspectChannelPaymentCells(candidate,b.transactionCell,vault.transactionCell);
 assert(structural.messageHash===messageHash&&b.transaction.now>=quoteCreatedAt&&vault.transaction.now>=quoteCreatedAt,"Wrong funding trace");
 // Fetch fresh only AFTER the historical native verification.
 const options={account:candidate.vault,minMasterchainSeqno:Math.max(b.mcSeqno,vault.mcSeqno)};
 const live=acquireLive?await acquireLive(options,{historicalLocators:locators.exportSnapshot(),rawProofSnapshot:reader.exportSnapshot()}):await fetchCurrentTestnetVaultProof({...options,fetcher:reader.fetcher});
 const anchor=verifyTestnetMasterchainAnchor({binary,config,...parts(live.masterchainBlock)});
 assert(anchor.masterchainProofVerified===true&&anchor.masterchainBlock===live.masterchainBlock,"Current MC not authenticated");
 assert(verifyRefundShardDescriptor(live.masterchainBytes,live.masterchainBlock,live.shardBlock,candidate.vault).exactDescriptorMatched===true,"Current shard mismatch");
 const timestamp=authenticatedBlockGenUtime(live.masterchainBytes,live.masterchainBlock);
 assert(Math.abs(now()-timestamp)<=600,"Current proof expired");
 const post=inspectChannelFundedPostState(candidate,vault.transaction,live.accountStateBytes);
 const membership=verifyNativeAccountProof({proof:live.accountProofBytes,accountBoc:live.accountStateBytes,shardBlock:live.shardBlock,account:candidate.vault,expectedAccountHash:post.postStateHash,expectedCodeHash: candidate.codeHash,expectedLastTransactionHash:structural.vaultTransactionHash,expectedLastTransactionLt:vault.locator.lt});
 assert(membership.blockToStateRootVerified===true&&membership.shardStateToAccountDictionaryPathVerified===true,"Current account inclusion failed");
 const fields={orderId:candidate.orderId,networkGlobalId:-3,vault:candidate.vault,amountNano:candidate.totalNano,buyerTransactionHash:structural.buyerTransactionHash,vaultTransactionHash:structural.vaultTransactionHash,messageHash,postStateHash:post.postStateHash,fundedAt:post.fundedAt,buyerMasterchainBlock:b.masterchainBlock,vaultMasterchainBlock:vault.masterchainBlock,currentMasterchainBlock:live.masterchainBlock,currentShardBlock:live.shardBlock,paymentAuthenticated:true,unchangedFundedState:true,syntheticFixtureOnly:false,mayBroadcast:false};
 if(captureHistorical){assert(candidate.escrowVersion===2,"V2 archive only");captureHistorical({buyer:b,vault,accountBytes:live.accountStateBytes});}
 if(candidate.escrowVersion===2)Object.assign(fields,{escrowVersion:2,codeHash:candidate.codeHash,dataHash:candidate.dataHash,bodyHash:candidate.bodyHash});
 return {...fields,evidenceHash:createHash("sha256").update(JSON.stringify(fields)).digest("hex")};
}
async function main(){
 const [mode,approval,id,codePath,keyPath,binary,config]=process.argv.slice(2);
 assert(approval==="--private-testnet-pilot-only"&&["check-db","prepare","verify","admit"].includes(mode),"Explicit private Testnet mode required");
 const order=context(id);
 if(mode==="check-db"){
  assert(order.id===id&&order.state==="pilot_locked"&&order.networkGlobalId===-3,"Unexpected pilot order");
  console.log(JSON.stringify({orderId:id,networkGlobalId:-3,orderLocked:true,intentExists:!!order.intent,intentState:order.intent?.state??null,dbTransport:process.env.CHANNEL_PILOT_DB_TRANSPORT==="supabase-cli"?"supabase-cli":"libpq",mayBroadcast:false}));return;
 }
 const codeRoots=Cell.fromBoc(privateFile(codePath,1024*1024));
 assert(codeRoots.length===1,"Invalid code roots");
 const keyHex=privateFile(keyPath,128).toString("utf8").trim();assert(/^[0-9a-f]{64}$/.test(keyHex),"Invalid private commitment key");
 const {candidate,quoteCreatedAt,payUntil}=reconstructPilotCandidate(order,codeRoots[0],Buffer.from(keyHex,"hex"));
 if(mode==="prepare"){
  assert(!order.intent||order.intent.state==="prepared","Already funded");
  assert(payUntil>now()+120,"Intent expired; do not generate another vault");
  const intent={orderId:id,networkGlobalId:-3,vault:candidate.vault,codeHash:candidate.codeHash,dataHash:candidate.dataHash,bodyHash:candidate.bodyHash,recipientCommitment:candidate.recipientCommitment,quoteCreatedAt,payUntil,amountNano:candidate.totalNano};
  assert(query("select public.v4_offchain_prepare_testnet_payment('"+id+"'::uuid,"+jsonArg(intent)+");")==="t","Intent not saved");
  console.log(JSON.stringify({...intent,stateInitBoc:beginCell().store(storeStateInit(candidate.stateInit)).endCell().toBoc().toString("base64"),fundingBodyBoc:candidate.body.toBoc().toString("base64"),paymentEnabled:false,mayBroadcast:false},null,2));return;
 }
 assert(order.intent,"No durable payment intent");
 if(order.intent.state==="funded"){console.log(JSON.stringify({alreadyAdmitted:true,orderId:id,mayBroadcast:false}));return;}
 assert(isAbsolute(binary)&&isAbsolute(config),"Pinned local Testnet proof paths required");
 const report=await verifyPilotPayment({candidate,quoteCreatedAt,binary,config});
 if(mode==="admit")assert(query("select public.v4_offchain_admit_testnet_payment('"+id+"'::uuid,"+jsonArg(report)+");")==="t","Payment admission rejected");
 console.log(JSON.stringify({...report,admitted:mode==="admit"},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
