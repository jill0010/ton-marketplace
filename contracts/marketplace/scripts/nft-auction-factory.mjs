// Offline customer factory candidate. The accepted V1 source and Testnet
// artifact remain untouched. No wallet transport or release authority.
import {Address,Cell,Dictionary,beginCell,contractAddress,storeStateInit} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {privateFile} from "./nft-auction-executor.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const TESTNET_CODE="f52188f811cacfbf33ccd0b43e97afa73338145a0af7bde52da34c7d2e0a31e9";
const V1_SOURCE="5127f81389b5646cc13da881ff43fe6ee2b4c976";
const V1_TESTS="fdc9990c241b0520920784efe73b3ea7b4495f2d";
const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&x!=="0".repeat(64);
const raw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x)&&x!=="0:"+"0".repeat(64);
const addr=x=>{check(raw(x),"Canonical nonzero workchain-0 address required");return Address.parseRaw(x)};
const sha=x=>createHash("sha256").update(x).digest("hex");
const cellHash=c=>c.hash().toString("hex");
const gitBlob=s=>createHash("sha1").update("blob "+Buffer.byteLength(s)+"\0").update(s).digest("hex");
const max=1000000000000000000n;
const amount=x=>{check(typeof x==="string"&&/^[1-9][0-9]{0,18}$/.test(x),"Invalid positive nanoton amount");const n=BigInt(x);check(n<=max,"Amount exceeds bound");return n};
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function once(s,from,to){check(s.split(from).length===2,"Reviewed source changed");return s.replace(from,()=>to)}
// Generated ONLY in a disposable build directory. The same contract name is
// used there to exercise the original tests against a distinct bytecode.
export function renderMainnetCandidate(source){
 check(gitBlob(source)===V1_SOURCE,"V1 source differs from accepted baseline");
 return once(once(once(source,"settlementConfig.networkGlobalId == -3 &&","settlementConfig.networkGlobalId == -239 &&"),'version: "0.1.0"','version: "0.2.0"'),'description: "Isolated auction candidate, not released"','description: "Mainnet-labelled auction candidate, not released"');
}
export function renderMainnetCandidateTests(source){
 check(gitBlob(source)===V1_TESTS,"V1 tests differ from accepted baseline");
 check(source.split("networkGlobalId: -3").length===3,"Unexpected network test count");
 let s=source.replaceAll("networkGlobalId: -3","networkGlobalId: -239");
 const marker='    val result = auctionTestSend(manager, a, signed, grams("0.2"));';
 return once(s,marker,[
 '    val wrongNetwork = AuctionSettlementDecision {domain: 0x41555331, networkGlobalId: -3, auction: a, auctionId: 123, bidId: 2, evidenceHash: 456, costs: 0, expiresAt: 1700000600}.toCell();',
 '    expect(auctionTestSend(manager, a, auctionSigned(wrongNetwork, k0, k1, k2), grams("0.2"))).toHaveFailedTx({to: a, exitCode: 916});',
 marker].join("\n"));
}
export function deriveCustomerAuctionPlan(row,policy,code){
 check(row?.state==="awaiting_deployment"&&uuid(row.id)&&uuid(row.draft_id),"Pending listing request required");
 check(policy?.networkGlobalId===-239&&policy.deploymentApproved===false&&policy.executionApproved===false,"Disabled Mainnet candidate policy required");
 check(code instanceof Cell&&!code.isExotic&&hash(policy.codeHash)&&cellHash(code)===policy.codeHash&&policy.codeHash!==TESTNET_CODE,"Exact distinct candidate code pin required");
 const seller=addr(row.seller_wallet),nft=addr(row.nft_address),manager=addr(policy.manager),treasury=addr(policy.treasury);
 addr(row.collection_address);
 check(row.seller_wallet!==row.nft_address&&![row.seller_wallet,row.nft_address].includes(policy.manager)&&![row.seller_wallet,row.nft_address].includes(policy.treasury),"Unsafe role overlap");
 check(["username","phone_number","gift"].includes(row.asset_type)&&Array.isArray(policy.allowedCollections)&&policy.allowedCollections.some(x=>x?.collection_address===row.collection_address&&x.asset_type===row.asset_type),"Collection not pinned for candidate");
 check(typeof row.item_index==="string"&&/^(0|[1-9][0-9]{0,77})$/.test(row.item_index)&&BigInt(row.item_index)<(1n<<256n),"Invalid item index");
 check(typeof row.title==="string"&&row.title.trim().length>0&&row.title.length<=255,"Invalid listing title");
 check(integer(row.terms_revision,0,2147483647)&&integer(row.fee_bps,0,500)&&integer(row.step_bps,1,10000)&&integer(row.duration_seconds,3600,2592000)&&integer(row.extension_seconds,60,86400)&&row.extension_seconds<=row.duration_seconds,"Invalid frozen terms");
 const opening=amount(row.opening_nano),buy=row.buy_now_nano===null?0n:amount(row.buy_now_nano),step=amount(row.minimum_step_nano);
 check(buy===0n||buy>opening,"Buy-now must exceed opening");
 check(Array.isArray(policy.validators)&&policy.validators.length===3&&policy.validators.every(hash)&&new Set(policy.validators).size===3,"Three distinct nonzero validator keys required");
 const auctionId=BigInt("0x"+sha("freegment:auction:mainnet:v2:"+row.id).slice(0,16))&((1n<<63n)-1n);
 check(auctionId>0n&&auctionId<9223372036854775807n,"Invalid derived auction ID");
 const parties=beginCell().storeAddress(seller).storeAddress(nft).storeAddress(manager).endCell();
 const terms=beginCell().storeUint(auctionId,64).storeCoins(opening).storeCoins(buy).storeCoins(step).storeCoins(200000000n).storeUint(row.step_bps,16).storeUint(row.fee_bps,16).storeUint(row.duration_seconds,32).storeUint(row.extension_seconds,32).endCell();
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 policy.validators.forEach((k,i)=>keys.set(i,BigInt("0x"+k)));
 const cfg=beginCell().storeAddress(treasury).storeInt(-239,32).storeDict(keys).endCell();
 const progress=beginCell().storeUint(0,256).storeCoins(0).storeCoins(0).storeCoins(0).storeUint(0,8).endCell();
 const settlement=beginCell().storeRef(cfg).storeRef(progress).endCell();
 const data=beginCell().storeRef(parties).storeRef(terms).storeBit(false).storeRef(settlement).storeUint(0,8).storeBit(true).storeBit(false).storeUint(0,64).storeUint(0,64).storeUint(0,64).storeCoins(0).endCell();
 const init={code,data},auction=contractAddress(0,init).toRawString();
 check(![row.seller_wallet,row.nft_address,policy.manager,policy.treasury].includes(auction),"Invalid derived destination");
 const report={networkGlobalId:-239,requestId:row.id,draftId:row.draft_id,auctionId:auctionId.toString(),auction,nft:row.nft_address,seller:row.seller_wallet,collection:row.collection_address,itemIndex:row.item_index,assetType:row.asset_type,manager:policy.manager,treasury:policy.treasury,validators:[...policy.validators],codeHash:cellHash(code),dataHash:cellHash(data),stateInitHash:cellHash(beginCell().store(storeStateInit(init)).endCell()),terms:{revision:row.terms_revision,openingNano:row.opening_nano,buyNowNano:row.buy_now_nano,minStepNano:row.minimum_step_nano,reserveNano:"200000000",feeBps:row.fee_bps,stepBps:row.step_bps,duration:row.duration_seconds,extension:row.extension_seconds},custody:{expectedOwner:row.seller_wallet,expectedRecipient:auction,queryId:auctionId.toString()},initialState:0,paused:true,ownershipAuthenticated:false,custodyVerified:false,publicVisible:false,mayDeploy:false,maySign:false,mayBroadcast:false};
 return {init,report:{...report,planHash:sha(JSON.stringify(report))}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,...args]=process.argv.slice(2);
 if(mode==="render-source"||mode==="render-tests"){
  check(args.length===1,"Exactly one source input required");
  const source=readFileSync(args[0],"utf8");
  process.stdout.write(mode==="render-source"?renderMainnetCandidate(source):renderMainnetCandidateTests(source));
 }else{
  check(mode==="plan"&&args.length===3,"plan requires private listing JSON, disabled policy JSON, candidate code BOC");
  const [row,policy]=args.slice(0,2).map(p=>JSON.parse(privateFile(p,65536).toString("utf8")));
  const cells=Cell.fromBoc(privateFile(args[2],1048576));
  check(cells.length===1,"Single candidate code cell required");
  // Deliberately no deployable StateInit, transfer payload or wallet request
  // leaves this CLI. It reports a candidate identity, not a custody proof.
  console.log(JSON.stringify(deriveCustomerAuctionPlan(row,policy,cells[0]).report,null,2));
 }
}
